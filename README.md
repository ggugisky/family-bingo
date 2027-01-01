# 🎮 우리 가족 게임즈 (PWA · PeerJS)

지미 · 한나 · 별이의 발리 놀이방 — 가족이 같이 노는 두 미니게임을 한곳에 모은 **패밀리 미니게임 허브**입니다.

| 게임 | 바로 가기 | 한 줄 소개 |
| --- | --- | --- |
| 🎲 **우리 가족 빙고** | [`./bingo/`](https://ggugisky.github.io/family-bingo/bingo/) | 주제를 골라 판을 꾸미고 같이 도장 쾅! 2~4인 P2P, 3×3~10×10, 주제 8종 |
| 🧩 **우리 가족 스도쿠** | [`./sudoku/`](https://ggugisky.github.io/family-bingo/sudoku/) | 같이 머리 쓰는 협동(5분) · 경쟁 스도쿠, 최대 4인, 10×10~50×50 |

- **라이브 주소**
  - 허브: https://ggugisky.github.io/family-bingo/
  - 빙고: https://ggugisky.github.io/family-bingo/bingo/
  - 스도쿠: https://ggugisky.github.io/family-bingo/sudoku/
- 두 게임 모두 **PeerJS(WebRTC P2P)** 로 먼저 연결을 시도하고, 통신사 NAT·호텔 와이파이처럼 직접 연결이 막히면 **암호화된 안전 릴레이(WSS 443 · AES-GCM)** 로 자동 전환됩니다. 서버를 따로 두지 않고 GitHub Pages 같은 정적 호스팅에 폴더째 올리면 바로 설치형 PWA(**홈 화면에 추가**)로 쓸 수 있습니다.
- **호스트(방을 만든 사람)의 화면이 방 그 자체**예요. 게임 중에는 호스트 화면을 켜 두세요.

## 쓰는 방법

1. 허브(`/family-bingo/`)에서 놀고 싶은 게임 카드를 누릅니다.
2. 각 게임의 로비에서 프로필을 고르고 **방 만들기**(호스트) 또는 **초대 링크·4자리 코드로 들어가기**를 합니다.
3. 게임 화면 위 **`← 게임 목록`** 을 누르면 언제든 허브로 돌아옵니다.
4. 휴대폰 브라우저 메뉴에서 **“홈 화면에 추가”** → 허브가 앱 아이콘으로 설치됩니다.

### 옛 초대 링크도 그대로 동작해요

- 예전 빙고 초대 링크 `…/family-bingo/?room=1234` 로 들어오면 허브가 곧바로 `…/family-bingo/bingo/?room=1234` 로 보내 줍니다.
- 새 빙고 초대 링크는 `…/family-bingo/bingo/?room=1234`, 스도쿠 초대 링크는 `…/family-bingo/sudoku/?room=1234` 모양입니다.

## 폴더 구성

```
family-bingo-pwa/
├── index.html            # 🎮 우리 가족 게임즈 허브 (게임 선택 화면 + 옛 ?room= 리다이렉트)
├── styles.css            # 허브 디자인 (따뜻한 청록 매트 · 크림 카드 · 코랄/블루 포인트)
├── manifest.webmanifest  # 허브 PWA 매니페스트
├── sw.js                 # 허브 Service Worker (루트 셸만 캐시, 두 게임 스코프는 건드리지 않음)
├── icons/                # 허브 아이콘 (icon-192 · icon-512 · apple-touch-icon · icon.svg)
├── .nojekyll             # GitHub Pages에서 Jekyll 처리 생략
├── README.md             # 이 문서
├── bingo/                # 🎲 우리 가족 빙고 (자체 index.html · app.js · relay.js · vendor/peerjs.min.js · sw.js · README.md …)
└── sudoku/               # 🧩 우리 가족 스도쿠 (자체 index.html · app.js · sw.js · README.md …)
```

- 모든 경로가 `./` 상대 경로라서 `https://아이디.github.io/저장소이름/` 같은 하위 경로에서 그대로 동작합니다.
- 각 게임의 Service Worker(`bingo/sw.js` → `family-bingo-shell-v6`, `sudoku/sw.js` → `family-sudoku-shell-v4`)는 자기 폴더 스코프만 맡고, 허브 Service Worker(`family-games-hub-v2`)는 루트 셸만 캐시합니다. 셋 다 HTML/JS/CSS 는 네트워크 우선이라 새 배포가 폰에 바로 반영됩니다.
- 각 게임의 자세한 기능·규칙은 [`bingo/README.md`](./bingo/README.md), [`sudoku/README.md`](./sudoku/README.md)를 보세요.

## GitHub Pages 배포

이 저장소는 **Settings → Pages → Deploy from a branch → `main` / `/ (root)`** 로 배포됩니다. 푸시하면 1~2분 뒤 자동으로 반영됩니다.

> **저장소 이름을 바꾸고 싶다면:** GitHub 저장소 **Settings → Repository name** 에서 `family-bingo` → `family-games` 처럼 바꿔도 코드는 전혀 고칠 필요가 없습니다. 모든 링크가 상대 경로(`./`)이고, 새 주소 `https://ggugisky.github.io/family-games/` 로 그대로 열립니다. (저장소를 바꾸면 GitHub Pages 설정에서 주소가 새로 잡히는 것만 확인하세요.)

## 직접 실행해 보기

```bash
cd family-bingo-pwa
python3 -m http.server 8080
# 허브:    http://localhost:8080/
# 빙고:    http://localhost:8080/bingo/
# 스도쿠:  http://localhost:8080/sudoku/
```

(Service Worker는 `https://` 또는 `localhost`에서만 동작합니다.)
