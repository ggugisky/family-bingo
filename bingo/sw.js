/* 우리 가족 빙고 — Service Worker
 *
 * 전략
 *  - HTML · JS · CSS · manifest: 네트워크 우선(no-cache 재검증) → 오프라인/지연이면 캐시 폴백.
 *    (캐시 우선이면 배포 후에도 폰이 예전 app.js에 계속 묶여 연결 버그가 남기 때문에 바꿨다.)
 *  - 아이콘 같은 정적 그림: 캐시 우선.
 *  - 새 버전은 설치 즉시 skipWaiting + clients.claim 으로 활성화하고, 페이지는 controllerchange 로
 *    새 버전을 감지한다. (게임 중이면 안내만, 로비면 자동 새로고침)
 */
const CACHE_PREFIX = "family-bingo-";
const CACHE_NAME = "family-bingo-shell-v6";
const SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./relay.js",
  "./vendor/peerjs.min.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        // 설치 중 fetch() 는 아직 살아 있는 옛 Service Worker 의 fetch 핸들러에 가로채일 수 있다.
        // (옛 SW 가 cache-first 면 옛 파일이 새 캐시로 복사되고, 방금 지운 옛 캐시가 다시 만들어지기도 함)
        // → 쿼리(_sw=설치시각)를 붙여 옛 캐시와 겹치지 않게 네트워크에서 받고, 새 캐시에는 원래 URL 로 저장한다.
        const stamp = Date.now();
        return Promise.all(
          SHELL_FILES.map((url) => {
            const bust = url + (url.indexOf("?") >= 0 ? "&" : "?") + "_sw=" + stamp;
            return fetch(new Request(bust, { cache: "reload" }))
              .then((res) => {
                if (res && res.ok) return cache.put(url, res);
                throw new Error("precache failed: " + url);
              })
              .catch(() => null);
          })
        );
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const sweep = () =>
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    );
  event.waitUntil(
    sweep()
      .then(() => self.clients.claim())
      // 옛 SW 가 처리하던 요청이 활성화 직후 옛 캐시를 다시 만들 수 있어, 잠시 뒤 한 번 더 정리한다.
      .then(() => new Promise((resolve) => setTimeout(resolve, 3000)))
      .then(() => sweep())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isFreshAsset(pathname) {
  return /\.(?:html?|js|css|webmanifest)$/.test(pathname) || pathname.endsWith("/");
}

// 네트워크 우선 + 캐시 폴백. 캐시가 있고 네트워크가 NETWORK_TIMEOUT_MS 보다 느리면 캐시를 먼저 주고,
// 네트워크 응답은 도착하는 대로 캐시를 갱신한다. (지하철·호텔 와이파이처럼 느릴 때도 바로 뜨게)
const NETWORK_TIMEOUT_MS = 2500;

function networkFirst(req, cacheKey) {
  const key = cacheKey || req;
  return caches.match(key, { ignoreSearch: true }).then((cached) => {
    let network;
    try {
      network = fetch(req, { cache: "no-cache" }).then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(key, copy)).catch(() => {});
        }
        return res;
      });
    } catch (e) {
      network = Promise.reject(e);
    }
    if (!cached) {
      return network.catch(() =>
        caches.match("./index.html", { ignoreSearch: true }).then((c) => c || new Response("오프라인", { status: 503 }))
      );
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(res);
      };
      const timer = setTimeout(() => finish(cached), NETWORK_TIMEOUT_MS);
      network.then((res) => finish(res)).catch(() => finish(cached));
    });
  });
}

function cacheFirst(req) {
  return caches.match(req, { ignoreSearch: true }).then((cached) => {
    if (cached) return cached;
    return fetch(req).then((res) => {
      if (res && res.ok && res.type === "basic") {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
      }
      return res;
    });
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // CDN 등 외부 요청은 그대로 통과

  // 페이지 이동: 네트워크 우선, 오프라인이면 캐시된 index.html
  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, "./index.html"));
    return;
  }

  if (isFreshAsset(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  // 아이콘 등 정적 그림: 캐시 우선, 없으면 네트워크
  event.respondWith(cacheFirst(req));
});
