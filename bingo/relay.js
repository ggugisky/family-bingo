/*
 * 우리 가족 게임즈 — 안전 릴레이 (MQTT over WSS · AES-GCM)
 *
 * WebRTC(PeerJS) 직통 연결이 안 되는 환경(통신사 CGNAT·대칭 NAT, 호텔 와이파이 AP 격리 등)에서도
 * 게임이 이어지도록, 443 포트의 WSS(암호화 WebSocket)만으로 메시지를 주고받는 보조 전송로입니다.
 *
 * - 공개 MQTT 브로커(계정 불필요)를 사용하지만, 게임 내용은 방 코드로 만든 키로 AES-GCM 암호화하고
 *   토픽 이름도 방 코드의 해시라서 브로커에는 방 코드·이름·낱말 같은 내용이 보이지 않습니다.
 * - PeerJS의 DataConnection과 같은 최소 인터페이스(.peer, .open, .send(obj), .close(), .on(ev, fn))를
 *   제공하므로, 앱의 기존 방·게임 프로토콜을 거의 그대로 재사용합니다.
 *
 * 이 파일은 bingo/relay.js 와 sudoku/relay.js 에 같은 내용으로 들어갑니다.
 */
(function () {
  "use strict";

  var G = typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : this);
  if (!G || G.FamilyRelay) return;

  var RELAY_PROTOCOL = 1;

  // 모두 443 포트 WSS. 계정이 필요 없는 공개 테스트용 브로커들이다.
  // (public.cloud.shiftr.io 는 2027-01 컨테이너에서 실제 왕복을 검증했고, 나머지는 각 서비스가 문서로 안내하는 공개 엔드포인트)
  var BROKERS = [
    { url: "wss://public.cloud.shiftr.io", username: "public", password: "public", name: "shiftr" },
    { url: "wss://broker.emqx.io:8084/mqtt", username: null, password: null, name: "emqx" },
    { url: "wss://broker.hivemq.com:8884/mqtt", username: null, password: null, name: "hivemq" },
  ];

  var CONNECT_TIMEOUT_MS = 5500;
  var KEEPALIVE_SEC = 30;
  var PING_EVERY_MS = 15000;
  var RX_TIMEOUT_MS = 40000;
  var RELAY_LINK_IDLE_MS = 45000;
  var HOST_BROKER_GRACE_MS = 20000;
  var GUEST_BROKER_GRACE_MS = 12000;

  // ---------------------------------------------------------------- bytes / base64
  var TE = null;
  var TD = null;

  function utf8Bytes(s) {
    if (!TE) TE = new TextEncoder();
    return TE.encode(String(s));
  }

  function utf8String(u8) {
    if (!TD) TD = new TextDecoder();
    return TD.decode(u8);
  }

  function concatBytes(parts) {
    var total = 0;
    var i;
    for (i = 0; i < parts.length; i++) total += parts[i].length;
    var out = new Uint8Array(total);
    var off = 0;
    for (i = 0; i < parts.length; i++) {
      out.set(parts[i], off);
      off += parts[i].length;
    }
    return out;
  }

  function oneByte(b) {
    return new Uint8Array([b]);
  }

  function varintBytes(n) {
    var out = [];
    do {
      var d = n % 128;
      n = Math.floor(n / 128);
      if (n > 0) d |= 128;
      out.push(d);
    } while (n > 0);
    return new Uint8Array(out);
  }

  function mqttString(s) {
    var b = utf8Bytes(s);
    return concatBytes([oneByte((b.length >> 8) & 255), oneByte(b.length & 255), b]);
  }

  function b64encode(u8) {
    var s = "";
    var chunk = 0x8000;
    for (var i = 0; i < u8.length; i += chunk) {
      s += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(s);
  }

  function b64decode(str) {
    var raw = atob(String(str || ""));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function toHex(u8) {
    var s = "";
    for (var i = 0; i < u8.length; i++) s += ("0" + u8[i].toString(16)).slice(-2);
    return s;
  }

  function randomId(prefix) {
    var arr = new Uint8Array(10);
    if (G.crypto && G.crypto.getRandomValues) G.crypto.getRandomValues(arr);
    else for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
    var s = "";
    for (var j = 0; j < arr.length; j++) s += (arr[j] % 36).toString(36);
    return prefix + s;
  }

  // ---------------------------------------------------------------- MQTT 3.1.1 packets
  function buildConnect(clientId, user, pass) {
    var flags = 0x02; // clean session
    var parts = [mqttString(clientId)];
    if (user != null) {
      flags |= 0x80;
      parts.push(mqttString(user));
    }
    if (pass != null) {
      flags |= 0x40;
      parts.push(mqttString(pass));
    }
    var vh = concatBytes([
      mqttString("MQTT"),
      oneByte(4),
      oneByte(flags),
      oneByte((KEEPALIVE_SEC >> 8) & 255),
      oneByte(KEEPALIVE_SEC & 255),
    ]);
    var body = concatBytes([vh].concat(parts));
    return concatBytes([oneByte(0x10), varintBytes(body.length), body]);
  }

  function buildSubscribe(packetId, topic) {
    var body = concatBytes([
      oneByte((packetId >> 8) & 255),
      oneByte(packetId & 255),
      mqttString(topic),
      oneByte(0),
    ]);
    return concatBytes([oneByte(0x82), varintBytes(body.length), body]);
  }

  function buildPublish(topic, payload) {
    var body = concatBytes([mqttString(topic), payload]);
    return concatBytes([oneByte(0x30), varintBytes(body.length), body]);
  }

  // ---------------------------------------------------------------- MqttClient (WSS)
  function MqttClient(opts) {
    this.topic = opts.topic;
    this.clientId = opts.clientId;
    this.onMessage = opts.onMessage || function () {};
    this.onOpen = opts.onOpen || function () {};
    this.onUp = opts.onUp || function () {};
    this.onDown = opts.onDown || function () {};
    this.brokerOffset = opts.brokerOffset || 0;
    this.closed = false;
    this.ready = false;
    this.everReady = false;
    this.ws = null;
    this.buf = new Uint8Array(0);
    this.pingTimer = null;
    this.watchTimer = null;
    this.reconnectTimer = null;
    this.lastRx = 0;
    this.tries = 0;
    this.brokerName = "";
    this.connecting = false;
  }

  MqttClient.prototype.begin = function () {
    if (this.closed || this.connecting || this.ws) return;
    this._tryNext();
  };

  MqttClient.prototype._detach = function (ws) {
    try {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
    } catch (e) {}
  };

  MqttClient.prototype._tryNext = function () {
    if (this.closed || this.ws || this.connecting) return;
    var self = this;
    var idx = ((this.brokerOffset + this.tries) % BROKERS.length + BROKERS.length) % BROKERS.length;
    var broker = BROKERS[idx];
    this.brokerName = broker.name;
    this.connecting = true;

    var ws;
    try {
      ws = new WebSocket(broker.url, "mqtt");
    } catch (e) {
      this.connecting = false;
      this._brokerFailed("ws-create");
      return;
    }
    try {
      ws.binaryType = "arraybuffer";
    } catch (e) {}
    this.ws = ws;
    this.buf = new Uint8Array(0);

    var settled = false;
    var timer = null;

    var fail = function (why) {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      self._detach(ws);
      try {
        ws.close();
      } catch (e) {}
      if (self.ws === ws) self.ws = null;
      self.connecting = false;
      self._brokerFailed(why);
    };

    timer = setTimeout(function () {
      fail("timeout");
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = function () {
      if (self.closed || self.ws !== ws) {
        fail("closed");
        return;
      }
      try {
        ws.send(buildConnect(self.clientId, broker.username, broker.password));
      } catch (e) {
        fail("send");
      }
    };

    ws.onerror = function () {
      if (self.ws !== ws) return;
      if (!settled) fail("error");
      else self._lost("error");
    };

    ws.onclose = function () {
      if (self.ws !== ws) return;
      if (!settled) fail("close");
      else self._lost("close");
    };

    ws.onmessage = function (ev) {
      if (self.ws !== ws || self.closed) return;
      var data = ev.data;
      if (!data || typeof data === "string") return;
      var u8;
      try {
        u8 = new Uint8Array(data);
      } catch (e) {
        return;
      }
      self.buf = concatBytes([self.buf, u8]);
      self._drain(function (type, flags, body) {
        if (type === 2) {
          // CONNACK
          var rc = body.length > 1 ? body[1] : 255;
          if (rc !== 0) {
            fail("connack-" + rc);
            return;
          }
          try {
            ws.send(buildSubscribe(1, self.topic));
          } catch (e) {
            fail("sub-send");
          }
        } else if (type === 9) {
          // SUBACK
          if (settled) return;
          settled = true;
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          self.connecting = false;
          self._ready();
        } else if (type === 3) {
          // PUBLISH (QoS 0)
          self.lastRx = Date.now();
          self._handlePublish(body);
        } else if (type === 13) {
          // PINGRESP
          self.lastRx = Date.now();
        } else if (type === 14) {
          // 서버가 연결을 끊음
          if (!settled) fail("broker-disconnect");
          else self._lost("broker-disconnect");
        }
      });
    };
  };

  MqttClient.prototype._drain = function (dispatch) {
    for (;;) {
      var buf = this.buf;
      if (buf.length < 2) return;
      var mult = 1;
      var len = 0;
      var i = 1;
      var ok = false;
      while (i < buf.length && i <= 4) {
        var b = buf[i];
        len += (b & 127) * mult;
        mult *= 128;
        i += 1;
        if (!(b & 128)) {
          ok = true;
          break;
        }
      }
      if (!ok) return;
      if (buf.length < i + len) return;
      var type = buf[0] >> 4;
      var flags = buf[0] & 15;
      var body = buf.slice(i, i + len);
      this.buf = buf.slice(i + len);
      try {
        dispatch(type, flags, body);
      } catch (e) {}
    }
  };

  MqttClient.prototype._handlePublish = function (body) {
    if (body.length < 2) return;
    var tl = (body[0] << 8) | body[1];
    if (body.length < 2 + tl) return;
    var topic = utf8String(body.slice(2, 2 + tl));
    if (topic !== this.topic) return;
    var payload = body.slice(2 + tl);
    try {
      this.onMessage(payload);
    } catch (e) {}
  };

  MqttClient.prototype._ready = function () {
    var self = this;
    this.ready = true;
    this.tries = 0;
    this.lastRx = Date.now();
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(function () {
      if (!self.ready || !self.ws) return;
      try {
        self.ws.send(new Uint8Array([0xc0, 0x00]));
      } catch (e) {}
    }, PING_EVERY_MS);
    clearInterval(this.watchTimer);
    this.watchTimer = setInterval(function () {
      if (!self.ready) return;
      if (Date.now() - self.lastRx > RX_TIMEOUT_MS) self._lost("rx-timeout");
    }, 5000);
    if (this.everReady) this.onUp(this.brokerName);
    else {
      this.everReady = true;
      this.onOpen(this.brokerName);
    }
  };

  MqttClient.prototype._lost = function (why) {
    if (this.closed) return;
    var wasReady = this.ready;
    this.ready = false;
    this.connecting = false;
    clearInterval(this.pingTimer);
    clearInterval(this.watchTimer);
    var ws = this.ws;
    this.ws = null;
    if (ws) {
      this._detach(ws);
      try {
        ws.close();
      } catch (e) {}
    }
    if (!wasReady) return;
    this.tries = 0;
    try {
      this.onDown(why || "lost", this.brokerName);
    } catch (e) {}
    this._scheduleReconnect(600);
  };

  MqttClient.prototype._brokerFailed = function (why) {
    if (this.closed) return;
    this.tries += 1;
    var self = this;
    var delay;
    if (this.everReady) {
      // 연결이 됐던 적 있음 → 다음 브로커로 넘어가며 점점 길게 쉰다.
      delay = Math.min(1500 * this.tries, 6000);
    } else if (this.tries % BROKERS.length === 0) {
      // 첫 연결: 브로커를 한 바퀴 다 돌았으면 잠시 쉬었다 다시.
      delay = 900;
    } else {
      delay = 80;
    }
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(function () {
      self.reconnectTimer = null;
      self._tryNext();
    }, delay);
  };

  MqttClient.prototype._scheduleReconnect = function (delay) {
    var self = this;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(function () {
      self.reconnectTimer = null;
      self._tryNext();
    }, delay);
  };

  MqttClient.prototype.publish = function (payloadBytes) {
    if (this.closed || !this.ready || !this.ws) return false;
    try {
      this.ws.send(buildPublish(this.topic, payloadBytes));
      return true;
    } catch (e) {
      return false;
    }
  };

  MqttClient.prototype.close = function () {
    if (this.closed) return;
    this.closed = true;
    this.ready = false;
    this.connecting = false;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.pingTimer);
    clearInterval(this.watchTimer);
    var ws = this.ws;
    this.ws = null;
    if (ws) {
      this._detach(ws);
      try {
        ws.send(new Uint8Array([0xe0, 0x00])); // DISCONNECT
      } catch (e) {}
      try {
        ws.close();
      } catch (e) {}
    }
  };

  // ---------------------------------------------------------------- 방 암호화 (AES-GCM)
  function RoomCipher(game, code) {
    this.game = String(game);
    this.code = String(code);
    this.subtle = G.crypto && G.crypto.subtle ? G.crypto.subtle : null;
    this.key = null;
    this.topic = "";
    this.ready = null;
  }

  RoomCipher.prototype.init = function () {
    var self = this;
    if (this.ready) return this.ready;
    this.ready = (function () {
      if (self.subtle) {
        return self.subtle
          .digest("SHA-256", utf8Bytes("family-games-relay-v1|" + self.game + "|" + self.code))
          .then(function (material) {
            var bytes = new Uint8Array(material);
            // 토픽에는 방 코드가 그대로 드러나지 않게 해시 앞부분만 쓴다.
            self.topic = "fg/v1/" + self.game + "/" + toHex(bytes).slice(0, 24);
            return self.subtle
              .importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"])
              .then(function (key) {
                self.key = key;
                return true;
              });
          })
          .catch(function () {
            self.subtle = null;
            self.key = null;
            self.topic = "fg/v1/" + self.game + "/" + self.code;
            return false;
          });
      }
      // 비보안 컨텍스트(crypto.subtle 없음)에서는 토픽만 코드로 두고 평문 base64 로 간다.
      self.topic = "fg/v1/" + self.game + "/" + self.code;
      return Promise.resolve(false);
    })();
    return this.ready;
  };

  RoomCipher.prototype.encryptEnvelope = function (from, to, obj) {
    var self = this;
    var text = JSON.stringify(obj);
    if (this.key && this.subtle) {
      var iv = new Uint8Array(12);
      G.crypto.getRandomValues(iv);
      return this.subtle.encrypt({ name: "AES-GCM", iv: iv }, this.key, utf8Bytes(text)).then(function (ct) {
        return JSON.stringify({
          v: RELAY_PROTOCOL,
          f: from,
          t: to,
          e: 1,
          i: b64encode(iv),
          c: b64encode(new Uint8Array(ct)),
        });
      });
    }
    return Promise.resolve(
      JSON.stringify({ v: RELAY_PROTOCOL, f: from, t: to, e: 0, p: b64encode(utf8Bytes(text)) })
    );
  };

  RoomCipher.prototype.decryptEnvelope = function (payload) {
    var self = this;
    var text;
    try {
      text = utf8String(payload);
    } catch (e) {
      return Promise.resolve(null);
    }
    var env;
    try {
      env = JSON.parse(text);
    } catch (e) {
      return Promise.resolve(null);
    }
    if (!env || env.v !== RELAY_PROTOCOL || typeof env.f !== "string" || typeof env.t !== "string") {
      return Promise.resolve(null);
    }
    try {
      if (env.e === 1) {
        if (!self.key || !self.subtle) return Promise.resolve(null);
        return self.subtle
          .decrypt({ name: "AES-GCM", iv: b64decode(env.i) }, self.key, b64decode(env.c))
          .then(function (plain) {
            return { f: env.f, t: env.t, msg: JSON.parse(utf8String(new Uint8Array(plain))) };
          })
          .catch(function () {
            return null;
          });
      }
      if (env.e === 0) {
        return Promise.resolve({ f: env.f, t: env.t, msg: JSON.parse(utf8String(b64decode(env.p))) });
      }
    } catch (e) {}
    return Promise.resolve(null);
  };

  // ---------------------------------------------------------------- RelayConn (PeerJS DataConnection 모양)
  function RelayConn(owner, peerId, guestId) {
    this.peer = peerId;
    this.open = true;
    this.closed = false;
    this.transport = "relay";
    this._owner = owner;
    this._guestId = guestId;
    this._h = {};
    this._chain = Promise.resolve();
    this.lastSeen = Date.now();
  }

  RelayConn.prototype.on = function (ev, fn) {
    (this._h[ev] = this._h[ev] || []).push(fn);
    return this;
  };

  RelayConn.prototype._emit = function (ev, arg) {
    var list = (this._h[ev] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](arg);
      } catch (e) {
        if (G.console) G.console.error("[relay] handler error", e);
      }
    }
  };

  RelayConn.prototype.send = function (msg) {
    if (this.closed || !this.open) throw new Error("relay connection is not open");
    this._owner._sendFrom(this, msg);
  };

  RelayConn.prototype.close = function () {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    try {
      this._owner._closed(this);
    } catch (e) {}
    this._emit("close");
  };

  // ---------------------------------------------------------------- HostSession
  function HostSession(opts) {
    this.game = String(opts.game);
    this.code = String(opts.code);
    this.id = randomId("h-");
    this.onConn = opts.onConn || function () {};
    this.onStatus = opts.onStatus || function () {};
    this.onReady = opts.onReady || function () {};
    this.onDown = opts.onDown || function () {};
    this.onUp = opts.onUp || function () {};
    this.closed = false;
    this.links = {};
    this.client = null;
    this.graceTimer = null;
    this.idleTimer = null;
    this.broker = "";
    this.cipher = new RoomCipher(this.game, this.code);
  }

  HostSession.prototype.start = function () {
    var self = this;
    if (this._startPromise) return this._startPromise;
    try {
      this.onStatus({ state: "connecting" });
    } catch (e) {}
    this._startPromise = this.cipher.init().then(function () {
      if (self.closed) return;
      self.client = new MqttClient({
        topic: self.cipher.topic,
        clientId: self.id,
        onMessage: function (payload) {
          self._onPayload(payload);
        },
        onOpen: function (broker) {
          self.broker = broker || "";
          try {
            self.onStatus({ state: "ready", broker: self.broker });
          } catch (e) {}
          self._startIdleWatch();
          try {
            self.onReady(self.broker);
          } catch (e) {}
        },
        onUp: function (broker) {
          self.broker = broker || "";
          self._cancelGrace();
          try {
            self.onStatus({ state: "ready", broker: self.broker });
          } catch (e) {}
          try {
            self.onUp(self.broker);
          } catch (e) {}
        },
        onDown: function (why, broker) {
          try {
            self.onStatus({ state: "reconnecting", broker: broker || "", why: why });
          } catch (e) {}
          self._startGrace();
          try {
            self.onDown(why);
          } catch (e) {}
        },
      });
      self.client.begin();
    });
    return this._startPromise;
  };

  HostSession.prototype._onPayload = function (payload) {
    var self = this;
    if (this.closed) return;
    this.cipher.decryptEnvelope(payload).then(function (dec) {
      if (!dec || self.closed) return;
      if (dec.t !== "host") return; // 호스트 앞으로 온 것만
      if (dec.f === self.id) return; // 내가 보낸 것 무시
      if (dec.f.indexOf("g-") !== 0) return;
      var guestId = dec.f;
      var link = self.links[guestId];
      if (dec.msg && dec.msg.__relay === "bye") {
        // 게스트가 스스로 나감(앱의 '나가기') → TCP close 가 없는 릴레이에서도 즉시 정리
        if (link && !link.closed) link.close();
        return;
      }
      var created = false;
      if (!link || link.closed) {
        link = new RelayConn(self, "relay:" + guestId, guestId);
        self.links[guestId] = link;
        created = true;
      }
      link.lastSeen = Date.now();
      if (created) {
        try {
          self.onConn(link);
        } catch (e) {}
      }
      if (link.closed) return;
      link._emit("data", dec.msg);
    }).catch(function () {});
  };

  HostSession.prototype._sendFrom = function (link, msg) {
    var self = this;
    link._chain = link._chain
      .then(function () {
        if (self.closed || link.closed || !self.client || !self.client.ready) return;
        return self.cipher.encryptEnvelope(self.id, link._guestId, msg).then(function (env) {
          if (self.closed || link.closed) return;
          self.client.publish(utf8Bytes(env));
        });
      })
      .catch(function () {});
  };

  HostSession.prototype._closed = function (link) {
    if (this.links[link._guestId] === link) delete this.links[link._guestId];
  };

  HostSession.prototype._startGrace = function () {
    var self = this;
    if (this.graceTimer) return;
    this.graceTimer = setTimeout(function () {
      self.graceTimer = null;
      if (self.closed) return;
      if (self.client && self.client.ready) return;
      // 일정 시간 안에 브로커로 돌아오지 못하면 기존 게스트 연결을 정리한다.
      // 게스트는 다시 붙으면서 같은 pid로 재입장하므로 방·판은 유지된다.
      Object.keys(self.links).forEach(function (id) {
        var l = self.links[id];
        if (l && !l.closed) l.close();
      });
    }, HOST_BROKER_GRACE_MS);
  };

  HostSession.prototype._cancelGrace = function () {
    if (this.graceTimer) {
      clearTimeout(this.graceTimer);
      this.graceTimer = null;
    }
  };

  HostSession.prototype._startIdleWatch = function () {
    var self = this;
    if (this.idleTimer) return;
    this.idleTimer = setInterval(function () {
      if (self.closed) return;
      var now = Date.now();
      Object.keys(self.links).forEach(function (id) {
        var l = self.links[id];
        if (l && !l.closed && now - l.lastSeen > RELAY_LINK_IDLE_MS) l.close();
      });
    }, 5000);
  };

  HostSession.prototype.stop = function () {
    if (this.closed) return;
    this.closed = true;
    this._cancelGrace();
    if (this.idleTimer) {
      clearInterval(this.idleTimer);
      this.idleTimer = null;
    }
    var self = this;
    Object.keys(this.links).forEach(function (id) {
      var l = self.links[id];
      if (l && !l.closed) l.close();
    });
    this.links = {};
    if (this.client) {
      try {
        this.client.close();
      } catch (e) {}
      this.client = null;
    }
  };

  // ---------------------------------------------------------------- GuestLink
  function GuestLink(opts) {
    this.game = String(opts.game);
    this.code = String(opts.code);
    this.id = randomId("g-");
    this.peer = "host";
    this.open = false;
    this.closed = false;
    this.transport = "relay";
    this._h = {};
    this._hostId = null;
    this._wantOpen = false;
    this._autoOpen = opts.autoOpen !== false;
    this._brokerDown = false;
    this._downTimer = null;
    this._chain = Promise.resolve();
    this.broker = "";
    this.onStatus = opts.onStatus || function () {};
    this.brokerOffset = opts.brokerOffset || 0;
    this.cipher = new RoomCipher(this.game, this.code);
    this.client = null;
  }

  GuestLink.prototype.on = function (ev, fn) {
    (this._h[ev] = this._h[ev] || []).push(fn);
    return this;
  };

  GuestLink.prototype._emit = function (ev, arg) {
    var list = (this._h[ev] || []).slice();
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](arg);
      } catch (e) {
        if (G.console) G.console.error("[relay] handler error", e);
      }
    }
  };

  GuestLink.prototype.start = function () {
    var self = this;
    if (this._startPromise) return this._startPromise;
    try {
      this.onStatus({ state: "connecting" });
    } catch (e) {}
    this._startPromise = this.cipher.init().then(function () {
      if (self.closed) return;
      self.client = new MqttClient({
        topic: self.cipher.topic,
        clientId: self.id,
        brokerOffset: self.brokerOffset,
        onMessage: function (payload) {
          self._onPayload(payload);
        },
        onOpen: function (broker) {
          self.broker = broker || "";
          self._brokerDown = false;
          try {
            self.onStatus({ state: "ready", broker: self.broker });
          } catch (e) {}
          if (self._wantOpen || self._autoOpen) self._openNow();
        },
        onUp: function (broker) {
          self.broker = broker || "";
          self._brokerDown = false;
          if (self._downTimer) {
            clearTimeout(self._downTimer);
            self._downTimer = null;
          }
          try {
            self.onStatus({ state: "ready", broker: self.broker });
          } catch (e) {}
        },
        onDown: function (why, broker) {
          self._brokerDown = true;
          try {
            self.onStatus({ state: "reconnecting", broker: broker || "", why: why });
          } catch (e) {}
          if (self._downTimer) clearTimeout(self._downTimer);
          self._downTimer = setTimeout(function () {
            self._downTimer = null;
            if (self.closed || !self._brokerDown) return;
            self._fail();
          }, GUEST_BROKER_GRACE_MS);
        },
      });
      self.client.begin();
    });
    return this._startPromise;
  };

  GuestLink.prototype.activate = function () {
    this._wantOpen = true;
    if (this.client && this.client.ready) this._openNow();
  };

  GuestLink.prototype._openNow = function () {
    if (this.closed || this.open) return;
    this.open = true;
    this._emit("open");
  };

  GuestLink.prototype._fail = function () {
    if (this.closed) return;
    this.open = false;
    this.closed = true;
    if (this.client) {
      try {
        this.client.close();
      } catch (e) {}
      this.client = null;
    }
    this._emit("close");
  };

  GuestLink.prototype._onPayload = function (payload) {
    var self = this;
    if (this.closed) return;
    this.cipher.decryptEnvelope(payload).then(function (dec) {
      if (!dec || self.closed) return;
      if (dec.t !== self.id && dec.t !== "*") return;
      if (dec.f === self.id) return;
      if (dec.f.indexOf("h-") !== 0) return; // 호스트가 보낸 것만
      if (self._hostId && self._hostId !== dec.f) return; // 같은 방에 호스트가 둘이면 처음 만난 호스트에 고정
      self._hostId = dec.f;
      self._emit("data", dec.msg);
    }).catch(function () {});
  };

  GuestLink.prototype.send = function (msg) {
    if (this.closed || !this.open) throw new Error("relay link is not open");
    var self = this;
    this._chain = this._chain
      .then(function () {
        if (self.closed || !self.client || !self.client.ready) return;
        return self.cipher.encryptEnvelope(self.id, "host", msg).then(function (env) {
          if (self.closed) return;
          self.client.publish(utf8Bytes(env));
        });
      })
      .catch(function () {});
  };

  GuestLink.prototype.close = function () {
    if (this.closed) return;
    this.open = false;
    this.closed = true;
    if (this._downTimer) {
      clearTimeout(this._downTimer);
      this._downTimer = null;
    }
    var self = this;
    var finish = function () {
      if (!self.client) return;
      try {
        self.client.close();
      } catch (e) {}
      self.client = null;
    };
    if (this._hostId && this.client && this.client.ready) {
      // 릴레이에는 TCP close 개념이 없으니, 호스트에게 '나감'을 먼저 알리고 잠깐 뒤 연결을 닫는다.
      this.cipher
        .encryptEnvelope(this.id, "host", { __relay: "bye" })
        .then(function (env) {
          try {
            if (self.client && self.client.ready) self.client.publish(utf8Bytes(env));
          } catch (e) {}
          setTimeout(finish, 150);
        })
        .catch(finish);
    } else {
      finish();
    }
    this._emit("close");
  };

  // 이벤트 없이 조용히 정리 (P2P로 붙었을 때 예열해 둔 릴레이 정리용)
  GuestLink.prototype.dispose = function () {
    if (this.closed) return; // 이미 close() 로 '나감' 안내를 보내는 중이면 그 흐름을 방해하지 않는다
    this.closed = true;
    this.open = false;
    if (this._downTimer) {
      clearTimeout(this._downTimer);
      this._downTimer = null;
    }
    if (this.client) {
      try {
        this.client.close();
      } catch (e) {}
      this.client = null;
    }
  };

  G.FamilyRelay = {
    version: 1,
    brokers: BROKERS.map(function (b) {
      return b.name;
    }),
    createHostSession: function (opts) {
      var s = new HostSession(opts || {});
      s.start();
      return s;
    },
    createGuestLink: function (opts) {
      var g = new GuestLink(opts || {});
      g.start();
      return g;
    },
  };
})();
