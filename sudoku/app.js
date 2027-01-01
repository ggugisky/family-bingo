/*
 * 우리 가족 스도쿠 — PWA (PeerJS · WebRTC P2P)
 * 최대 4명. 방을 만든 사람(호스트)이 판·정답·점수의 기준이며,
 * 참가자 화면은 호스트가 보내는 스냅샷과 칸 이동(move)으로 갱신된다.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- constants
  const PEER_PREFIX = "family-sudoku-kr-";
  const MAX_PLAYERS = 4;
  const HEARTBEAT_MS = 6000;
  const HOST_LOST_MS = 26000;
  const VERSUS_COOLDOWN_MS = 2000;
  const HINTS_TOTAL = 3;
  const PENDING_TIMEOUT_MS = 6000;

  const LS_PROFILE = "sudoku_profile_v1";
  const LS_SOUND = "sudoku_sound_v1";
  const LS_SETTINGS = "sudoku_settings_v1";
  const LS_RECENT = "sudoku_recent_v1";
  const SS_PID = "sudoku_pid_";

  // 크기별 상자 모양: (bh rows) × (bw cols). N = bh * bw
  const SIZES = [
    { n: 4, bh: 2, bw: 2, label: "4×4", note: "별이 입문용" },
    { n: 6, bh: 2, bw: 3, label: "6×6", note: "" },
    { n: 9, bh: 3, bw: 3, label: "9×9", note: "클래식" },
    { n: 10, bh: 2, bw: 5, label: "10×10", note: "기본" },
    { n: 16, bh: 4, bw: 4, label: "16×16", note: "" },
    { n: 25, bh: 5, bw: 5, label: "25×25", note: "" },
    { n: 36, bh: 6, bw: 6, label: "36×36", note: "" },
    { n: 50, bh: 5, bw: 10, label: "50×50", note: "초대형" },
  ];

  const DIFFS = [
    { id: "easy", label: "쉬움", blank: 0.35 },
    { id: "normal", label: "보통", blank: 0.5 },
    { id: "hard", label: "어려움", blank: 0.62 },
  ];

  const DURATIONS = [
    { v: 180, label: "3분" },
    { v: 300, label: "5분" },
    { v: 600, label: "10분" },
    { v: 900, label: "15분" },
    { v: 0, label: "무제한" },
  ];

  const PRESETS = [
    { name: "지미", emoji: "👨", ci: 0 },
    { name: "한나", emoji: "👩", ci: 1 },
    { name: "별이", emoji: "⭐", ci: 2 },
    { name: "토끼", emoji: "🐰", ci: 3 },
  ];

  const EMOJI_CHOICES = ["👨", "👩", "⭐", "🐰", "🐻", "🐯", "🦊", "🐼", "🐸", "🚀", "🌈", "🍀", "🎈", "🦄", "🐶", "🐱"];

  const COLORS = ["#2F7CD1", "#E9559B", "#D98200", "#1B9468"];

  const MODE_LABEL = { coop: "협동", versus: "경쟁" };

  const DEFAULT_SETTINGS = { mode: "coop", size: 10, diff: "normal", duration: 300 };

  const VAL_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

  // ---------------------------------------------------------------- tiny helpers
  function $(id) {
    return document.getElementById(id);
  }

  function el(tag, opts, children) {
    const node = document.createElement(tag);
    opts = opts || {};
    if (opts.id) node.id = opts.id;
    if (opts.class) node.className = opts.class;
    if (opts.text != null) node.textContent = String(opts.text);
    if (opts.type) node.type = opts.type;
    if (opts.style) node.setAttribute("style", opts.style);
    if (opts.title) node.title = opts.title;
    if (opts.value != null) node.value = String(opts.value);
    if (opts.placeholder) node.placeholder = opts.placeholder;
    if (opts.inputmode) node.setAttribute("inputmode", opts.inputmode);
    if (opts.maxlength != null) node.setAttribute("maxlength", String(opts.maxlength));
    if (opts.attrs) {
      Object.keys(opts.attrs).forEach(function (k) {
        const v = opts.attrs[k];
        if (v != null && v !== false) node.setAttribute(k, String(v));
      });
    }
    if (opts.dataset) {
      Object.keys(opts.dataset).forEach(function (k) {
        node.dataset[k] = String(opts.dataset[k]);
      });
    }
    if (opts.on) {
      Object.keys(opts.on).forEach(function (k) {
        node.addEventListener(k, opts.on[k]);
      });
    }
    const kids = children || opts.children;
    if (kids) {
      kids.forEach(function (c) {
        if (c) node.appendChild(c);
      });
    }
    return node;
  }

  function range(n) {
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = i;
    return out;
  }

  function shuffleInPlace(arr, rand) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor((rand ? rand() : Math.random()) * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function fmtTime(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function randCode() {
    return String(1000 + Math.floor(Math.random() * 9000));
  }

  function getSize(n) {
    for (let i = 0; i < SIZES.length; i++) {
      if (SIZES[i].n === n) return SIZES[i];
    }
    return SIZES[3];
  }

  function getDiff(id) {
    for (let i = 0; i < DIFFS.length; i++) {
      if (DIFFS[i].id === id) return DIFFS[i];
    }
    return DIFFS[1];
  }

  function getDuration(v) {
    for (let i = 0; i < DURATIONS.length; i++) {
      if (DURATIONS[i].v === v) return DURATIONS[i];
    }
    return DURATIONS[1];
  }

  // ---------------------------------------------------------------- audio
  let audioCtx = null;

  function playTone(freq, dur, type, gainVal, delay) {
    if (!state.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t0 = audioCtx.currentTime + (delay || 0);
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gainVal || 0.1, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch (e) {}
  }

  function sfxTap() {
    playTone(540, 0.05, "sine", 0.05);
  }

  function sfxPop() {
    playTone(660, 0.09, "triangle", 0.10);
    playTone(990, 0.10, "sine", 0.06, 0.05);
  }

  function sfxClaim() {
    playTone(520, 0.10, "triangle", 0.08);
    playTone(780, 0.12, "sine", 0.05, 0.06);
  }

  function sfxOops() {
    playTone(220, 0.13, "square", 0.07);
    playTone(165, 0.16, "sine", 0.05, 0.07);
  }

  function sfxFanfare() {
    [523, 659, 784, 1046].forEach(function (f, i) {
      playTone(f, 0.24, "triangle", 0.10, i * 0.09);
    });
  }

  function sfxLose() {
    [392, 330, 262].forEach(function (f, i) {
      playTone(f, 0.30, "sine", 0.09, i * 0.14);
    });
  }

  function sfxTick() {
    playTone(880, 0.05, "sine", 0.035);
  }

  // ---------------------------------------------------------------- storage
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function savePid(code, pid) {
    try {
      sessionStorage.setItem(SS_PID + code, pid);
    } catch (e) {}
  }

  function readPid(code) {
    try {
      return sessionStorage.getItem(SS_PID + code) || "";
    } catch (e) {
      return "";
    }
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {}
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function buildInviteUrl(code) {
    let base = location.origin + location.pathname.replace(/index\.html?$/i, "");
    if (!/\/$/.test(base)) base += "/";
    return base + "?room=" + code;
  }

  // ---------------------------------------------------------------- sudoku engine
  // 기준 격자: base[r][c] = ((r * bw + floor(r / bh) + c) % N) + 1
  // 밴드(행 묶음)·밴드 안 행·스택(열 묶음)·스택 안 열·숫자 치환을 섞어 무작위화한다.
  function makeSolution(bh, bw) {
    const n = bh * bw;
    const bandCount = n / bh; // = bw
    const stackCount = n / bw; // = bh

    const bands = shuffleInPlace(range(bandCount));
    const rowOrder = [];
    for (let b = 0; b < bands.length; b++) {
      const within = shuffleInPlace(range(bh));
      for (let k = 0; k < within.length; k++) rowOrder.push(bands[b] * bh + within[k]);
    }

    const stacks = shuffleInPlace(range(stackCount));
    const colOrder = [];
    for (let s = 0; s < stacks.length; s++) {
      const within = shuffleInPlace(range(bw));
      for (let k = 0; k < within.length; k++) colOrder.push(stacks[s] * bw + within[k]);
    }

    const digits = shuffleInPlace(range(n)); // digits[v] = 치환된 값 - 1
    const solution = new Array(n * n);
    for (let r = 0; r < n; r++) {
      const rr = rowOrder[r];
      const bandShift = Math.floor(rr / bh);
      for (let c = 0; c < n; c++) {
        const cc = colOrder[c];
        const base = (rr * bw + bandShift + cc) % n;
        solution[r * n + c] = digits[base] + 1;
      }
    }
    return solution;
  }

  function countBlanks(size, diff) {
    const n = size.n;
    const d = getDiff(diff);
    return clamp(Math.round(n * n * d.blank), 1, n * n - 1);
  }

  // 퍼즐 생성: 정답 + 빈칸 정보. 채울 칸 수만큼 무작위로 비운다.
  function makePuzzle(size, diffId) {
    const n = size.n;
    const bh = size.bh;
    const bw = size.bw;
    const solution = makeSolution(bh, bw);
    const given = new Uint8Array(n * n);
    const cells = new Array(n * n);
    const owners = new Int8Array(n * n);
    for (let i = 0; i < n * n; i++) {
      cells[i] = 0;
      owners[i] = -1;
    }
    const order = shuffleInPlace(range(n * n));
    const blanks = countBlanks(size, diffId);
    for (let i = 0; i < n * n; i++) given[i] = 1;
    for (let k = 0; k < blanks; k++) {
      given[order[k]] = 0;
    }
    for (let i = 0; i < n * n; i++) {
      if (given[i]) cells[i] = solution[i];
    }
    return {
      n: n,
      bh: bh,
      bw: bw,
      solution: solution,
      given: given,
      cells: cells,
      owners: owners,
      blanks: blanks,
      filled: n * n - blanks,
    };
  }

  // 행·열·상자 검사 (테스트 및 디버그용)
  function validateSolution(sol, n, bh, bw) {
    if (!sol || sol.length !== n * n) return false;
    for (let r = 0; r < n; r++) {
      const seen = new Uint8Array(n + 1);
      for (let c = 0; c < n; c++) {
        const v = sol[r * n + c];
        if (!(v >= 1 && v <= n) || seen[v]) return false;
        seen[v] = 1;
      }
    }
    for (let c = 0; c < n; c++) {
      const seen = new Uint8Array(n + 1);
      for (let r = 0; r < n; r++) {
        const v = sol[r * n + c];
        if (!(v >= 1 && v <= n) || seen[v]) return false;
        seen[v] = 1;
      }
    }
    for (let br = 0; br < n / bh; br++) {
      for (let bc = 0; bc < n / bw; bc++) {
        const seen = new Uint8Array(n + 1);
        for (let r = br * bh; r < br * bh + bh; r++) {
          for (let c = bc * bw; c < bc * bw + bw; c++) {
            const v = sol[r * n + c];
            if (!(v >= 1 && v <= n) || seen[v]) return false;
            seen[v] = 1;
          }
        }
      }
    }
    return true;
  }

  function encodeValues(arr) {
    let s = "";
    for (let i = 0; i < arr.length; i++) s += VAL_CHARS[arr[i]];
    return s;
  }

  function decodeValues(str, len) {
    const out = new Array(len);
    for (let i = 0; i < len; i++) {
      const ch = str.charAt(i);
      const idx = VAL_CHARS.indexOf(ch);
      out[i] = idx > 0 ? idx : 0;
    }
    return out;
  }

  function encodeOwners(arr) {
    let s = "";
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v === -2) s += "H";
      else s += v >= 0 ? String(v) : ".";
    }
    return s;
  }

  function decodeOwners(str, len) {
    const out = new Int8Array(len);
    for (let i = 0; i < len; i++) {
      const ch = str.charAt(i);
      out[i] = ch >= "0" && ch <= "9" ? Number(ch) : ch === "H" ? -2 : -1;
    }
    return out;
  }

  function encodeBits(arr) {
    let s = "";
    for (let i = 0; i < arr.length; i++) s += arr[i] ? "1" : "0";
    return s;
  }

  function decodeBits(str, len) {
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = str.charAt(i) === "1" ? 1 : 0;
    return out;
  }

  // ---------------------------------------------------------------- app state
  const state = {
    profile: { name: "지미", emoji: "👨", ci: 0 },
    sound: true,
    view: "lobby", // lobby | setup | connecting | room
    settings: Object.assign({}, DEFAULT_SETTINGS),
    inviteCode: "",
    connectingMsg: "",
    room: null, // 화면이 쓰는 방 스냅샷
    net: null, // { role, status, code, peer, conn(s) ... }
    selected: -1,
    zoom: 1,
    pending: null, // { i, v }
    buffer: "",
    bufferTimer: null,
    finishedShown: 0,
    lastNetToast: 0,
  };

  let host = null; // 호스트 권위 상태
  let boardCells = null; // index → cell element
  let heartbeatTimer = null;
  let tickTimer = null;
  let toastTimer = null;
  let pendingTimer = null;

  const toastEl = $("toast");
  const connBadgeEl = $("connBadge");

  function showToast(msg) {
    if (!toastEl) return;
    const text = String(msg || "");
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    // 긴 안내문은 읽을 시간을 더 준다.
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("show");
    }, text.length > 40 ? 6000 : 2400);
  }

  function noteNetIssue() {
    const now = Date.now();
    if (now - state.lastNetToast < 8000) return;
    state.lastNetToast = now;
    showToast("연결이 잠시 불안정해요. 자동으로 다시 연결할게요.");
  }

  // ---------------------------------------------------------------- P2P 연결 안정화 (PeerJS 1.5.4 + 안전 릴레이)
  // 연결 경로는 두 가지다.
  //  ① P2P(PeerJS · WebRTC): 같은 와이파이/일반 NAT에서는 가장 빠르고 브로커를 거치지 않는다.
  //  ② 안전 릴레이(relay.js · MQTT over WSS 443 · AES-GCM): P2P가 안 되는 환경(CGNAT·대칭 NAT·AP 격리)에서도
  //     WSS만 되면 반드시 이어지도록 만든 보조 경로. 게스트는 ①을 먼저 시도하고, 실패하면 자동으로 ②로 넘어간다.
  // 호스트는 ①과 ②를 동시에 열어 두고, 게스트는 둘 중 먼저 이어지는 쪽으로 입장한다.
  const RELAY_GAME = "sudoku";
  const PEER_PING_INTERVAL_MS = 5000;
  const HOST_KEEPALIVE_MS = 5000;
  const HOST_PEER_MAX_ATTEMPTS = 3;
  const HOST_PEER_OPEN_TIMEOUT_MS = 7000;
  const GUEST_SIGNAL_MAX = 2;
  const GUEST_SIGNAL_TIMEOUT_MS = 7000;
  const GUEST_DIAL_MAX = 2;
  const GUEST_DIAL_TIMEOUT_MS = 6500;
  const GUEST_DIAL_RETRY_DELAY_MS = 1200;
  const GUEST_RELAY_TIMEOUT_MS = 10000;
  const GUEST_RELAY_MAX_ROUNDS = 3;
  const GUEST_AUTO_RECONNECT_MAX = 3;
  const IN_APP_UA_RE = /KAKAOTALK|NAVER|FBAN|FBAV|Instagram|Line|wv/i;

  let hostHealthTimer = null;
  let hostWakeLock = null;

  // 실제로 응답하는 STUN만 넣는다. (PeerJS 1.5.4 기본 설정의 TURN eu-0/us-0.turn.peerjs.com 은
  //  2027-01 현재 DNS 조회 자체가 안 되는 죽은 주소라서 뺐다. 응답 없는 TURN을 넣으면 ICE 수집만 느려진다.)
  function buildPeerOptions() {
    const iceServers = [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun.cloudflare.com:3478" },
    ];
    return {
      debug: 0,
      pingInterval: PEER_PING_INTERVAL_MS,
      config: { iceServers: iceServers, sdpSemantics: "unified-plan" },
    };
  }

  function isInAppBrowser() {
    try {
      return IN_APP_UA_RE.test(navigator.userAgent || "");
    } catch (e) {
      return false;
    }
  }

  function inAppBrowserHint() {
    if (!isInAppBrowser()) return null;
    return el("div", {
      class: "webview-hint",
      attrs: { role: "note" },
      text: "💡 카카오톡·인앱 브라우저에서는 연결이 끊기기 쉬워요. 외부 브라우저(Chrome/Safari)로 열면 연결이 훨씬 잘 돼요.",
    });
  }

  function requestHostWakeLock() {
    try {
      if (!navigator.wakeLock || typeof navigator.wakeLock.request !== "function") return;
      if (document.visibilityState !== "visible") return;
      if (hostWakeLock && !hostWakeLock.released) return;
      navigator.wakeLock.request("screen").then(function (lock) {
        hostWakeLock = lock;
        try {
          lock.addEventListener("release", function () {
            if (hostWakeLock === lock) hostWakeLock = null;
          });
        } catch (e) {}
      }).catch(function () {});
    } catch (e) {}
  }

  function releaseHostWakeLock() {
    const lock = hostWakeLock;
    hostWakeLock = null;
    try {
      if (lock && !lock.released) lock.release();
    } catch (e) {}
  }

  function stopHostHealthCheck() {
    if (hostHealthTimer) {
      clearInterval(hostHealthTimer);
      hostHealthTimer = null;
    }
  }

  function startHostHealthCheck(net) {
    stopHostHealthCheck();
    hostHealthTimer = setInterval(function () {
      if (state.net !== net || net.role !== "host") {
        stopHostHealthCheck();
        return;
      }
      reconnectHostPeerNow(net);
    }, HOST_KEEPALIVE_MS);
  }

  // 끊긴 시그널링 소켓을 즉시 되살린다. (PeerJS reconnect()는 disconnected일 때만 허용)
  function reconnectHostPeerNow(net) {
    if (!net || state.net !== net || net.role !== "host") return false;
    const peer = net.peer;
    if (!peer || peer.destroyed || !peer.disconnected) return false;
    if (net.reconnectTimer) {
      clearTimeout(net.reconnectTimer);
      net.reconnectTimer = null;
    }
    try {
      peer.reconnect();
      return true;
    } catch (e) {
      return false;
    }
  }

  function scheduleHostReconnect(net, delayMs) {
    if (!net || state.net !== net || net.role !== "host") return;
    const peer = net.peer;
    if (!peer || peer.destroyed || !peer.disconnected) return;
    if (net.reconnectTimer) return;
    net.reconnectTimer = setTimeout(function () {
      net.reconnectTimer = null;
      reconnectHostPeerNow(net);
    }, delayMs);
  }

  // 폰이 다른 앱에서 돌아오면 즉시 시그널링을 되살리고 화면 잠금을 막는다.
  function resumeHostSignaling() {
    const net = state.net;
    if (!net || net.role !== "host") return;
    reconnectHostPeerNow(net);
    requestHostWakeLock();
  }

  function noteGuestNetIssue() {
    const now = Date.now();
    if (now - state.lastNetToast < 8000) return;
    state.lastNetToast = now;
    showToast("네트워크가 잠시 불안정해요. 자동으로 다시 연결할게요.");
  }

  // ---------------------------------------------------------------- 연결 진단 (단계별 상태)
  function newStep(key, label, stateName, detail) {
    return { key: key, label: label, state: stateName || "pending", detail: detail || "" };
  }

  function setStep(net, key, stateName, detail) {
    if (!net || !Array.isArray(net.steps)) return;
    for (let i = 0; i < net.steps.length; i++) {
      if (net.steps[i].key === key) {
        net.steps[i].state = stateName;
        if (detail !== undefined) net.steps[i].detail = detail;
        return;
      }
    }
  }

  function diagStepsEl(steps) {
    if (!Array.isArray(steps) || !steps.length) return null;
    return el("ul", { class: "conn-steps" }, steps.map(function (s) {
      const icon = s.state === "ok" ? "✅" : s.state === "fail" ? "❌" : s.state === "warn" ? "↩️" : s.state === "active" ? "⏳" : "•";
      return el("li", { class: "conn-step conn-step--" + (s.state || "pending") }, [
        el("span", { class: "conn-step-icon", attrs: { "aria-hidden": "true" }, text: icon }),
        el("span", { class: "conn-step-label", text: s.label }),
        s.detail ? el("span", { class: "conn-step-detail", text: s.detail }) : null,
      ]);
    }));
  }

  function transportLabel(t) {
    if (t === "both") return "P2P+릴레이";
    if (t === "p2p") return "P2P";
    if (t === "relay") return "릴레이";
    return "";
  }

  function updateHostTransport(net) {
    if (!net || net.role !== "host") return;
    if (net.p2pReady && net.relayReady) net.transport = "both";
    else if (net.p2pReady) net.transport = "p2p";
    else if (net.relayReady) net.transport = "relay";
    else net.transport = "";
  }

  // 호스트 쪽 Public DataConnection(PeerJS)의 ICE가 'disconnected'로 오래 머물면 restartIce를 한 번 시도하고,
  // 그래도 안 되면 연결을 닫아 게스트가 자동 재입장하도록 한다.
  function attachHostIceWatch(conn) {
    let pc = null;
    try {
      pc = conn && conn.peerConnection ? conn.peerConnection : null;
    } catch (e) {}
    if (!pc || typeof pc.addEventListener !== "function") return;
    let timer = null;
    let restarts = 0;
    const onState = function () {
      if (!host || host.conns.get(conn.peer) !== conn) return;
      const ics = pc.iceConnectionState;
      if (ics === "connected" || ics === "completed") {
        if (timer) { clearTimeout(timer); timer = null; }
        restarts = 0;
        return;
      }
      if (ics !== "disconnected" && ics !== "failed") return;
      if (timer) return;
      timer = setTimeout(function () {
        timer = null;
        if (!host || host.conns.get(conn.peer) !== conn) return;
        const now = pc.iceConnectionState;
        if (now === "connected" || now === "completed") return;
        if (restarts < 2 && typeof pc.restartIce === "function") {
          restarts += 1;
          try { pc.restartIce(); return; } catch (e) {}
        }
        try { conn.close(); } catch (e) {}
      }, 3500);
    };
    try {
      pc.addEventListener("iceconnectionstatechange", onState);
    } catch (e) {}
  }

  function saveProfile() {
    saveJSON(LS_PROFILE, state.profile);
  }

  function saveSettings() {
    saveJSON(LS_SETTINGS, state.settings);
  }

  function rememberRoom(room) {
    try {
      if (!room || !room.code) return;
      const entry = {
        code: room.code,
        mode: room.mode,
        size: room.size,
        label: MODE_LABEL[room.mode] + " · " + getSize(room.size).label,
        at: Date.now(),
      };
      let list = loadJSON(LS_RECENT, []);
      if (!Array.isArray(list)) list = [];
      list = list.filter(function (x) {
        return x && x.code !== entry.code;
      });
      list.unshift(entry);
      saveJSON(LS_RECENT, list.slice(0, 4));
    } catch (e) {}
  }

  // ---------------------------------------------------------------- chrome
  function updateChrome() {
    const btnSound = $("btnSound");
    if (btnSound) {
      btnSound.textContent = state.sound ? "🔊" : "🔇";
      btnSound.classList.toggle("off", !state.sound);
      btnSound.setAttribute("aria-label", state.sound ? "효과음 끄기" : "효과음 켜기");
    }
    const btnHome = $("btnHome");
    if (btnHome) btnHome.classList.toggle("hidden", state.view === "lobby" || state.view === "setup");

    const sub = $("subTitle");
    if (sub) {
      if (state.view === "room" && state.room) {
        sub.textContent = getSize(state.room.size).label + " · " + MODE_LABEL[state.room.mode] + " 모드 · " + getDiff(state.room.diff).label;
      } else {
        sub.textContent = "가족이 같이 머리 쓰는 스도쿠";
      }
    }
    updateBadge();
  }

  function updateBadge() {
    if (!connBadgeEl) return;
    const net = state.net;
    if (!net) {
      connBadgeEl.classList.add("hidden");
      connBadgeEl.textContent = "";
      connBadgeEl.title = "";
      connBadgeEl.className = "conn-badge hidden";
      return;
    }
    connBadgeEl.classList.remove("hidden");
    let text = "";
    let tone = "";
    const tl = transportLabel(net.transport);
    if (net.role === "host") {
      if (net.status === "connecting") {
        text = "🟡 방 여는 중…";
        tone = "warn";
      } else {
        const count = state.room ? state.room.players.length : 1;
        text = "🟢 연결됨 · " + count + "/" + MAX_PLAYERS + "명" + (tl ? " · " + tl : "");
        tone = "ok";
      }
    } else if (net.status === "host-lost") {
      text = net.autoReconnectTimer || net.autoReconnectActive ? "🟠 다시 연결 중…" : "🔴 호스트 연결 끊김";
      tone = "bad";
    } else if (net.status === "connected") {
      text = "🟢 연결됨" + (tl ? " · " + tl : "");
      tone = "ok";
    } else {
      text = "🟡 연결 중…";
      tone = "warn";
    }
    connBadgeEl.textContent = text;
    connBadgeEl.title =
      net.transport === "relay"
        ? "안전 릴레이(WSS)로 연결되어 있어요"
        : net.transport === "p2p"
        ? "P2P(WebRTC)로 직접 연결되어 있어요"
        : net.transport === "both"
        ? "P2P와 안전 릴레이가 모두 준비되어 있어요"
        : "";
    connBadgeEl.className = "conn-badge " + tone;
  }

  // ---------------------------------------------------------------- host: lifecycle
  function hostSeat(pid) {
    if (!host) return -1;
    for (let i = 0; i < host.players.length; i++) {
      if (host.players[i].id === pid) return i;
    }
    return -1;
  }

  function pickSeatColor(players, preferred) {
    const list = players || [];
    const used = list.map(function (p) {
      return p.ci;
    });
    if (typeof preferred === "number" && preferred >= 0 && preferred < MAX_PLAYERS && used.indexOf(preferred) === -1) {
      return preferred;
    }
    for (let c = 0; c < MAX_PLAYERS; c++) {
      if (used.indexOf(c) === -1) return c;
    }
    return 0;
  }

  function newHostRoom(code, settings) {
    const size = getSize(settings.size);
    const ci = pickSeatColor([], state.profile.ci);
    return {
      code: code,
      mode: settings.mode,
      size: settings.size,
      diff: settings.diff,
      duration: settings.duration,
      n: size.n,
      bh: size.bh,
      bw: size.bw,
      puzzle: null,
      players: [
        {
          id: "host",
          name: state.profile.name || "지미",
          emoji: state.profile.emoji || "👨",
          ci: ci,
          score: 0,
          wrong: 0,
          connected: true,
          cooldownUntil: 0,
        },
      ],
      phase: "lobby",
      startsAt: 0,
      endsAt: 0,
      leftMs: settings.duration * 1000,
      winners: [],
      reason: "",
      hintsLeft: HINTS_TOTAL,
      rev: 0,
      conns: new Map(),
      byPeer: new Map(),
    };
  }

  function hostView(pid) {
    const h = host;
    const p = h.puzzle;
    return {
      code: h.code,
      mode: h.mode,
      size: h.size,
      n: h.n,
      bh: h.bh,
      bw: h.bw,
      diff: h.diff,
      duration: h.duration,
      phase: h.phase,
      cells: p ? encodeValues(p.cells) : "",
      givens: p ? encodeBits(p.given) : "",
      owners: p ? encodeOwners(p.owners) : "",
      players: h.players,
      you: pid || "",
      left: h.phase === "playing" ? Math.max(0, h.endsAt - Date.now()) : h.leftMs,
      unlimited: h.duration === 0,
      winners: h.winners.slice(),
      reason: h.reason,
      hintsLeft: h.hintsLeft,
      rev: h.rev,
    };
  }

  function safeSend(conn, msg) {
    if (!conn) return false;
    try {
      if (!conn.open) return false;
      conn.send(msg);
      return true;
    } catch (e) {
      return false;
    }
  }

  function connForPid(pid) {
    if (!host) return null;
    let found = null;
    host.byPeer.forEach(function (mappedPid, peerId) {
      if (mappedPid === pid) found = host.conns.get(peerId) || null;
    });
    return found;
  }

  function hostPublishFull(renderNow) {
    const h = host;
    if (!h) return;
    h.rev += 1;
    applyHostSnapshot();
    h.conns.forEach(function (conn, peerId) {
      const pid = h.byPeer.get(peerId);
      if (!pid) return;
      safeSend(conn, { t: "state", room: hostView(pid) });
    });
    updateBadge();
    if (renderNow !== false) render();
  }

  function hostBroadcast(msg) {
    const h = host;
    if (!h) return;
    h.conns.forEach(function (conn) {
      safeSend(conn, msg);
    });
  }

  function hostSendTo(pid, msg) {
    safeSend(connForPid(pid), msg);
  }

  function hostCreate(settings) {
    const size = getSize(settings.size);
    if (!size) {
      showToast("판 크기를 다시 골라 주세요.");
      return;
    }
    if (typeof window.Peer !== "function" && !(window.FamilyRelay && window.FamilyRelay.createHostSession)) {
      showToast("연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
      return;
    }
    closeHostRoom(null);
    cleanupNet();
    state.inviteCode = "";
    state.room = null;
    state.selected = -1;
    state.settings = {
      mode: settings.mode === "versus" ? "versus" : "coop",
      size: size.n,
      diff: getDiff(settings.diff).id,
      duration: getDuration(settings.duration).v,
    };
    saveSettings();

    const code = randCode();
    const net = {
      role: "host",
      status: "connecting",
      code: code,
      peer: null,
      peerPending: null,
      relay: null,
      relayReady: false,
      relayBroker: "",
      p2pReady: false,
      p2pFailed: false,
      p2pError: "",
      transport: "",
      attempts: 1,
      peerAttempts: 0,
      reconnectTimer: null,
      peerRetryTimer: null,
      p2pOpenTimer: null,
      slowTimer: null,
      steps: [
        newStep("relay", "안전 릴레이 연결", "active", "연결 중…"),
        newStep("p2p", "P2P 직접 연결", "active", "주소 준비 중…"),
      ],
    };
    state.net = net;
    host = newHostRoom(code, state.settings);
    host.rev += 1;
    state.view = "connecting";
    state.connectingMsg = "방을 여는 중이에요…";
    state.connectingCode = code;
    render();

    // 8초가 지나도 아무 경로도 열리지 않으면 진단 표시를 솔직하게 실패로 바꾼다. (뒤에서 계속 재시도는 함)
    net.slowTimer = setTimeout(function () {
      net.slowTimer = null;
      if (state.net !== net || net.status === "connected") return;
      if (!net.relayReady) setStep(net, "relay", "fail", "응답 없음 · 인터넷 연결 확인");
      if (!net.p2pReady && !net.peer) setStep(net, "p2p", "fail", net.p2pError === "unavailable-id" ? "P2P 주소 사용 중" : "응답 없음");
      if (state.view === "connecting") render();
    }, 8000);

    startHostRelay(net);
    startHostPeer(net);
  }

  // 호스트: 두 경로 중 하나라도 준비되면 방을 연다.
  function markHostReady(net, kind) {
    if (!net || state.net !== net || net.role !== "host") return;
    if (kind === "relay") net.relayReady = true;
    else if (kind === "p2p") net.p2pReady = true;
    updateHostTransport(net);
    if (net.status !== "connected") {
      net.status = "connected";
      if (net.slowTimer) { clearTimeout(net.slowTimer); net.slowTimer = null; }
      state.room = null;
      state.view = "room";
      state.selected = -1;
      rememberRoom({ code: net.code, mode: host.mode, size: host.size });
      hostPublishFull(false);
      render();
      showToast("방을 열었어요! 가족을 초대해 보세요.");
    } else {
      updateBadge();
    }
  }

  function startHostRelay(net) {
    const FR = window.FamilyRelay;
    if (!FR || typeof FR.createHostSession !== "function") {
      setStep(net, "relay", "fail", "릴레이 모듈 없음");
      return;
    }
    setStep(net, "relay", "active", "연결 중…");
    try {
      net.relay = FR.createHostSession({
        game: RELAY_GAME,
        code: net.code,
        onConn: function (conn) {
          if (state.net !== net || !host) {
            try { conn.close(); } catch (e) {}
            return;
          }
          wireHostConn(conn);
        },
        onStatus: function (st) {
          if (state.net !== net) return;
          if (st.state === "ready") {
            net.relayBroker = st.broker || "";
            setStep(net, "relay", "ok", "연결됨" + (st.broker ? " (" + st.broker + ")" : ""));
          } else if (st.state === "connecting") {
            setStep(net, "relay", "active", "연결 중…");
          } else if (st.state === "reconnecting") {
            setStep(net, "relay", "warn", "다시 연결 중…");
          }
          if (state.view === "connecting") render();
          else updateBadge();
        },
        onReady: function () {
          markHostReady(net, "relay");
        },
        onDown: function () {
          if (state.net === net && net.status === "connected") {
            showToast("릴레이 연결이 잠시 끊겼어요. 자동으로 다시 연결할게요.");
          }
        },
        onUp: function () {
          if (state.net === net && net.status === "connected") updateBadge();
        },
      });
    } catch (e) {
      setStep(net, "relay", "fail", "릴레이를 시작하지 못했어요");
    }
  }

  function startHostPeer(net) {
    if (!net || state.net !== net || net.role !== "host") return;
    if (typeof window.Peer !== "function") {
      net.p2pFailed = true;
      net.p2pError = "no-lib";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", "연결 모듈 없음");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      else updateBadge();
      return;
    }
    if (net.peerAttempts >= HOST_PEER_MAX_ATTEMPTS) {
      net.p2pFailed = true;
      net.p2pError = net.p2pError || "attempts";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", net.relayReady ? "P2P 실패 · 릴레이로 연결됨" : "P2P 주소를 열지 못했어요");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      else updateBadge();
      return;
    }
    net.peerAttempts += 1;
    const code = net.code;

    let peer;
    try {
      peer = new window.Peer(PEER_PREFIX + code, buildPeerOptions());
    } catch (e) {
      scheduleHostPeerRetry(net, "create");
      return;
    }
    net.peerPending = peer;
    let abandoned = false;

    const abandon = function () {
      abandoned = true;
      if (net.p2pOpenTimer) {
        clearTimeout(net.p2pOpenTimer);
        net.p2pOpenTimer = null;
      }
      if (net.peerPending === peer) net.peerPending = null;
      try { peer.destroy(); } catch (e) {}
    };

    if (net.p2pOpenTimer) clearTimeout(net.p2pOpenTimer);
    net.p2pOpenTimer = setTimeout(function () {
      net.p2pOpenTimer = null;
      if (abandoned || state.net !== net || net.peer === peer) return;
      abandon();
      scheduleHostPeerRetry(net, "timeout");
    }, HOST_PEER_OPEN_TIMEOUT_MS);

    peer.on("open", function () {
      if (state.net !== net) {
        try { peer.destroy(); } catch (e) {}
        return;
      }
      if (net.peer === peer) {
        // peer.reconnect() 로 시그널링이 되살아나 다시 open이 온 경우 — 방과 기존 연결은 그대로 유지한다.
        net.p2pReady = true;
        setStep(net, "p2p", "ok", "직접 연결 준비됨");
        updateHostTransport(net);
        updateBadge();
        return;
      }
      if (abandoned || net.peer) {
        try { peer.destroy(); } catch (e) {}
        return;
      }
      abandoned = true;
      if (net.p2pOpenTimer) {
        clearTimeout(net.p2pOpenTimer);
        net.p2pOpenTimer = null;
      }
      if (net.peerPending === peer) net.peerPending = null;
      net.peer = peer;
      net.peerAttempts = 0;
      net.reconnectTimer = null;
      wireHostPeer(peer);
      startHostHealthCheck(net);
      requestHostWakeLock();
      setStep(net, "p2p", "ok", "직접 연결 준비됨");
      markHostReady(net, "p2p");
      hostPublishFull(false);
    });

    peer.on("error", function (err) {
      const type = err && err.type ? err.type : "unknown";
      if (state.net !== net) return;
      if (net.peer !== peer) {
        if (abandoned) return;
        abandon();
        if (type === "unavailable-id") {
          net.p2pFailed = true;
          net.p2pError = type;
          setStep(net, "p2p", "warn", "P2P 주소가 사용 중이라 릴레이로 연결");
          updateHostTransport(net);
          if (state.view === "connecting") render();
          else updateBadge();
          return;
        }
        scheduleHostPeerRetry(net, type);
        return;
      }
      if (type === "peer-unavailable") return;
      if (type === "network" || type === "server-error" || type === "socket-error" || type === "socket-closed" || type === "unavailable-id") {
        if (net.status === "connected") noteNetIssue();
        scheduleHostReconnect(net, 1500);
      } else {
        console.warn("[sudoku] host peer error", err);
      }
    });

    peer.on("disconnected", function () {
      if (peer.destroyed || state.net !== net) return;
      if (net.peer !== peer) return;
      scheduleHostReconnect(net, 1500);
    });
  }

  function scheduleHostPeerRetry(net, why) {
    if (!net || state.net !== net || net.role !== "host" || net.p2pReady) return;
    if (net.peerAttempts >= HOST_PEER_MAX_ATTEMPTS) {
      net.p2pFailed = true;
      net.p2pError = why || "attempts";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", net.relayReady ? "P2P 실패 · 릴레이로 연결됨" : "P2P 연결 실패");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      else updateBadge();
      return;
    }
    setStep(net, "p2p", "warn", "다시 시도 중… (" + (net.peerAttempts + 1) + "/" + HOST_PEER_MAX_ATTEMPTS + ")");
    if (state.view === "connecting") render();
    if (net.peerRetryTimer) clearTimeout(net.peerRetryTimer);
    net.peerRetryTimer = setTimeout(function () {
      net.peerRetryTimer = null;
      if (state.net !== net || net.p2pReady) return;
      startHostPeer(net);
    }, Math.min(1200 * net.peerAttempts, 4000));
  }

  // 호스트 쪽 연결(PeerJS DataConnection 이든 릴레이 RelayConn 이든) 공통 배선
  function wireHostConn(conn) {
    if (!host) {
      try { conn.close(); } catch (e) {}
      return;
    }
    host.conns.set(conn.peer, conn);
    conn.on("data", function (msg) { onHostData(conn, msg); });
    conn.on("close", function () { onHostConnClosed(conn); });
    conn.on("error", function () { onHostConnClosed(conn); });
    if (conn.transport !== "relay") attachHostIceWatch(conn);
  }

  function wireHostPeer(peer) {
    peer.on("connection", function (conn) {
      wireHostConn(conn);
    });
  }

  function onHostData(conn, msg) {
    const h = host;
    if (!h || !msg || typeof msg !== "object") return;
    const pid = h.byPeer.get(conn.peer);

    if (msg.t === "hello") {
      if (pid) {
        // 이미 이 연결로 입장한 참가자
        safeSend(conn, { t: "welcome", pid: pid, room: hostView(pid) });
        return;
      }
      const wantPid = typeof msg.pid === "string" ? msg.pid.slice(0, 24) : "";
      const existingSeat = wantPid ? hostSeat(wantPid) : -1;

      if (h.players.length >= MAX_PLAYERS && existingSeat < 0) {
        safeSend(conn, { t: "reject_join", message: "정원(4명)이 가득 찼어요!" });
        setTimeout(function () {
          try {
            conn.close();
          } catch (e) {}
        }, 250);
        return;
      }

      let seat = existingSeat;
      if (seat >= 0) {
        h.players[seat].connected = true;
        h.players[seat].name = sanitizeName(msg.name, h.players[seat].name);
        h.players[seat].emoji = sanitizeEmoji(msg.emoji, h.players[seat].emoji);
      } else {
        seat = h.players.length;
        h.players.push({
          id: wantPid || "g" + Math.random().toString(36).slice(2, 9),
          name: sanitizeName(msg.name, "가족"),
          emoji: sanitizeEmoji(msg.emoji, "🙂"),
          ci: pickSeatColor(h.players, typeof msg.ci === "number" ? msg.ci : -1),
          score: 0,
          wrong: 0,
          connected: true,
          cooldownUntil: 0,
        });
      }
      const newPid = h.players[seat].id;
      h.byPeer.set(conn.peer, newPid);
      safeSend(conn, { t: "welcome", pid: newPid, room: hostView(newPid) });
      hostPublishFull();
      if (h.phase === "lobby") {
        showToast(h.players[seat].emoji + " " + h.players[seat].name + " 님이 들어왔어요.");
      }
      return;
    }

    if (!pid) return;

    if (msg.t === "ping") {
      safeSend(conn, { t: "pong", ts: msg.ts });
      return;
    }

    if (msg.t === "enter") {
      hostAcceptAndBroadcast(pid, msg.i, msg.v);
      return;
    }

    if (msg.t === "hint") {
      if (h.phase === "playing") hostHint(pid);
      return;
    }

    if (msg.t === "leave") {
      onHostConnClosed(conn);
      try {
        conn.close();
      } catch (e) {}
      return;
    }
  }

  function sanitizeName(raw, fallback) {
    let s = String(raw == null ? "" : raw).replace(/\s+/g, " ").trim().slice(0, 16);
    if (!s) s = fallback || "가족";
    return s;
  }

  function sanitizeEmoji(raw, fallback) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) return fallback || "🙂";
    if (s.length > 4) return fallback || "🙂";
    return s;
  }

  function rejectInfo(res) {
    const mode = host ? host.mode : "coop";
    if (res.reason === "given") return { message: "처음부터 채워진 칸이에요." };
    if (res.reason === "taken") return { message: "이미 채워진 칸이에요!" };
    if (res.reason === "cooldown") return { message: "잠깐! " + Math.max(1, Math.ceil((res.wait || 0) / 1000)) + "초 뒤에 다시!" };
    if (res.reason === "wrong") {
      return { message: mode === "versus" ? "아쉬워요! 2초 뒤에 다시 도전!" : "아쉬워요, 그 숫자가 아니에요!" };
    }
    if (res.reason === "phase") return { message: "지금은 칸을 채울 수 없어요." };
    return { message: "지금은 넣을 수 없어요." };
  }

  function onHostConnClosed(conn) {
    const h = host;
    if (!h) return;
    const pid = h.byPeer.get(conn.peer);
    h.conns.delete(conn.peer);
    h.byPeer.delete(conn.peer);
    if (!pid) return;
    const seat = hostSeat(pid);
    if (seat < 0) return;
    if (h.phase === "lobby") {
      const left = h.players[seat];
      h.players.splice(seat, 1);
      showToast((left.emoji || "") + " " + left.name + " 님이 나갔어요.");
      hostPublishFull();
    } else if (host.players[seat].connected) {
      host.players[seat].connected = false;
      hostPublishFull();
      if (h.phase === "playing") showToast(host.players[seat].name + " 님의 연결이 끊겼어요.");
    }
  }

  // ---------------------------------------------------------------- host: game
  function hostAcceptEntry(pid, i, v) {
    const h = host;
    if (!h || !h.puzzle || h.phase !== "playing") return { ok: false, reason: "phase" };
    const n = h.n;
    const idx = Number(i);
    const val = Number(v);
    if (!Number.isInteger(idx) || idx < 0 || idx >= n * n) return { ok: false, reason: "bad" };
    if (!Number.isInteger(val) || val < 1 || val > n) return { ok: false, reason: "bad" };
    const seat = hostSeat(pid);
    if (seat < 0) return { ok: false, reason: "seat" };
    const p = h.players[seat];
    if (h.puzzle.given[idx]) return { ok: false, reason: "given" };
    if (h.puzzle.cells[idx]) return { ok: false, reason: "taken" };
    const now = Date.now();
    if (h.mode === "versus" && p.cooldownUntil > now) {
      return { ok: false, reason: "cooldown", wait: p.cooldownUntil - now };
    }
    if (h.puzzle.solution[idx] !== val) {
      p.wrong += 1;
      if (h.mode === "versus") p.cooldownUntil = now + VERSUS_COOLDOWN_MS;
      return { ok: false, reason: "wrong" };
    }
    h.puzzle.cells[idx] = val;
    h.puzzle.owners[idx] = seat;
    h.puzzle.filled += 1;
    p.score += 1;
    return { ok: true, seat: seat, filled: h.puzzle.filled, solved: h.puzzle.filled === n * n };
  }

  function hostScores() {
    return host
      ? host.players.map(function (p) {
          return [p.id, p.score];
        })
      : [];
  }

  function hostAcceptAndBroadcast(pid, i, v) {
    const res = hostAcceptEntry(pid, i, v);
    if (!res.ok) {
      hostSendTo(pid, { t: "reject", i: i, v: v, reason: res.reason, message: rejectInfo(res).message, wait: res.wait || 0 });
      return res;
    }
    const entries = [[i, v, res.seat]];
    hostApplyEntries(entries);
    hostBroadcast({ t: "move", entries: entries, scores: hostScores(), filled: res.filled, by: pid, hintsLeft: host.hintsLeft });
    if (res.solved) hostFinish("solved");
    return res;
  }

  function hostApplyEntries(entries) {
    if (!state.room) return;
    entries.forEach(function (e) {
      paintCell(e[0], true);
    });
    refreshScores();
    refreshFilled();
  }

  function hostHint(pid) {
    const h = host;
    if (!h || !h.puzzle || h.phase !== "playing") return;
    if (h.mode === "versus") {
      hostSendTo(pid, { t: "notice", message: "경쟁 모드에서는 힌트를 쓸 수 없어요." });
      return;
    }
    if (h.hintsLeft <= 0) {
      hostSendTo(pid, { t: "notice", message: "힌트를 모두 썼어요." });
      return;
    }
    const n = h.n;
    const empties = [];
    for (let i = 0; i < n * n; i++) {
      if (!h.puzzle.cells[i]) empties.push(i);
    }
    if (!empties.length) return;
    const idx = empties[Math.floor(Math.random() * empties.length)];
    const val = h.puzzle.solution[idx];
    h.puzzle.cells[idx] = val;
    h.puzzle.owners[idx] = -2;
    h.puzzle.filled += 1;
    h.hintsLeft -= 1;
    if (state.room) state.room.hintsLeft = h.hintsLeft;
    const entries = [[idx, val, -2]];
    hostApplyEntries(entries);
    hostBroadcast({ t: "move", entries: entries, scores: hostScores(), filled: h.puzzle.filled, by: "hint", hintsLeft: h.hintsLeft });
    refreshHintBtn();
    if (h.puzzle.filled === n * n) hostFinish("solved");
  }

  function startTick() {
    stopTick();
    tickTimer = setInterval(function () {
      if (!host || host.phase !== "playing") return;
      const left = host.duration ? Math.max(0, host.endsAt - Date.now()) : 0;
      hostBroadcast({ t: "tick", left: left, unlimited: host.duration === 0 });
      if (state.room) {
        state.room.left = left;
        refreshTimer();
      }
      if (host.duration && left <= 0) hostFinish("timeout");
    }, 1000);
  }

  function stopTick() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function hostStart() {
    const h = host;
    if (!h) return;
    if (h.phase === "playing") return;
    const size = getSize(h.size);
    h.puzzle = makePuzzle(size, h.diff);
    h.n = size.n;
    h.bh = size.bh;
    h.bw = size.bw;
    h.players.forEach(function (p) {
      p.score = 0;
      p.wrong = 0;
      p.cooldownUntil = 0;
    });
    h.phase = "playing";
    h.reason = "";
    h.winners = [];
    h.hintsLeft = HINTS_TOTAL;
    h.startsAt = Date.now();
    h.endsAt = h.duration ? h.startsAt + h.duration * 1000 : 0;
    h.leftMs = h.duration ? h.duration * 1000 : 0;
    state.selected = -1;
    state.zoom = 1;
    state.buffer = "";
    state.pending = null;
    state.finishedShown = 0;
    hostPublishFull(false);
    render();
    startTick();
    playTone(660, 0.1, "triangle", 0.09);
    playTone(880, 0.16, "sine", 0.07, 0.09);
  }

  function hostFinish(reason) {
    const h = host;
    if (!h || h.phase !== "playing") return;
    h.phase = "finished";
    h.reason = reason;
    h.leftMs = h.duration ? Math.max(0, h.endsAt - Date.now()) : 0;
    stopTick();
    if (h.mode === "coop") {
      h.winners = reason === "solved"
        ? h.players.filter(function (p) {
            return p.connected;
          }).map(function (p) {
            return p.id;
          })
        : [];
      if (!h.winners.length && reason === "solved") {
        h.winners = h.players.map(function (p) {
          return p.id;
        });
      }
    } else {
      let top = 0;
      h.players.forEach(function (p) {
        if (p.score > top) top = p.score;
      });
      h.winners = top > 0
        ? h.players.filter(function (p) {
            return p.score === top;
          }).map(function (p) {
            return p.id;
          })
        : [];
    }
    hostPublishFull(false);
    render();
  }

  function hostUpdateConfig(patch) {
    const h = host;
    if (!h) return;
    if (h.phase === "playing") {
      showToast("게임 중에는 설정을 바꿀 수 없어요.");
      return;
    }
    if (patch.mode && patch.mode !== h.mode) h.mode = patch.mode === "versus" ? "versus" : "coop";
    if (patch.size && patch.size !== h.size) {
      const size = getSize(patch.size);
      h.size = size.n;
      h.n = size.n;
      h.bh = size.bh;
      h.bw = size.bw;
    }
    if (patch.diff) h.diff = getDiff(patch.diff).id;
    if (typeof patch.duration === "number") h.duration = getDuration(patch.duration).v;
    if (h.phase === "finished") {
      h.phase = "lobby";
      h.puzzle = null;
      h.winners = [];
      h.reason = "";
      h.leftMs = h.duration * 1000;
      h.players.forEach(function (p) {
        p.score = 0;
        p.wrong = 0;
      });
      state.finishedShown = 0;
      state.selected = -1;
    }
    hostPublishFull(false);
    render();
  }

  function hostBackToLobby() {
    if (!host) return;
    hostUpdateConfig({});
  }

  function closeHostRoom(notifyMsg) {
    const oldHost = host;
    const oldNet = state.net && state.net.role === "host" ? state.net : null;
    host = null;
    stopTick();
    stopHostHealthCheck();
    releaseHostWakeLock();
    if (oldNet) {
      if (oldNet.reconnectTimer) {
        clearTimeout(oldNet.reconnectTimer);
        oldNet.reconnectTimer = null;
      }
      if (oldNet.peerRetryTimer) {
        clearTimeout(oldNet.peerRetryTimer);
        oldNet.peerRetryTimer = null;
      }
      if (oldNet.p2pOpenTimer) {
        clearTimeout(oldNet.p2pOpenTimer);
        oldNet.p2pOpenTimer = null;
      }
      if (oldNet.slowTimer) {
        clearTimeout(oldNet.slowTimer);
        oldNet.slowTimer = null;
      }
    }
    if (oldNet && state.net === oldNet) state.net = null;
    if (oldHost) {
      if (notifyMsg) {
        oldHost.conns.forEach(function (conn) {
          safeSend(conn, { t: "closed", message: notifyMsg });
        });
      }
      setTimeout(function () {
        oldHost.conns.forEach(function (c) {
          try {
            c.close();
          } catch (e) {}
        });
        try {
          if (oldNet && oldNet.peer && !oldNet.peer.destroyed) oldNet.peer.destroy();
        } catch (e) {}
        // 'closed' 안내가 릴레이로 빠져나갈 시간을 준 뒤 릴레이 연결을 정리한다.
        if (oldNet && oldNet.relay) {
          try { oldNet.relay.stop(); } catch (e) {}
          oldNet.relay = null;
        }
      }, 450);
    } else if (oldNet) {
      try {
        if (oldNet.peer && !oldNet.peer.destroyed) oldNet.peer.destroy();
      } catch (e) {}
      if (oldNet.relay) {
        try { oldNet.relay.stop(); } catch (e) {}
        oldNet.relay = null;
      }
    }
  }

  // ---------------------------------------------------------------- guest
  function cleanupNet() {
    const net = state.net;
    state.net = null;
    stopHeartbeat();
    if (net && net.role === "host") {
      stopHostHealthCheck();
      releaseHostWakeLock();
    }
    if (!net) return;
    net.leaving = true;
    if (net.retryTimer) {
      clearTimeout(net.retryTimer);
      net.retryTimer = null;
    }
    if (net.attemptTimer) {
      clearTimeout(net.attemptTimer);
      net.attemptTimer = null;
    }
    if (net.reconnectTimer) {
      clearTimeout(net.reconnectTimer);
      net.reconnectTimer = null;
    }
    if (net.autoReconnectTimer) {
      clearTimeout(net.autoReconnectTimer);
      net.autoReconnectTimer = null;
    }
    if (net.peerRetryTimer) {
      clearTimeout(net.peerRetryTimer);
      net.peerRetryTimer = null;
    }
    if (net.p2pOpenTimer) {
      clearTimeout(net.p2pOpenTimer);
      net.p2pOpenTimer = null;
    }
    if (net.slowTimer) {
      clearTimeout(net.slowTimer);
      net.slowTimer = null;
    }
    if (net.relayLink) {
      try { net.relayLink.dispose(); } catch (e) {}
      net.relayLink = null;
    }
    if (net.relay) {
      try { net.relay.stop(); } catch (e) {}
      net.relay = null;
    }
    try {
      if (net.conn) net.conn.close();
    } catch (e) {}
    try {
      if (net.peer && !net.peer.destroyed) net.peer.destroy();
    } catch (e) {}
    if (net.conns && typeof net.conns.forEach === "function") {
      net.conns.forEach(function (c) {
        try {
          c.close();
        } catch (e) {}
      });
    }
  }

  function guestJoinFailed(net, message) {
    if (state.net !== net) return;
    cleanupNet();
    state.view = "lobby";
    state.room = null;
    state.selected = -1;
    render();
    showToast(message);
  }

  function startHeartbeat(net) {
    stopHeartbeat();
    net.lastPongAt = Date.now();
    heartbeatTimer = setInterval(function () {
      if (state.net !== net || net.role !== "guest") return;
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - net.lastPongAt > HOST_LOST_MS) {
        onHostLost(net, null);
        return;
      }
      if (net.conn && net.conn.open) {
        try {
          net.conn.send({ t: "ping", ts: now });
        } catch (e) {}
      }
    }, HEARTBEAT_MS);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function onHostLost(net, message, opts) {
    if (state.net !== net || net.status === "host-lost") return;
    opts = opts || {};
    net.status = "host-lost";
    net.lostMessage = message || "호스트와의 연결이 끊겼어요. 호스트가 화면을 닫았거나 연결이 불안정할 수 있어요.";
    stopHeartbeat();
    try {
      if (net.conn) net.conn.close();
    } catch (e) {}
    if (net.relayLink) {
      try { net.relayLink.dispose(); } catch (e) {}
      net.relayLink = null;
    }
    try {
      if (net.peer && !net.peer.destroyed) net.peer.destroy();
    } catch (e) {}
    net.conn = null;
    net.peer = null;
    net.noAutoReconnect = !!opts.noAuto;
    render();
    if (!net.noAutoReconnect) scheduleGuestAutoReconnect(net);
  }

  // 호스트가 사라졌을 때 자동으로 몇 번 다시 붙어 본다. (수동 [다시 연결하기] 버튼도 그대로 남는다)
  function scheduleGuestAutoReconnect(net) {
    if (!net || state.net !== net || net.status !== "host-lost" || net.noAutoReconnect) return;
    if (net.autoReconnectTimer) return;
    const attempt = (net.autoReconnectCount || 0) + 1;
    if (attempt > GUEST_AUTO_RECONNECT_MAX) {
      net.autoReconnectActive = false;
      render();
      return;
    }
    net.autoReconnectCount = attempt;
    net.autoReconnectActive = true;
    net.autoReconnectTimer = setTimeout(function () {
      net.autoReconnectTimer = null;
      if (state.net !== net || net.status !== "host-lost") return;
      if (!net.code) return;
      guestConnect(net.code, { reconnect: true });
    }, Math.min(1200 * attempt, 4000));
  }

  function onGuestConnClosed(net) {
    if (state.net !== net || net.leaving) return;
    if (!net.joined) {
      if (net.onJoinConnClosed) {
        net.onJoinConnClosed();
        return;
      }
      guestJoinFailed(net, "방에 연결하지 못했어요. 호스트가 방을 닫았거나 연결이 끊겼어요.");
      return;
    }
    onHostLost(net, null);
  }

  // 게스트 P2P 연결이 살아 있는지 감시한다. 'disconnected'가 이어지면 restartIce 후, 그래도 안 되면 자동 재연결.
  function attachGuestIceWatch(net, conn) {
    let pc = null;
    try {
      pc = conn && conn.peerConnection ? conn.peerConnection : null;
    } catch (e) {}
    if (!pc || typeof pc.addEventListener !== "function") return;
    let timer = null;
    let restarts = 0;
    const onState = function () {
      if (state.net !== net || net.conn !== conn || !net.joined) return;
      const ics = pc.iceConnectionState;
      if (ics === "connected" || ics === "completed") {
        if (timer) { clearTimeout(timer); timer = null; }
        restarts = 0;
        return;
      }
      if (ics !== "disconnected" && ics !== "failed") return;
      if (timer) return;
      timer = setTimeout(function () {
        timer = null;
        if (state.net !== net || net.conn !== conn || !net.joined) return;
        const now = pc.iceConnectionState;
        if (now === "connected" || now === "completed") return;
        if (restarts < 2 && typeof pc.restartIce === "function") {
          restarts += 1;
          try { pc.restartIce(); return; } catch (e) {}
        }
        if (net.status === "connected") {
          onHostLost(net, "P2P 연결이 끊겨 다시 연결하고 있어요…");
        }
      }, 3500);
    };
    try {
      pc.addEventListener("iceconnectionstatechange", onState);
    } catch (e) {}
  }

  function guestConnect(code, opts) {
    opts = opts || {};
    const clean = String(code || "").replace(/\D/g, "").slice(0, 4);
    if (clean.length !== 4) {
      showToast("4자리 방 코드를 입력해 주세요.");
      return;
    }
    const hasPeer = typeof window.Peer === "function";
    const hasRelay = !!(window.FamilyRelay && typeof window.FamilyRelay.createGuestLink === "function");
    if (!hasPeer && !hasRelay) {
      showToast("연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
      return;
    }
    cleanupNet();
    closeHostRoom(null);
    state.inviteCode = "";
    state.room = null;
    state.selected = -1;

    const storedPid = readPid(clean);
    const net = {
      role: "guest",
      status: "connecting",
      code: clean,
      peer: null,
      conn: null,
      transport: "",
      joined: false,
      you: "",
      lastPongAt: Date.now(),
      joining: true,
      leaving: false,
      reconnecting: !!opts.reconnect,
      lostMessage: "",
      relayLink: null,
      relayRounds: 0,
      autoReconnectTimer: null,
      autoReconnectCount: 0,
      autoReconnectActive: false,
      steps: [
        newStep("signal", "시그널링 서버(PeerJS)", hasPeer ? "active" : "warn", hasPeer ? "연결 중…" : "건너뜀"),
        newStep("dial", "P2P 직접 연결", "pending", hasPeer ? "" : "건너뜀"),
        newStep("relay", "안전 릴레이", "pending", "P2P가 안 되면 자동으로 연결"),
      ],
    };
    state.net = net;
    state.view = "connecting";
    state.connectingMsg = opts.reconnect
      ? "방 " + clean + "에 다시 연결하는 중이에요…"
      : "방 " + clean + "에 들어가는 중이에요…";
    state.connectingCode = clean;
    render();

    let done = false;
    let peer = null;
    let currentConn = null;
    let relayLink = null;
    let signalTimer = null;
    let signalRetryTimer = null;
    let dialTimer = null;
    let relayTimer = null;
    let relayRound = 0;
    let signalTries = 0;
    let dialAttempts = 0;

    const ui = function () {
      if (state.net === net && state.view === "connecting") render();
      else if (state.net === net) updateBadge();
    };

    const clearTimers = function (which) {
      if (which.signal && signalTimer) { clearTimeout(signalTimer); signalTimer = null; }
      if (which.signalRetry && signalRetryTimer) { clearTimeout(signalRetryTimer); signalRetryTimer = null; }
      if (which.dial && dialTimer) { clearTimeout(dialTimer); dialTimer = null; }
      if (which.relay && relayTimer) { clearTimeout(relayTimer); relayTimer = null; }
    };

    const stopP2P = function () {
      clearTimers({ signal: true, signalRetry: true, dial: true });
      const conn = currentConn && currentConn !== relayLink ? currentConn : null;
      if (conn) {
        currentConn = null;
        if (net.conn === conn) net.conn = null;
        try { conn.close(); } catch (e) {}
      }
      const p = peer;
      peer = null;
      if (p) { try { if (!p.destroyed) p.destroy(); } catch (e) {} }
      if (net.peer) net.peer = null;
    };

    const cleanupAll = function () {
      stopP2P();
      clearTimers({ relay: true });
      if (relayLink) {
        try { relayLink.dispose(); } catch (e) {}
        relayLink = null;
      }
      net.relayLink = null;
      if (currentConn && currentConn !== net.conn) {
        try { currentConn.dispose ? currentConn.dispose() : currentConn.close(); } catch (e) {}
      }
    };

    const finalFail = function (message) {
      if (done || net.joined) return;
      done = true;
      cleanupAll();
      if (state.net !== net) return;
      guestJoinFailed(net, message);
    };

    const onJoined = function (conn) {
      if (done) return;
      done = true;
      clearTimers({ signal: true, signalRetry: true, dial: true, relay: true });
      const isRelay = conn === relayLink || conn.transport === "relay";
      net.transport = isRelay ? "relay" : "p2p";
      net.conn = conn;
      currentConn = conn;
      net.autoReconnectCount = 0;
      if (isRelay) {
        setStep(net, "relay", "ok", "연결됨");
        if (relayLink !== conn) {
          try { if (relayLink) relayLink.dispose(); } catch (e) {}
          relayLink = null;
          net.relayLink = null;
        }
        stopP2P();
      } else {
        setStep(net, "dial", "ok", "연결됨");
        setStep(net, "relay", "pending", "P2P로 연결되어 사용 안 함");
        if (relayLink) {
          try { relayLink.dispose(); } catch (e) {}
          relayLink = null;
          net.relayLink = null;
        }
        attachGuestIceWatch(net, conn);
      }
      updateBadge();
    };

    const guestHello = function () {
      return {
        t: "hello",
        pid: storedPid || "",
        name: state.profile.name,
        emoji: state.profile.emoji,
        ci: state.profile.ci,
      };
    };

    // ---------------- ② 안전 릴레이 (폴백)
    const startRelayRound = function (why) {
      if (done || net.joined || state.net !== net) return;
      const FR = window.FamilyRelay;
      if (!FR || typeof FR.createGuestLink !== "function") {
        setStep(net, "relay", "fail", "릴레이 모듈 없음");
        finalFail("방 " + clean + "에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
        return;
      }
      relayRound += 1;
      net.relayRounds = relayRound;
      if (relayRound > GUEST_RELAY_MAX_ROUNDS) {
        setStep(net, "relay", "fail", "연결 실패");
        finalFail(
          "그 코드의 방을 찾지 못했어요. ① 호스트가 지금 스도쿠 화면을 켜 두었는지, ② 인터넷 연결이 좋은지 확인해 주세요. 잠시 뒤 다시 시도해도 돼요."
        );
        return;
      }
      if (relayLink) {
        try { relayLink.dispose(); } catch (e) {}
        relayLink = null;
        net.relayLink = null;
      }
      setStep(net, "relay", "active", relayRound > 1 ? "다시 연결 중… (" + relayRound + "/" + GUEST_RELAY_MAX_ROUNDS + ")" : "연결 중…");
      ui();

      let link = null;
      link = FR.createGuestLink({
        game: RELAY_GAME,
        code: clean,
        brokerOffset: relayRound - 1,
        autoOpen: false,
        onStatus: function (st) {
          if (state.net !== net || net.joined || currentConn !== link) return;
          if (st.state === "connecting") {
            setStep(net, "relay", "active", "연결 중…");
          } else if (st.state === "reconnecting") {
            setStep(net, "relay", "active", "다시 연결 중…");
          } else if (st.state === "ready") {
            setStep(net, "relay", "active", "입장 중…" + (st.broker ? " (" + st.broker + ")" : ""));
            net.autoReconnectCount = 0;
          }
          ui();
        },
      });
      relayLink = link;
      net.relayLink = link;
      currentConn = link;
      net.conn = link;

      link.on("open", function () {
        if (state.net !== net || net.joined || currentConn !== link) return;
        try {
          link.send(guestHello());
        } catch (e) {}
      });
      link.on("data", function (msg) {
        if (state.net !== net || currentConn !== link) return;
        clearTimers({ relay: true });
        net.transport = "relay";
        onGuestData(net, msg);
        if (state.net !== net) { done = true; cleanupAll(); return; }
        if (net.joined) onJoined(link);
      });
      link.on("close", function () {
        if (state.net !== net || currentConn !== link) return;
        if (!net.joined) {
          clearTimers({ relay: true });
          if (currentConn === link) { currentConn = null; net.conn = null; }
          startRelayRound("close");
        } else {
          onGuestConnClosed(net);
        }
      });

      link.start().then(function () {
        if (state.net !== net || net.joined || currentConn !== link) return;
        link.activate();
        clearTimers({ relay: true });
        relayTimer = setTimeout(function () {
          relayTimer = null;
          if (state.net !== net || net.joined || currentConn !== link) return;
          try { link.dispose(); } catch (e) {}
          if (relayLink === link) relayLink = null;
          if (currentConn === link) { currentConn = null; net.conn = null; }
          startRelayRound("timeout");
        }, GUEST_RELAY_TIMEOUT_MS);
      });
    };

    const fallBackToRelay = function (why) {
      if (done || net.joined || state.net !== net) return;
      stopP2P();
      if (currentConn && currentConn !== relayLink) {
        try { currentConn.close(); } catch (e) {}
      }
      currentConn = null;
      net.conn = null;
      startRelayRound(why);
    };

    // ---------------- ① P2P (PeerJS)
    const handleDialFailure = function (conn, why) {
      if (done || net.joined || state.net !== net) return;
      clearTimers({ dial: true });
      if (currentConn === conn) { currentConn = null; net.conn = null; }
      try { if (conn) conn.close(); } catch (e) {}
      if (why === "peer-unavailable" && dialAttempts < GUEST_DIAL_MAX && peer && !peer.destroyed) {
        setStep(net, "dial", "warn", "다시 찾는 중… (" + (dialAttempts + 1) + "/" + GUEST_DIAL_MAX + ")");
        ui();
        signalRetryTimer = setTimeout(function () {
          signalRetryTimer = null;
          if (done || net.joined || state.net !== net) return;
          dialP2P(peer);
        }, GUEST_DIAL_RETRY_DELAY_MS);
        return;
      }
      let detail = "P2P 직접 연결 실패";
      if (why === "peer-unavailable") detail = "P2P로 방을 찾지 못함";
      else if (why === "timeout") detail = "P2P 응답 시간 초과";
      else if (why && why.indexOf("ice") === 0) detail = "P2P 직접 연결 불가";
      setStep(net, "dial", "fail", detail);
      ui();
      fallBackToRelay(why);
    };

    const dialP2P = function (p) {
      if (done || net.joined || state.net !== net || peer !== p) return;
      dialAttempts += 1;
      setStep(net, "dial", "active", dialAttempts > 1 ? "다시 시도 중… (" + dialAttempts + "/" + GUEST_DIAL_MAX + ")" : "방 찾는 중…");
      ui();
      let conn;
      try {
        conn = p.connect(PEER_PREFIX + clean, { reliable: true });
      } catch (e) {
        handleDialFailure(null, "connect-error");
        return;
      }
      currentConn = conn;
      net.conn = conn;
      clearTimers({ dial: true });
      dialTimer = setTimeout(function () {
        dialTimer = null;
        if (state.net !== net || net.joined || currentConn !== conn) return;
        handleDialFailure(conn, "timeout");
      }, GUEST_DIAL_TIMEOUT_MS);

      conn.on("open", function () {
        if (state.net !== net || currentConn !== conn || net.joined) return;
        clearTimers({ dial: true });
        setStep(net, "dial", "ok", "연결됨 · 입장 중…");
        ui();
        try {
          conn.send(guestHello());
        } catch (e) {}
      });
      conn.on("data", function (msg) {
        if (state.net !== net || currentConn !== conn) return;
        clearTimers({ dial: true });
        net.transport = "p2p";
        onGuestData(net, msg);
        if (state.net !== net) { done = true; cleanupAll(); return; }
        if (net.joined) onJoined(conn);
      });
      conn.on("close", function () {
        if (state.net !== net || currentConn !== conn) return;
        if (!net.joined) {
          handleDialFailure(conn, "closed");
        } else {
          onGuestConnClosed(net);
        }
      });
      conn.on("error", function () {
        // PeerJS 1.5.4는 ICE failed 시 negotiation-failed 오류를 내고 close() 한다 → close 핸들러에서 처리
      });
      conn.on("iceStateChanged", function (s) {
        if (state.net !== net || currentConn !== conn || net.joined) return;
        if (s === "failed" || s === "closed") handleDialFailure(conn, "ice-" + s);
      });
    };

    const scheduleSignalRetry = function (why) {
      if (done || net.joined || state.net !== net) return;
      if (signalTries >= GUEST_SIGNAL_MAX) {
        setStep(net, "signal", "fail", "시그널링 실패");
        ui();
        fallBackToRelay(why);
        return;
      }
      setStep(net, "signal", "warn", "다시 시도 중… (" + signalTries + "/" + GUEST_SIGNAL_MAX + ")");
      ui();
      clearTimers({ signalRetry: true });
      signalRetryTimer = setTimeout(function () {
        signalRetryTimer = null;
        if (done || net.joined || state.net !== net) return;
        startP2P();
      }, 1000 * signalTries);
    };

    const startP2P = function () {
      if (done || net.joined || state.net !== net) return;
      if (!hasPeer) {
        setStep(net, "signal", "warn", "건너뜀");
        setStep(net, "dial", "warn", "건너뜀");
        ui();
        fallBackToRelay("no-lib");
        return;
      }
      signalTries += 1;
      setStep(net, "signal", "active", signalTries > 1 ? "다시 연결 중… (" + signalTries + "/" + GUEST_SIGNAL_MAX + ")" : "연결 중…");
      ui();
      let p;
      try {
        p = new window.Peer(undefined, buildPeerOptions());
      } catch (e) {
        scheduleSignalRetry("create");
        return;
      }
      peer = p;
      net.peer = p;
      let opened = false;
      clearTimers({ signal: true });
      signalTimer = setTimeout(function () {
        signalTimer = null;
        if (opened || state.net !== net || net.joined || peer !== p) return;
        try { if (!p.destroyed) p.destroy(); } catch (e) {}
        if (peer === p) peer = null;
        if (net.peer === p) net.peer = null;
        scheduleSignalRetry("timeout");
      }, GUEST_SIGNAL_TIMEOUT_MS);

      p.on("open", function () {
        if (state.net !== net || net.joined) {
          try { p.destroy(); } catch (e) {}
          return;
        }
        if (peer !== p) return;
        clearTimers({ signal: true });
        if (opened) return; // reconnect 후 다시 open — 이미 연결 시도 중이면 무시
        opened = true;
        setStep(net, "signal", "ok", "연결됨");
        ui();
        dialAttempts = 0;
        dialP2P(p);
      });

      p.on("error", function (err) {
        const type = err && err.type ? err.type : "unknown";
        if (state.net !== net || peer !== p) return;
        if (type === "peer-unavailable") {
          if (opened && currentConn && !net.joined) handleDialFailure(currentConn, "peer-unavailable");
          return;
        }
        if (type === "network" || type === "server-error" || type === "socket-error" || type === "socket-closed") {
          noteGuestNetIssue();
          if (!opened) {
            // 시그널링이 열리기 전에 실패 (socket-error 는 peer를 destroy 한다)
            clearTimers({ signal: true });
            try { if (!p.destroyed) p.destroy(); } catch (e) {}
            if (peer === p) peer = null;
            if (net.peer === p) net.peer = null;
            scheduleSignalRetry(type);
          }
          return;
        }
        console.warn("[sudoku] guest peer error", err);
      });

      p.on("disconnected", function () {
        if (state.net !== net || peer !== p || p.destroyed) return;
        if (!opened) return; // 첫 open 전이면 signalTimer가 처리
        setTimeout(function () {
          if (state.net !== net || peer !== p || p.destroyed || net.joined) return;
          if (!p.disconnected) return;
          try { p.reconnect(); } catch (e) {}
        }, 1200);
      });
    };

    if (hasPeer) startP2P();
    else fallBackToRelay("no-lib");
  }

  function onGuestData(net, msg) {
    if (state.net !== net || !msg || typeof msg !== "object") return;

    if (msg.t === "welcome") {
      clearTimeout(net.attemptTimer);
      net.attemptTimer = null;
      net.joined = true;
      net.joining = false;
      net.you = String(msg.pid || "");
      net.status = "connected";
      net.lastPongAt = Date.now();
      if (!msg.room) return;
      savePid(net.code, net.you);
      applySnapshot(msg.room);
      state.view = "room";
      state.selected = -1;
      rememberRoom({ code: net.code, mode: state.room.mode, size: state.room.size });
      render();
      startHeartbeat(net);
      showToast("방 " + net.code + "에 들어왔어요!");
      return;
    }

    if (msg.t === "reject_join") {
      clearTimeout(net.attemptTimer);
      net.attemptTimer = null;
      guestJoinFailed(net, msg.message || "지금은 들어갈 수 없어요.");
      return;
    }

    if (msg.t === "state" && msg.room) {
      net.lastPongAt = Date.now();
      applySnapshot(msg.room);
      if (state.view !== "room") state.view = "room";
      if (state.room.phase === "lobby") state.selected = -1;
      render();
      return;
    }

    if (msg.t === "move") {
      applyMove(msg);
      return;
    }

    if (msg.t === "reject") {
      clearPending();
      const i = Number(msg.i);
      const message = msg.message || rejectInfo({ reason: msg.reason, wait: msg.wait });
      showToast(typeof message === "string" ? message : message.message);
      if (i >= 0) feedbackOnCell(i);
      return;
    }

    if (msg.t === "notice") {
      showToast(msg.message || "");
      return;
    }

    if (msg.t === "tick") {
      net.lastPongAt = Date.now();
      if (state.room) {
        state.room.left = msg.left;
        state.room.unlimited = !!msg.unlimited;
        refreshTimer();
      }
      return;
    }

    if (msg.t === "closed") {
      onHostLost(net, msg.message || "호스트가 방을 닫았어요.", { noAuto: true });
      return;
    }

    if (msg.t === "pong") {
      net.lastPongAt = Date.now();
      return;
    }
  }

  function sendGuest(msg) {
    const net = state.net;
    if (!net || net.role !== "guest" || !net.conn || !net.conn.open) return false;
    try {
      net.conn.send(msg);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------- view model
  function clonePlayer(p) {
    return {
      id: String(p.id || ""),
      name: String(p.name || "가족"),
      emoji: String(p.emoji || "🙂"),
      ci: Number(p.ci) || 0,
      score: Number(p.score) || 0,
      wrong: Number(p.wrong) || 0,
      connected: p.connected !== false,
    };
  }

  function applySnapshot(view) {
    const n = Number(view.n) || 0;
    const count = n * n;
    state.room = {
      code: String(view.code || ""),
      mode: view.mode === "versus" ? "versus" : "coop",
      size: Number(view.size) || n,
      n: n,
      bh: Number(view.bh) || 1,
      bw: Number(view.bw) || 1,
      diff: view.diff || "normal",
      duration: Number(view.duration) || 0,
      phase: view.phase || "lobby",
      cells: count ? decodeValues(String(view.cells || ""), count) : [],
      givens: count ? decodeBits(String(view.givens || ""), count) : new Uint8Array(0),
      owners: count ? decodeOwners(String(view.owners || ""), count) : new Int8Array(0),
      players: Array.isArray(view.players) ? view.players.map(clonePlayer) : [],
      you: String(view.you || ""),
      left: Number(view.left) || 0,
      unlimited: !!view.unlimited,
      winners: Array.isArray(view.winners) ? view.winners.slice() : [],
      reason: view.reason || "",
      hintsLeft: Number(view.hintsLeft) || 0,
      rev: Number(view.rev) || 0,
    };
  }

  function applyHostSnapshot() {
    if (!host) return;
    const h = host;
    const p = h.puzzle;
    state.room = {
      code: h.code,
      mode: h.mode,
      size: h.size,
      n: h.n,
      bh: h.bh,
      bw: h.bw,
      diff: h.diff,
      duration: h.duration,
      phase: h.phase,
      cells: p ? p.cells : [],
      givens: p ? p.given : new Uint8Array(0),
      owners: p ? p.owners : new Int8Array(0),
      players: h.players,
      you: "host",
      left: h.phase === "playing" ? Math.max(0, h.endsAt - Date.now()) : h.leftMs,
      unlimited: h.duration === 0,
      winners: h.winners.slice(),
      reason: h.reason,
      hintsLeft: h.hintsLeft,
      rev: h.rev,
    };
  }

  function playerById(id) {
    const room = state.room;
    if (!room) return null;
    for (let i = 0; i < room.players.length; i++) {
      if (room.players[i].id === id) return room.players[i];
    }
    return null;
  }

  function playerIndexById(id) {
    const room = state.room;
    if (!room) return -1;
    for (let i = 0; i < room.players.length; i++) {
      if (room.players[i].id === id) return i;
    }
    return -1;
  }

  function myIndex() {
    return state.room ? playerIndexById(state.room.you) : -1;
  }

  // ---------------------------------------------------------------- board pain
  function computeCellSize(n) {
    const scroll = $("boardScroll");
    const availW = (scroll ? scroll.clientWidth : window.innerWidth - 40) - 10;
    const availH = Math.min(window.innerHeight * 0.52, 620) - 12;
    let cap;
    if (n <= 4) cap = 92;
    else if (n <= 9) cap = 62;
    else if (n <= 10) cap = 50;
    else if (n <= 16) cap = 42;
    else cap = 30;
    const fit = Math.min(availW / n, availH / n);
    let base = Math.min(fit, cap);
    // 아주 큰 판은 너무 작아지지 않도록 최소 크기를 두고 스크롤을 허용한다.
    base = Math.max(n > 16 ? 13 : 18, base);
    return Math.max(9, Math.floor(base * state.zoom));
  }

  function mountBoard() {
    const room = state.room;
    if (!room || !room.n) return;
    if (room.n <= 16) state.zoom = 1;
    const board = $("board");
    const scroll = $("boardScroll");
    if (!board) return;
    board.textContent = "";
    const n = room.n;
    const cells = new Array(n * n);
    const frag = document.createDocumentFragment();
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const d = document.createElement("div");
        d.className = "cell";
        d.dataset.i = String(i);
        if ((c + 1) % room.bw === 0 && c !== n - 1) d.classList.add("se-r");
        if ((r + 1) % room.bh === 0 && r !== n - 1) d.classList.add("se-b");
        d.appendChild(document.createElement("span")).className = "v";
        cells[i] = d;
        frag.appendChild(d);
      }
    }
    board.appendChild(frag);
    boardCells = cells;
    board.style.setProperty("--n", String(n));
    board.style.setProperty("--cell", computeCellSize(n) + "px");
    for (let i = 0; i < n * n; i++) paintCell(i, false);
    applyHighlights();
    updateZoomLabel();
    if (scroll) scroll.scrollTop = 0;
  }

  function paintCell(i, animate) {
    const room = state.room;
    const cellEl = boardCells ? boardCells[i] : null;
    if (!room || !cellEl) return;
    const v = room.cells[i] || 0;
    const given = !!room.givens[i];
    const owner = room.owners[i];
    const span = cellEl.firstChild;
    span.textContent = v ? String(v) : "";
    cellEl.classList.toggle("given", given);
    cellEl.classList.toggle("entered", !!v && !given);
    cellEl.classList.toggle("is-mine", !given && owner >= 0 && room.players[owner] && room.players[owner].id === room.you);
    if (!v || given) {
      cellEl.style.backgroundColor = "";
      span.style.color = "";
    } else if (owner === -2) {
      cellEl.style.backgroundColor = "var(--amber-soft)";
      span.style.color = "var(--amber-deep)";
    } else if (owner >= 0 && room.players[owner]) {
      const ci = room.players[owner].ci;
      cellEl.style.backgroundColor = "rgba(var(--p" + ci + "-rgb), 0.16)";
      span.style.color = "var(--p" + ci + ")";
    } else {
      cellEl.style.backgroundColor = "";
      span.style.color = "";
    }
    if (animate) {
      cellEl.classList.remove("pop");
      // 강제 리플로우 없이 애니메이션을 다시 시작한다.
      void cellEl.offsetWidth;
      cellEl.classList.add("pop");
      setTimeout(function () {
        cellEl.classList.remove("pop");
      }, 400);
    }
  }

  function applyHighlights() {
    const room = state.room;
    if (!room || !boardCells) return;
    const n = room.n;
    const sel = state.selected;
    const hasSel = sel >= 0 && sel < n * n;
    const sr = hasSel ? Math.floor(sel / n) : -1;
    const sc = hasSel ? sel % n : -1;
    const selVal = hasSel ? room.cells[sel] || 0 : 0;
    const br = hasSel ? Math.floor(sr / room.bh) : -1;
    const bc = hasSel ? Math.floor(sc / room.bw) : -1;
    for (let i = 0; i < n * n; i++) {
      const cellEl = boardCells[i];
      if (!cellEl) continue;
      if (!hasSel) {
        cellEl.classList.remove("cur");
        if (cellEl.style.boxShadow) cellEl.style.boxShadow = "";
        continue;
      }
      const r = (i / n) | 0;
      const c = i % n;
      const sameRow = r === sr;
      const sameCol = c === sc;
      const sameBox = Math.floor(r / room.bh) === br && Math.floor(c / room.bw) === bc;
      const sameNum = selVal > 0 && room.cells[i] === selVal;
      let shadow = "";
      if (i === sel) {
        shadow = "inset 0 0 0 2px var(--accent-strong)";
      } else if (sameNum) {
        shadow = "inset 0 0 0 999px var(--hl-num)";
      } else if (sameRow || sameCol) {
        shadow = "inset 0 0 0 999px var(--hl-line)";
      } else if (sameBox) {
        shadow = "inset 0 0 0 999px var(--hl-box)";
      }
      if (shadow) cellEl.style.boxShadow = shadow;
      else if (cellEl.style.boxShadow) cellEl.style.boxShadow = "";
      cellEl.classList.toggle("cur", i === sel);
    }
  }

  function selectCell(i) {
    const room = state.room;
    if (!room || room.phase !== "playing") return;
    state.selected = i;
    applyHighlights();
    const cellEl = boardCells ? boardCells[i] : null;
    if (cellEl && typeof cellEl.scrollIntoView === "function") {
      cellEl.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    syncBufferInput();
  }

  function updateZoomLabel() {
    const lbl = $("zoomLabel");
    if (lbl) lbl.textContent = Math.round(state.zoom * 100) + "%";
  }

  function setZoom(dir) {
    const steps = [0.6, 0.75, 1, 1.25, 1.5, 2, 2.5, 3];
    let idx = 0;
    let best = Infinity;
    for (let i = 0; i < steps.length; i++) {
      const d = Math.abs(steps[i] - state.zoom);
      if (d < best) {
        best = d;
        idx = i;
      }
    }
    idx = clamp(idx + dir, 0, steps.length - 1);
    state.zoom = steps[idx];
    const board = $("board");
    if (board && state.room) board.style.setProperty("--cell", computeCellSize(state.room.n) + "px");
    updateZoomLabel();
    sfxTap();
  }

  function feedbackOnCell(i) {
    const cellEl = boardCells ? boardCells[i] : null;
    sfxOops();
    if (!cellEl) return;
    cellEl.classList.remove("nope");
    void cellEl.offsetWidth;
    cellEl.classList.add("nope");
    setTimeout(function () {
      cellEl.classList.remove("nope");
    }, 420);
  }

  function setPending(i) {
    const cellEl = boardCells ? boardCells[i] : null;
    state.pending = { i: i };
    if (cellEl) cellEl.classList.add("pending");
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () {
      clearPending();
    }, PENDING_TIMEOUT_MS);
  }

  function clearPending() {
    const p = state.pending;
    state.pending = null;
    clearTimeout(pendingTimer);
    if (p && boardCells && boardCells[p.i]) boardCells[p.i].classList.remove("pending");
  }

  // ---------------------------------------------------------------- render
  function closeTransient() {
    clearTimeout(state.bufferTimer);
    state.bufferTimer = null;
    state.buffer = "";
    clearPending();
  }

  function render() {
    const app = $("app");
    if (!app) return;
    closeTransient();
    app.textContent = "";
    boardCells = null;
    if (state.view === "setup") {
      app.appendChild(renderSetup());
    } else if (state.view === "connecting") {
      app.appendChild(renderConnecting());
    } else if (state.view === "room") {
      if (state.net && state.net.status === "host-lost") {
        app.appendChild(renderHostLost());
      } else if (state.room && state.room.phase === "lobby") {
        app.appendChild(renderWaiting(state.room));
      } else if (state.room && state.room.n) {
        app.appendChild(renderGame(state.room));
        mountBoard();
        renderKeypad();
        refreshScores();
        refreshFilled();
        refreshTimer();
        refreshHintBtn();
      } else {
        app.appendChild(renderConnecting());
      }
    } else {
      app.appendChild(renderLobby());
    }
    updateChrome();
    if (state.view === "room" && state.room) maybeAnnounceFinish();
  }

  function chipGroup(items, current, onPick) {
    const row = el("div", { class: "row-wrap" });
    items.forEach(function (it) {
      row.appendChild(
        el("button", {
          type: "button",
          class: "chip" + (it.value === current ? " active" : ""),
          on: {
            click: function () {
              sfxTap();
              onPick(it.value);
            },
          },
          children: [el("span", { text: it.label }), it.sub ? el("span", { class: "chip-sub", text: it.sub }) : null],
        })
      );
    });
    return row;
  }

  function profileSheet() {
    const presetRow = el("div", { class: "preset-row" });
    PRESETS.forEach(function (p) {
      const active = state.profile.name === p.name;
      presetRow.appendChild(
        el("button", {
          type: "button",
          class: "chip" + (active ? " active" : ""),
          text: p.emoji + " " + p.name,
          on: {
            click: function () {
              sfxTap();
              state.profile.name = p.name;
              state.profile.emoji = p.emoji;
              state.profile.ci = p.ci;
              saveProfile();
              render();
            },
          },
        })
      );
    });

    const nameInput = el("input", {
      class: "input",
      type: "text",
      maxlength: "12",
      placeholder: "직접 이름 쓰기 (예: 별이)",
      value: state.profile.name || "",
      attrs: { "aria-label": "내 이름" },
      on: {
        input: function (e) {
          state.profile.name = String(e.target.value || "").slice(0, 12);
          saveProfile();
        },
      },
    });

    const emojiBtn = el("button", {
      type: "button",
      class: "btn btn-ghost btn-sm",
      text: state.profile.emoji || "⭐",
      title: "이모지 바꾸기",
      style: "font-size:20px;min-width:52px;",
      on: {
        click: function () {
          sfxTap();
          const idx = EMOJI_CHOICES.indexOf(state.profile.emoji);
          state.profile.emoji = EMOJI_CHOICES[(idx + 1) % EMOJI_CHOICES.length];
          saveProfile();
          render();
        },
      },
    });

    return el("section", { class: "sheet" }, [
      el("h2", { class: "sheet-title", text: "🙋 나는 누구?" }),
      presetRow,
      el("div", { class: "row" }, [nameInput, emojiBtn]),
      el("p", { class: "tiny", text: "이름과 이모지는 이 기기에만 저장돼요." }),
    ]);
  }

  function inviteBanner(code) {
    return el("section", { class: "sheet invite-banner" }, [
      el("h2", { class: "sheet-title", text: "🎉 스도쿠 초대가 왔어요!" }),
      el("div", { class: "row" }, [
        el("span", { class: "big-code", text: code }),
        el("span", { class: "muted", text: "방 코드" }),
      ]),
      el("p", { class: "muted", text: "아래 버튼을 누르면 바로 들어갈 수 있어요. (최대 4명)" }),
      el("button", {
        type: "button",
        class: "btn btn-amber btn-block",
        text: "방 " + code + "에 들어가기 →",
        on: {
          click: function () {
            sfxTap();
            guestConnect(state.inviteCode);
          },
        },
      }),
    ]);
  }

  function renderLobby() {
    const frag = document.createDocumentFragment();
    const webviewHint = inAppBrowserHint();
    if (webviewHint) frag.appendChild(webviewHint);
    if (state.inviteCode) frag.appendChild(inviteBanner(state.inviteCode));
    frag.appendChild(profileSheet());

    const joinInput = el("input", {
      class: "input",
      type: "text",
      inputmode: "numeric",
      maxlength: "4",
      placeholder: "4자리 코드",
      attrs: { "aria-label": "방 코드 4자리", style: "text-align:center;letter-spacing:6px;font-family:Jua,sans-serif;font-size:20px;" },
      on: {
        keydown: function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            guestConnect(joinInput.value);
          }
        },
      },
    });
    if (state.inviteCode) joinInput.value = state.inviteCode;

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "🎯 새 게임" }),
        el("button", {
          type: "button",
          class: "btn btn-primary btn-block",
          text: "🎲 새 스도쿠 방 만들기",
          on: {
            click: function () {
              sfxTap();
              state.view = "setup";
              render();
            },
          },
        }),
        el("div", { class: "row", style: "margin-top:2px;" }, [
          joinInput,
          el("button", {
            type: "button",
            class: "btn",
            text: "들어가기",
            on: {
              click: function () {
                sfxTap();
                guestConnect(joinInput.value);
              },
            },
          }),
        ]),
        el("p", { class: "tiny", text: "가족이 만든 방의 4자리 코드를 넣으면 함께 할 수 있어요." }),
      ])
    );

    const recent = loadJSON(LS_RECENT, []);
    if (Array.isArray(recent) && recent.length) {
      const sheet = el("section", { class: "sheet" }, [el("h2", { class: "sheet-title", text: "🕘 최근에 놀던 방" })]);
      recent.forEach(function (item) {
        if (!item || !item.code) return;
        sheet.appendChild(
          el(
            "button",
            {
              type: "button",
              class: "recent-item",
              on: {
                click: function () {
                  sfxTap();
                  guestConnect(item.code);
                },
              },
            },
            [
              el("span", { class: "code", text: String(item.code) }),
              el("span", { class: "muted", text: String(item.label || "") }),
              el("span", { class: "spacer" }),
              el("span", { class: "tiny", text: "들어가기 →" }),
            ]
          )
        );
      });
      frag.appendChild(sheet);
    }

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "📖 어떻게 놀아요?" }),
        el("ul", { class: "hero-list" }, [
          el("li", { text: "협동 모드: 가족이 한 판을 같이 채워요. 시간 안에 다 채우면 모두 승리!" }),
          el("li", { text: "경쟁 모드: 빈칸을 먼저 맞히면 그 칸이 내 색으로 칠해지고 1점!" }),
          el("li", { text: "4×4(별이 입문용)부터 50×50(초대형)까지 고를 수 있어요. 기본은 10×10!" }),
          el("li", { text: "방을 만든 사람(호스트)이 화면을 켜 둔 동안 방이 유지돼요." }),
        ]),
      ])
    );
    return frag;
  }

  function renderSetup() {
    const s = state.settings;
    const frag = document.createDocumentFragment();

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("div", { class: "row" }, [
          el("button", {
            type: "button",
            class: "btn btn-ghost btn-sm",
            text: "← 로비",
            on: {
              click: function () {
                sfxTap();
                state.view = "lobby";
                render();
              },
            },
          }),
          el("h2", { class: "sheet-title", text: "🎲 방 설정" }),
        ]),
        el("p", { class: "tiny", text: "여기서 고른 설정으로 방이 열려요. 방을 연 뒤에도 시작 전에는 바꿀 수 있어요." }),
      ])
    );

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "모드" }),
        chipGroup(
          [
            { value: "coop", label: "🤝 협동", sub: "같이 채우기" },
            { value: "versus", label: "🏁 경쟁", sub: "칸 먼저 차지" },
          ],
          s.mode,
          function (v) {
            s.mode = v;
            saveSettings();
            render();
          }
        ),
      ])
    );

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "판 크기" }),
        chipGroup(
          SIZES.map(function (z) {
            return { value: z.n, label: z.label, sub: z.note };
          }),
          s.size,
          function (v) {
            s.size = v;
            saveSettings();
            render();
          }
        ),
        el("p", { class: "tiny", text: "칸 수가 많을수록 화면을 확대·축소해서 볼 수 있어요." }),
      ])
    );

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "난이도" }),
        chipGroup(
          DIFFS.map(function (d) {
            return { value: d.id, label: d.label, sub: Math.round(d.blank * 100) + "% 비우기" };
          }),
          s.diff,
          function (v) {
            s.diff = v;
            saveSettings();
            render();
          }
        ),
      ])
    );

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "제한 시간" }),
        chipGroup(
          DURATIONS.map(function (d) {
            return { value: d.v, label: d.label };
          }),
          s.duration,
          function (v) {
            s.duration = v;
            saveSettings();
            render();
          }
        ),
      ])
    );

    const total = s.size * s.size;
    const blanks = clamp(Math.round(total * getDiff(s.diff).blank), 1, total - 1);
    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("p", { class: "muted", text: "이 설정이면 " + getSize(s.size).label + " 판에서 " + blanks + "칸을 채우면 돼요." }),
        el("button", {
          type: "button",
          class: "btn btn-primary btn-block",
          text: "방 열기 →",
          on: {
            click: function () {
              sfxTap();
              hostCreate(state.settings);
            },
          },
        }),
      ])
    );
    return frag;
  }

  function renderConnecting() {
    const net = state.net;
    return el("section", { class: "sheet center" }, [
      el("div", { class: "spinner" }),
      el("h2", { class: "sheet-title", style: "justify-content:center;", text: state.connectingMsg || "연결 중이에요…" }),
      el("p", { class: "tiny", text: "가족의 방과 연결하는 중이에요. P2P가 안 되면 자동으로 안전 릴레이로 연결돼요." }),
      diagStepsEl(net && net.steps),
      el("button", {
        type: "button",
        class: "btn btn-ghost",
        text: "취소하고 돌아가기",
        on: {
          click: function () {
            if (state.net && state.net.role === "host") closeHostRoom(null);
            else cleanupNet();
            state.room = null;
            state.view = "lobby";
            render();
          },
        },
      }),
    ]);
  }

  function renderHostLost() {
    const net = state.net || {};
    const autoText = net.autoReconnectTimer
      ? "자동으로 다시 연결하는 중… (" + (net.autoReconnectCount || 1) + "/" + GUEST_AUTO_RECONNECT_MAX + ")"
      : net.noAutoReconnect
      ? "호스트가 방을 닫았어요."
      : net.autoReconnectCount >= GUEST_AUTO_RECONNECT_MAX
      ? "자동 재연결을 모두 시도했어요. 아래 [다시 연결하기]를 눌러 주세요."
      : "";
    return el("section", { class: "sheet center" }, [
      el("h2", { class: "sheet-title", style: "justify-content:center;", text: "🔴 호스트 연결이 끊겼어요" }),
      el("p", { class: "muted", text: net.lostMessage || "호스트가 화면을 닫았거나 연결이 불안정해요." }),
      autoText ? el("p", { class: "muted", text: autoText }) : null,
      diagStepsEl(net.steps),
      el("button", {
        type: "button",
        class: "btn btn-primary btn-block",
        text: "다시 연결하기",
        on: {
          click: function () {
            const code = net.code;
            guestConnect(code, { reconnect: true });
          },
        },
      }),
      el("button", {
        type: "button",
        class: "btn btn-ghost btn-block",
        text: "로비로",
        on: {
          click: function () {
            leaveRoom();
          },
        },
      }),
    ]);
  }

  // ---------------------------------------------------------------- waiting room
  function renderWaiting(room) {
    const frag = document.createDocumentFragment();
    const isHost = !!state.net && state.net.role === "host";

    const code = el("div", { class: "code-row" }, [
      el("span", { class: "room-code", text: room.code }),
      el("button", {
        type: "button",
        class: "btn btn-ghost btn-sm",
        text: "🔗 초대 링크 복사",
        on: {
          click: async function () {
            const ok = await copyText(buildInviteUrl(room.code));
            showToast(ok ? "초대 링크를 복사했어요!" : "복사하지 못했어요. 방 코드 " + room.code + "를 알려 주세요.");
          },
        },
      }),
      typeof navigator.share === "function"
        ? el("button", {
            type: "button",
            class: "btn btn-ghost btn-sm",
            text: "📤 공유",
            on: {
              click: async function () {
                try {
                  await navigator.share({ title: "우리 가족 스도쿠", text: "같이 스도쿠 하자!", url: buildInviteUrl(room.code) });
                } catch (e) {}
              },
            },
          })
        : null,
    ]);

    const seats = el("div", { class: "col" });
    room.players.forEach(function (p) {
      const mine = p.id === room.you;
      seats.appendChild(
        el(
          "div",
          { class: "seat" + (mine ? " me" : ""), style: "--p-color: var(--p" + p.ci + ")" },
          [
            el("span", { class: "dot" }),
            el("span", { class: "nm", text: p.emoji + " " + p.name }),
            p.id === "host" ? el("span", { class: "badge", text: "방장" }) : null,
            mine ? el("span", { class: "tiny", text: "나" }) : null,
          ]
        )
      );
    });
    for (let i = room.players.length; i < MAX_PLAYERS; i++) {
      seats.appendChild(
        el("div", { class: "seat away", style: "--p-color: var(--line)" }, [
          el("span", { class: "dot" }),
          el("span", { class: "nm muted", text: "기다리는 중…" }),
        ])
      );
    }

    const configBody = isHost
      ? el("div", { class: "col" }, [
          el("p", { class: "tiny", text: "모드" }),
          chipGroup(
            [
              { value: "coop", label: "🤝 협동", sub: "같이 채우기" },
              { value: "versus", label: "🏁 경쟁", sub: "칸 먼저 차지" },
            ],
            room.mode,
            function (v) {
              hostUpdateConfig({ mode: v });
            }
          ),
          el("p", { class: "tiny", text: "판 크기" }),
          chipGroup(
            SIZES.map(function (z) {
              return { value: z.n, label: z.label };
            }),
            room.size,
            function (v) {
              hostUpdateConfig({ size: v });
            }
          ),
          el("p", { class: "tiny", text: "난이도" }),
          chipGroup(
            DIFFS.map(function (d) {
              return { value: d.id, label: d.label };
            }),
            room.diff,
            function (v) {
              hostUpdateConfig({ diff: v });
            }
          ),
          el("p", { class: "tiny", text: "제한 시간" }),
          chipGroup(
            DURATIONS.map(function (d) {
              return { value: d.v, label: d.label };
            }),
            room.duration,
            function (v) {
              hostUpdateConfig({ duration: v });
            }
          ),
        ])
      : el("div", { class: "col" }, [
          el("p", {
            class: "muted",
            text:
              MODE_LABEL[room.mode] + " 모드 · " + getSize(room.size).label + " · " +
              getDiff(room.diff).label + " · " + (room.duration ? getDuration(room.duration).label : "무제한"),
          }),
          el("p", { class: "tiny", text: "호스트가 시작하길 기다리는 중이에요…" }),
        ]);

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "🏠 방이 열렸어요", children: [el("span", { class: "tag", text: room.players.length + "/" + MAX_PLAYERS + "명" })] }),
        code,
        el("p", { class: "tiny", text: "가족에게 링크나 4자리 코드를 보내면 함께 할 수 있어요." }),
        seats,
      ])
    );

    frag.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "⚙️ 게임 설정" }),
        configBody,
      ])
    );

    if (isHost) {
      frag.appendChild(
        el("section", { class: "sheet" }, [
          el("button", {
            type: "button",
            class: "btn btn-primary btn-block",
            text: "▶ 시작하기",
            on: {
              click: function () {
                sfxTap();
                hostStart();
              },
            },
          }),
          el("p", { class: "tiny", text: "가족이 다 들어오지 않아도 혼자 시작할 수 있어요." }),
          el("button", {
            type: "button",
            class: "btn btn-ghost btn-block",
            text: "나가기",
            on: {
              click: function () {
                leaveRoom();
              },
            },
          }),
        ])
      );
    } else {
      frag.appendChild(
        el("section", { class: "sheet" }, [
          el("div", { class: "center" }, [el("div", { class: "spinner" })]),
          el("p", { class: "tiny", text: "호스트가 시작하길 기다리는 중이에요…" }),
          el("button", {
            type: "button",
            class: "btn btn-ghost btn-block",
            text: "나가기",
            on: {
              click: function () {
                leaveRoom();
              },
            },
          }),
        ])
      );
    }
    return frag;
  }

  // ---------------------------------------------------------------- game screen
  function timerPill(room) {
    const unlim = !room.duration;
    return el("div", { class: "timer" + (room.phase === "finished" ? " frozen" : ""), id: "timerPill" }, [
      el("span", { class: "lbl", text: unlim ? "제한 없음" : "남은 시간" }),
      el("span", { id: "timerValue", text: unlim ? "∞" : fmtTime(room.left) }),
    ]);
  }

  function zoomGroup(n) {
    if (n < 16) return el("span", { class: "tiny", text: "칸을 누르고 숫자를 넣어요" });
    return el("div", { class: "zoom-group" }, [
      el("button", {
        type: "button",
        class: "zoom-btn",
        text: "−",
        attrs: { "aria-label": "축소" },
        on: {
          click: function () {
            setZoom(-1);
          },
        },
      }),
      el("span", { class: "zoom-label", id: "zoomLabel", text: Math.round(state.zoom * 100) + "%" }),
      el("button", {
        type: "button",
        class: "zoom-btn",
        text: "+",
        attrs: { "aria-label": "확대" },
        on: {
          click: function () {
            setZoom(1);
          },
        },
      }),
    ]);
  }

  function hintButton(room) {
    if (room.mode === "versus") return el("span", { class: "tiny", text: "경쟁 모드에는 힌트가 없어요" });
    return el("button", {
      type: "button",
      class: "btn btn-ghost btn-sm",
      id: "hintBtn",
      text: "💡 힌트 " + room.hintsLeft,
      on: {
        click: function () {
          sfxTap();
          requestHint();
        },
      },
    });
  }

  function renderGame(room) {
    const n = room.n;
    const head = el("div", { class: "game-head" }, [
      timerPill(room),
      el("span", { class: "meta-pill", text: getSize(room.size).label + " · " + MODE_LABEL[room.mode] }),
      el("span", { class: "meta-pill", id: "filledPill", text: "0/" + n * n }),
    ]);

    const strip = el("div", { class: "score-strip", id: "scoreStrip" });

    const boardScroll = el(
      "div",
      { class: "board-scroll", id: "boardScroll" },
      [el("div", { class: "board", id: "board", attrs: { role: "grid", "aria-label": "스도쿠 판" } })]
    );

    const tools = el("div", { class: "board-tools" }, [zoomGroup(n)]);

    const children = [head, strip, el("div", { class: "board-shell" }, [boardScroll, tools])];

    if (room.phase === "playing") {
      tools.appendChild(hintButton(room));
      children.push(el("div", { id: "keypadArea" }));
    } else {
      children.push(renderResult(room));
    }

    return el("section", { class: "sheet" }, children);
  }

  function renderResult(room) {
    const coop = room.mode === "coop";
    const solved = room.reason === "solved";
    const winners = room.players.filter(function (p) {
      return room.winners.indexOf(p.id) >= 0;
    });
    const win = coop ? solved : room.winners.indexOf(room.you) >= 0;

    let title;
    let sub;
    if (coop) {
      if (solved) {
        title = "🎉 다 같이 완성!";
        sub = "제한 시간 안에 모든 칸을 채웠어요. 모두 승리!";
      } else {
        title = "⏰ 시간 초과!";
        sub = "다시 도전해 봐요. 이번엔 될 거예요!";
      }
    } else if (solved) {
      title = winners.length ? "🏁 경쟁 끝! 우승: " + winners.map(function (p) { return p.name; }).join(", ") : "🤝 무승부";
      sub = "칸을 모두 채웠어요.";
    } else {
      title = winners.length ? "⏰ 시간 종료! 우승: " + winners.map(function (p) { return p.name; }).join(", ") : "⏰ 시간 종료! 무승부";
      sub = "다음엔 더 많이 차지해 봐요!";
    }

    const winnerRow = el("div", { class: "winner-row" });
    (winners.length ? winners : room.players).forEach(function (p) {
      winnerRow.appendChild(
        el(
          "span",
          { class: "winner-chip", style: "--p-rgb: var(--p" + p.ci + "-rgb); color: var(--p" + p.ci + ")" },
          [el("span", { text: p.emoji }), el("span", { text: p.name + " · " + p.score + "칸" })]
        )
      );
    });

    const isHost = !!state.net && state.net.role === "host";
    const btns = el("div", { class: "col" });
    if (isHost) {
      btns.appendChild(
        el("button", {
          type: "button",
          class: "btn btn-amber btn-block",
          text: "🔁 같은 설정으로 다시",
          on: {
            click: function () {
              sfxTap();
              hostStart();
            },
          },
        })
      );
      btns.appendChild(
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-block",
          text: "⚙️ 설정 바꾸기",
          on: {
            click: function () {
              sfxTap();
              hostUpdateConfig({});
            },
          },
        })
      );
    } else {
      btns.appendChild(el("p", { class: "tiny", text: "호스트가 다시 시작하면 이어서 할 수 있어요." }));
    }
    btns.appendChild(
      el("button", {
        type: "button",
        class: "btn btn-ghost btn-block",
        text: "나가기",
        on: {
          click: function () {
            leaveRoom();
          },
        },
      })
    );

    return el("div", { class: "result-card" + (win ? "" : " lose") }, [
      el("h2", { class: "result-title", text: title }),
      el("p", { class: "result-sub", text: sub }),
      winnerRow,
      btns,
    ]);
  }

  // ---------------------------------------------------------------- keypad & input
  function renderKeypad() {
    const area = $("keypadArea");
    const room = state.room;
    if (!area || !room || room.phase !== "playing") return;
    area.textContent = "";
    const n = room.n;

    if (n <= 16) {
      const cols = n <= 4 ? 2 : n <= 9 ? 3 : n === 10 ? 5 : 4;
      const grid = el("div", { class: "keypad", style: "--kc:" + cols });
      for (let v = 1; v <= n; v++) {
        grid.appendChild(
          el("button", {
            type: "button",
            class: "key-btn",
            text: String(v),
            dataset: { v: String(v) },
            on: {
              click: (function (val) {
                return function () {
                  sfxTap();
                  submitValue(val);
                };
              })(v),
            },
          })
        );
      }
      area.appendChild(grid);
      return;
    }

    const input = el("input", {
      class: "input",
      type: "text",
      inputmode: "numeric",
      maxlength: "3",
      id: "numInput",
      placeholder: "숫자 " + n + "까지",
      attrs: { "aria-label": "넣을 숫자", autocomplete: "off" },
      on: {
        input: function (ev) {
          const cleaned = String(ev.target.value || "").replace(/[^0-9]/g, "").slice(0, 3);
          if (cleaned !== ev.target.value) ev.target.value = cleaned;
        },
        keydown: function (ev) {
          if (ev.key === "Enter") {
            ev.preventDefault();
            submitBuffer();
          }
        },
      },
    });

    area.appendChild(
      el("div", { class: "input-row" }, [
        input,
        el("button", {
          type: "button",
          class: "btn btn-amber",
          text: "넣기",
          on: {
            click: function () {
              sfxTap();
              submitBuffer();
            },
          },
        }),
      ])
    );

    const grid = el("div", { class: "compact-keypad" });
    for (let v = 1; v <= n; v++) {
      grid.appendChild(
        el("button", {
          type: "button",
          class: "key-sm",
          text: String(v),
          on: {
            click: (function (val) {
              return function () {
                sfxTap();
                submitValue(val);
              };
            })(v),
          },
        })
      );
    }
    area.appendChild(grid);
  }

  function clearInputBuffer() {
    const inp = $("numInput");
    if (inp) inp.value = "";
  }

  function syncBufferInput() {
    const inp = $("numInput");
    if (!inp) return;
    if (document.activeElement !== inp) inp.value = "";
  }

  function submitBuffer() {
    const inp = $("numInput");
    const room = state.room;
    if (!room) return;
    const raw = inp ? String(inp.value || "").replace(/[^0-9]/g, "") : "";
    const v = Number(raw);
    if (!raw || !(v >= 1 && v <= room.n)) {
      showToast("1부터 " + room.n + "까지 넣을 수 있어요.");
      return;
    }
    if (inp) inp.value = "";
    submitValue(v);
  }

  function nextEmptyFrom(i) {
    const room = state.room;
    if (!room) return -1;
    const total = room.n * room.n;
    for (let k = 1; k <= total; k++) {
      const j = (i + k) % total;
      if (!room.cells[j]) return j;
    }
    return -1;
  }

  function afterMyEntry(i) {
    clearInputBuffer();
    const room = state.room;
    if (!room || !room.cells[i]) return;
    const next = nextEmptyFrom(i);
    if (next >= 0) selectCell(next);
    else {
      state.selected = i;
      applyHighlights();
    }
  }

  function submitValue(v) {
    const room = state.room;
    const net = state.net;
    if (!room || room.phase !== "playing") return;
    const i = state.selected;
    if (i < 0) {
      showToast("먼저 채울 칸을 골라 주세요.");
      return;
    }
    if (room.givens[i]) {
      sfxOops();
      showToast("처음부터 채워진 칸이에요.");
      return;
    }
    if (room.cells[i]) {
      sfxOops();
      showToast("이미 채워진 칸이에요!");
      return;
    }
    if (!(v >= 1 && v <= room.n)) return;

    if (net && net.role === "host") {
      const res = hostAcceptAndBroadcast("host", i, v);
      if (!res.ok) {
        showToast(rejectInfo(res).message);
        feedbackOnCell(i);
      } else {
        sfxPop();
        afterMyEntry(i);
      }
      return;
    }
    if (net && net.role === "guest") {
      if (!sendGuest({ t: "enter", i: i, v: v })) {
        showToast("연결이 끊겨서 넣지 못했어요.");
        return;
      }
      setPending(i);
      return;
    }
    showToast("방이 연결되어 있지 않아요.");
  }

  function requestHint() {
    const room = state.room;
    const net = state.net;
    if (!room || room.phase !== "playing") return;
    if (net && net.role === "host") {
      hostHint("host");
      return;
    }
    if (net && net.role === "guest") {
      if (!sendGuest({ t: "hint" })) showToast("연결이 끊겨서 힌트를 쓸 수 없어요.");
    }
  }

  // ---------------------------------------------------------------- live updates
  function applyMove(msg) {
    const room = state.room;
    if (!room) return;
    const entries = Array.isArray(msg.entries) ? msg.entries : [];
    let mine = false;
    let lastIdx = -1;
    entries.forEach(function (e) {
      const i = Number(e[0]);
      const v = Number(e[1]);
      const seat = Number(e[2]);
      if (!(i >= 0 && i < room.cells.length)) return;
      room.cells[i] = v;
      room.owners[i] = seat;
      paintCell(i, true);
      lastIdx = i;
      if (msg.by && msg.by === room.you) mine = true;
    });
    if (Array.isArray(msg.scores)) {
      msg.scores.forEach(function (pair) {
        const p = playerById(pair[0]);
        if (p) p.score = Number(pair[1]) || 0;
      });
    }
    if (typeof msg.hintsLeft === "number") room.hintsLeft = msg.hintsLeft;
    clearPending();
    refreshScores();
    refreshFilled();
    refreshHintBtn();
    if (mine) {
      sfxPop();
      if (lastIdx >= 0) afterMyEntry(lastIdx);
    } else if (msg.by === "hint") {
      showToast("힌트로 한 칸을 채웠어요!");
    } else {
      sfxClaim();
    }
  }

  function refreshTimer() {
    const room = state.room;
    const val = $("timerValue");
    const pill = $("timerPill");
    if (!room || !val || !pill) return;
    if (!room.duration) {
      val.textContent = "∞";
      pill.classList.remove("warn");
      return;
    }
    const left = Math.max(0, room.left || 0);
    val.textContent = fmtTime(left);
    pill.classList.toggle("warn", room.phase === "playing" && left <= 30000);
  }

  function refreshFilled() {
    const room = state.room;
    const pill = $("filledPill");
    if (!room || !pill) return;
    let filled = 0;
    const cells = room.cells;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i]) filled += 1;
    }
    pill.textContent = filled + "/" + room.n * room.n;
  }

  function refreshScores() {
    const strip = $("scoreStrip");
    const room = state.room;
    if (!strip || !room) return;
    strip.textContent = "";
    let top = -1;
    room.players.forEach(function (p) {
      if (p.score > top) top = p.score;
    });
    room.players.forEach(function (p) {
      const mine = p.id === room.you;
      const chip = el(
        "span",
        {
          class: "score-chip" + (mine ? " me" : "") + (p.connected ? "" : " away"),
          style: "--p-rgb: var(--p" + p.ci + "-rgb)",
        },
        [
          el("span", { class: "em", text: p.emoji }),
          el("span", { class: "nm", text: p.name + (mine ? " (나)" : "") }),
          room.mode === "versus" && top > 0 && p.score === top ? el("span", { class: "crown", text: "👑" }) : null,
          el("span", { class: "sc", text: p.score + "칸" }),
        ]
      );
      strip.appendChild(chip);
    });
  }

  function refreshHintBtn() {
    const btn = $("hintBtn");
    const room = state.room;
    if (!btn || !room) return;
    btn.textContent = "💡 힌트 " + room.hintsLeft;
    btn.disabled = room.phase !== "playing" || room.hintsLeft <= 0;
  }

  function maybeAnnounceFinish() {
    const room = state.room;
    if (!room) return;
    if (room.phase !== "finished") {
      state.finishedShown = 0;
      return;
    }
    if (state.finishedShown === room.rev) return;
    state.finishedShown = room.rev;
    const coop = room.mode === "coop";
    const win = coop ? room.reason === "solved" : room.winners.indexOf(room.you) >= 0;
    if (win) sfxFanfare();
    else sfxLose();
  }

  // ---------------------------------------------------------------- leave / boot
  function leaveRoom() {
    const net = state.net;
    if (net && net.role === "host") {
      closeHostRoom("호스트가 방을 닫았어요.");
      cleanupNet();
    } else if (net) {
      sendGuest({ t: "leave" });
      cleanupNet();
    }
    stopTick();
    state.room = null;
    state.view = "lobby";
    state.selected = -1;
    state.zoom = 1;
    state.pending = null;
    state.buffer = "";
    state.finishedShown = 0;
    render();
  }

  function goHome() {
    if (state.view !== "room") return;
    const net = state.net;
    const msg =
      net && net.role === "host"
        ? "방을 닫고 로비로 갈까요? 가족들의 연결도 끊겨요."
        : "방에서 나갈까요?";
    if (typeof window.confirm === "function" && !window.confirm(msg)) return;
    leaveRoom();
  }

  function onBoardClick(ev) {
    const room = state.room;
    if (!room || room.phase !== "playing") return;
    let node = ev.target;
    while (node && node !== document && !(node.classList && node.classList.contains("cell"))) {
      node = node.parentNode;
    }
    if (!node || !node.classList || !node.classList.contains("cell")) return;
    const i = Number(node.dataset.i);
    if (!Number.isFinite(i)) return;
    selectCell(i);
    sfxTap();
  }

  function handleDigit(d) {
    const room = state.room;
    if (!room || room.phase !== "playing") return;
    if (d === "0" && !state.buffer) return;
    state.buffer = (state.buffer + d).slice(0, 3);
    const val = Number(state.buffer);
    clearTimeout(state.bufferTimer);
    if (val * 10 > room.n) {
      state.buffer = "";
      submitValue(val);
      return;
    }
    state.bufferTimer = setTimeout(function () {
      const v = Number(state.buffer);
      state.buffer = "";
      if (v >= 1 && v <= room.n) submitValue(v);
    }, 800);
  }

  function moveSelection(dx, dy) {
    const room = state.room;
    if (!room) return;
    const n = room.n;
    let i = state.selected;
    if (i < 0) i = 0;
    else {
      const r = clamp(Math.floor(i / n) + dy, 0, n - 1);
      const c = clamp((i % n) + dx, 0, n - 1);
      i = r * n + c;
    }
    selectCell(i);
  }

  function onKeyDown(ev) {
    if (state.view !== "room" || !state.room || state.room.phase !== "playing") return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key >= "0" && ev.key <= "9") {
      ev.preventDefault();
      handleDigit(ev.key);
      return;
    }
    if (ev.key === "ArrowLeft") { ev.preventDefault(); moveSelection(-1, 0); }
    else if (ev.key === "ArrowRight") { ev.preventDefault(); moveSelection(1, 0); }
    else if (ev.key === "ArrowUp") { ev.preventDefault(); moveSelection(0, -1); }
    else if (ev.key === "ArrowDown") { ev.preventDefault(); moveSelection(0, 1); }
    else if (ev.key === "Escape") {
      state.selected = -1;
      applyHighlights();
    }
  }

  function loadPrefs() {
    const prof = loadJSON(LS_PROFILE, null);
    if (prof && typeof prof === "object") {
      state.profile.name = sanitizeName(prof.name, "지미");
      state.profile.emoji = sanitizeEmoji(prof.emoji, "👨");
      state.profile.ci = clamp(Number(prof.ci) || 0, 0, MAX_PLAYERS - 1);
    }
    const snd = loadJSON(LS_SOUND, true);
    state.sound = snd !== false;
    const saved = loadJSON(LS_SETTINGS, null);
    if (saved && typeof saved === "object") {
      state.settings = {
        mode: saved.mode === "versus" ? "versus" : "coop",
        size: getSize(Number(saved.size) || 10).n,
        diff: getDiff(saved.diff).id,
        duration: getDuration(Number(saved.duration)).v,
      };
    }
  }

  function boot() {
    loadPrefs();
    try {
      const params = new URLSearchParams(location.search);
      const roomParam = params.get("room") || params.get("code") || "";
      if (/^\d{4}$/.test(roomParam)) state.inviteCode = roomParam;
    } catch (e) {}

    const btnSound = $("btnSound");
    if (btnSound) {
      btnSound.addEventListener("click", function () {
        state.sound = !state.sound;
        saveJSON(LS_SOUND, state.sound);
        updateChrome();
        if (state.sound) sfxTap();
      });
    }
    const btnHome = $("btnHome");
    if (btnHome) {
      btnHome.addEventListener("click", function () {
        goHome();
      });
    }
    document.addEventListener("click", function (ev) {
      const room = state.room;
      if (!room || room.phase !== "playing") return;
      if (!boardCells) return;
      let node = ev.target;
      while (node && node !== document && !(node.classList && node.classList.contains("cell"))) {
        node = node.parentNode;
      }
      if (node && node.classList && node.classList.contains("cell")) {
        onBoardClick(ev);
      }
    });
    document.addEventListener("keydown", onKeyDown);

    let resizeTimer = null;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        const board = $("board");
        if (board && state.room && state.room.n) {
          board.style.setProperty("--cell", computeCellSize(state.room.n) + "px");
          applyHighlights();
        }
      }, 150);
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") {
        resumeHostSignaling();
        onGuestBackOnline();
      }
      if (document.visibilityState === "visible" && audioCtx && audioCtx.state === "suspended") {
        try {
          audioCtx.resume();
        } catch (e) {}
      }
    });
    window.addEventListener("pageshow", function () {
      resumeHostSignaling();
    });
    window.addEventListener("online", function () {
      resumeHostSignaling();
      onGuestBackOnline();
    });
    window.addEventListener("offline", function () {
      const net = state.net;
      if (net && net.role === "guest" && net.status === "connected") noteGuestNetIssue();
    });

    render();
    registerServiceWorker();
  }

  function onGuestBackOnline() {
    const net = state.net;
    if (!net || net.role !== "guest") return;
    if (net.status === "host-lost" && !net.noAutoReconnect && net.code) {
      // 앱으로 돌아오거나 인터넷이 복구되면 곧바로 다시 붙어 본다.
      if (net.autoReconnectTimer) {
        clearTimeout(net.autoReconnectTimer);
        net.autoReconnectTimer = null;
      }
      guestConnect(net.code, { reconnect: true });
      return;
    }
    net.lastPongAt = Date.now();
    if (net.conn && net.conn.open) {
      try {
        net.conn.send({ t: "ping", ts: Date.now() });
      } catch (e) {}
    }
  }

  let swReg = null;
  let swHadController = false;
  let swReloading = false;
  let swLastCheck = 0;

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
    swHadController = !!navigator.serviceWorker.controller;
    // 새 Service Worker가 바로 활성화되면(controllerchange) 알린다. 로비면 자동 새로고침, 게임 중이면 안내만.
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (!swHadController) {
        swHadController = true;
        return;
      }
      if (swReloading) return;
      swReloading = true;
      if (state.view === "lobby") {
        location.reload();
        return;
      }
      showToast("새 버전이 준비됐어요. 게임을 마치고 한 번 새로고침해 주세요.");
      setTimeout(function () {
        swReloading = false;
      }, 3000);
    });

    const doRegister = function () {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then(function (reg) {
          swReg = reg;
          if (reg.waiting) {
            try {
              reg.waiting.postMessage({ type: "SKIP_WAITING" });
            } catch (e) {}
          }
          reg.addEventListener("updatefound", function () {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener("statechange", function () {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                try {
                  nw.postMessage({ type: "SKIP_WAITING" });
                } catch (e) {}
              }
            });
          });
          // 앱으로 돌아올 때(10분에 한 번) 업데이트를 확인한다.
          document.addEventListener("visibilitychange", function () {
            if (document.visibilityState !== "visible" || !swReg) return;
            const now = Date.now();
            if (now - swLastCheck < 10 * 60 * 1000) return;
            swLastCheck = now;
            swReg.update().catch(function () {});
          });
        })
        .catch(function (err) {
          console.warn("[sudoku] service worker registration failed", err);
        });
    };
    window.addEventListener("load", doRegister);
  }

  // 테스트·검증용 최소 노출 (게임 상태를 건드리지 않는 순수 함수만)
  window.__sudokuDebug = {
    sizes: SIZES,
    makePuzzle: makePuzzle,
    makeSolution: makeSolution,
    validateSolution: validateSolution,
    countBlanks: countBlanks,
    state: state,
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
