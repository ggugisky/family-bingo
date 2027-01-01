/* 우리 가족 게임즈 — 허브 Service Worker (root hub shell only)
   ./bingo/ 와 ./sudoku/ 는 각자의 Service Worker(family-bingo-shell-v6, family-sudoku-shell-v4)가
   자기 스코프를 맡으므로 허브는 루트 셸만 캐시하고 두 앱에는 간섭하지 않습니다.
   HTML/CSS/manifest 는 네트워크 우선(오프라인·지연 시 캐시)으로 두어 새 배포가 바로 보이게 합니다. */
const CACHE_NAME = "family-games-hub-v2";
const LEGACY_ROOT_CACHES = ["family-bingo-shell-v1", "family-bingo-shell-v2", "family-games-hub-v1"];
const SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./icons/icon.svg",
];

const SCOPE_PATH = new URL(self.registration.scope).pathname; // 예: /family-bingo/
const SUB_APP_PREFIXES = ["bingo/", "sudoku/"];

/* 허브 루트에 속한 요청인지 (두 게임 하위 폴더와 외부 CDN은 제외) */
function isHubRequest(url) {
  if (url.origin !== self.location.origin) return false;
  if (!url.pathname.startsWith(SCOPE_PATH)) return false;
  const rest = url.pathname.slice(SCOPE_PATH.length);
  if (SUB_APP_PREFIXES.some((p) => rest.startsWith(p))) return false;
  if (rest === "bingo" || rest === "sudoku") return false;
  return true;
}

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
          .filter((key) => (LEGACY_ROOT_CACHES.includes(key) || key.startsWith("family-games-hub-")) && key !== CACHE_NAME)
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
  /* 두 게임(./bingo/, ./sudoku/)과 외부 CDN 요청은 그대로 네트워크로 통과 */
  if (!isHubRequest(url)) return;

  if (req.mode === "navigate") {
    /* 허브 화면 이동: 네트워크 우선, 오프라인이면 캐시된 허브 index */
    event.respondWith(networkFirst(req, "./index.html"));
    return;
  }

  if (/\.(?:html?|css|js|webmanifest)$/.test(url.pathname) || url.pathname.endsWith("/")) {
    event.respondWith(networkFirst(req));
    return;
  }

  /* 허브 정적 자산(아이콘): 캐시 우선, 없으면 네트워크 */
  event.respondWith(cacheFirst(req));
});
