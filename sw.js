/* 우리 가족 게임즈 — 허브 Service Worker (root hub shell only)
   ./bingo/ 와 ./sudoku/ 는 각자의 Service Worker(family-bingo-shell-v4, family-sudoku-shell-v2)가
   자기 스코프를 맡으므로 허브는 루트 셸만 캐시하고 두 앱에는 간섭하지 않습니다. */
const CACHE_NAME = "family-games-hub-v1";
/* 예전 «빙고 단독» 루트 앱 시절의 캐시 — 돌아온 사용자에게 새 허브가 바로 보이도록 정리 */
const LEGACY_ROOT_CACHES = ["family-bingo-shell-v1", "family-bingo-shell-v2"];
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
      .then((cache) =>
        Promise.all(
          SHELL_FILES.map((url) =>
            fetch(new Request(url, { cache: "reload" }))
              .then((res) => {
                if (res && res.ok) return cache.put(url, res);
                throw new Error("precache failed: " + url);
              })
              .catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                LEGACY_ROOT_CACHES.includes(key) ||
                (key.startsWith("family-games-hub-") && key !== CACHE_NAME)
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function cacheFirst(req) {
  return caches.match(req, { ignoreSearch: false }).then((cached) => {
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
    event.respondWith(
      fetch(req)
        .then((res) => {
          const rest = url.pathname.slice(SCOPE_PATH.length);
          if (res && res.ok && (rest === "" || rest === "index.html")) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("./index.html", copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match("./index.html").then((cached) => cached || caches.match("./"))
        )
    );
    return;
  }

  /* 허브 정적 자산: 캐시 우선, 없으면 네트워크 */
  event.respondWith(cacheFirst(req));
});
