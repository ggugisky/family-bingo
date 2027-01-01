/*
 * 우리 가족 빙고 — PWA (PeerJS · WebRTC P2P)
 * 최대 4명, 최소 2명. 방을 만든 사람(호스트)이 방장이자 상태의 기준이며,
 * 모든 참가자의 화면은 호스트가 보내는 스냅샷으로 갱신된다.
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- constants
  const PEER_PREFIX = "family-bingo-kr-";
  const MAX_PLAYERS = 4;
  const MIN_PLAYERS = 2;

  const LS_PROFILE = "bingo_profile_v1";
  const LS_SOUND = "bingo_sound_v1";
  const LS_VOICE = "bingo_voice_v1";
  const LS_RECENT = "bingo_recent_v1";
  const SS_PID_PREFIX = "bingo_pid_";

  // 빙고판 크기: 3×3 ~ 10×10 (최대 100칸)
  const MIN_BOARD_SIZE = 3;
  const MAX_BOARD_SIZE = 10;
  const BOARD_SIZES = [3, 4, 5, 6, 7, 8, 9, 10];
  const ALL_THEME_TARGET = 120;

  const ANIMAL_WORDS = [
    "강아지 🐶", "고양이 🐱", "카피바라 🦫", "코끼리 🐘", "기린 🦒",
    "사자 🦁", "호랑이 🐯", "판다 🐼", "펭귄 🐧", "토끼 🐰",
    "여우 🦊", "곰돌이 🐻", "개구리 🐸", "돌고래 🐬", "원숭이 🐵",
    "부엉이 🦉", "햄스터 🐹", "거북이 🐢", "코알라 🐨", "플라밍고 🦩",
    "얼룩말 🦓", "악어 🐊", "하마 🦛", "공룡 🦖", "다람쥐 🐿️",
    "병아리 🐥", "고슴도치 🦔", "수달 🦦", "알파카 🦙", "나비 🦋",
  ];

  const ENGLISH_WORDS = [
    "Apple 사과", "Star 별", "Sun 해", "Moon 달", "Cloud 구름",
    "Beach 해변", "Wave 파도", "Fish 물고기", "Bird 새", "Cat 고양이",
    "Dog 강아지", "Lion 사자", "Bear 곰", "Cake 케이크", "Smile 미소",
    "Happy 행복", "Rain 비", "Tree 나무", "Flower 꽃", "Book 책",
    "Heart 하트", "Music 음악", "Jump 점프", "Swim 수영", "Blue 파랑",
    "Green 초록", "Mango 망고", "Candy 사탕", "Birdie 아기새", "Dream 꿈",
  ];

  const FRUIT_WORDS = [
    "딸기 🍓", "망고 🥭", "수박 🍉", "바나나 🍌", "포도 🍇",
    "복숭아 🍑", "사과 🍎", "오렌지 🍊", "파인애플 🍍", "체리 🍒",
    "키위 🥝", "블루베리 🫐", "코코넛 🥥", "아이스크림 🍦", "케이크 🍰",
    "도넛 🍩", "쿠키 🍪", "초콜릿 🍫", "푸딩 🍮", "피자 🍕",
    "감자튀김 🍟", "와플 🧇", "크루아상 🥐", "팬케이크 🥞", "솜사탕 🍭",
    "팝콘 🍿", "떡볶이 🌶️", "김밥 🍙", "마카롱 🧁", "젤리 🍬",
  ];

  const BALI_WORDS = [
    "해변 🏖️", "야자수 🌴", "수영장 🏊", "스쿠터 🛵", "서핑 🏄",
    "노을 🌅", "조개껍데기 🐚", "꽃잎 🌺", "도마뱀 🦎", "젤라또 🍨",
    "코코넛주스 🥥", "탄두리 🍗", "망고라씨 🥤", "우산 ☂️", "선글라스 🕶️",
    "카피바라 🦫", "원숭이숲 🐒", "거대동상 🗿", "파도 🌊", "모래성 🏰",
    "별빛 ⭐", "캠프 🎒", "친구 🤝", "사진 📸", "수영복 🩱",
    "무지개 🌈", "구름 ☁️", "나시고렝 🍳", "셔틀버스 🚌", "보석 💎",
  ];

  // 네 주제를 합친 「전체 섞기」 — 겹치는 낱말(카피바라)은 하나만 두고,
  // 모자라면 새 낱말로 채워 정확히 120개를 맞춘다.
  function buildAllWords() {
    const out = [];
    [ANIMAL_WORDS, ENGLISH_WORDS, FRUIT_WORDS, BALI_WORDS].forEach(function (list) {
      list.forEach(function (w) {
        if (out.indexOf(w) === -1) out.push(w);
      });
    });
    const TOP_UP = ["코뿔소 🦏", "사랑 ❤️", "풍선 🎈", "로봇 🤖", "별님 🌟", "구슬 🪩"];
    for (let i = 0; i < TOP_UP.length && out.length < ALL_THEME_TARGET; i++) {
      if (out.indexOf(TOP_UP[i]) === -1) out.push(TOP_UP[i]);
    }
    return out;
  }
  const ALL_WORDS = buildAllWords();

  const THEMES = [
    { id: "animals", label: "동물 친구들", emoji: "🐶", words: ANIMAL_WORDS },
    { id: "english", label: "쉬운 영어", emoji: "🔤", words: ENGLISH_WORDS },
    { id: "fruits", label: "과일·간식", emoji: "🍓", words: FRUIT_WORDS },
    { id: "bali", label: "발리 여행", emoji: "🌴", words: BALI_WORDS },
    { id: "all", label: "전체 섞기 (" + ALL_WORDS.length + "개)", emoji: "🎁", words: ALL_WORDS },
    {
      id: "numbers",
      label: "숫자 (1~25)",
      emoji: "🔢",
      words: Array.from({ length: 25 }, function (_, i) { return String(i + 1); }),
    },
    {
      id: "numbers50",
      label: "숫자 (1~50)",
      emoji: "🎲",
      words: Array.from({ length: 50 }, function (_, i) { return String(i + 1); }),
    },
    {
      id: "numbers100",
      label: "숫자 (1~100)",
      emoji: "💯",
      words: Array.from({ length: 100 }, function (_, i) { return String(i + 1); }),
    },
  ];

  // ---------------------------------------------------------------- bilingual (한국어 + English)
  // 기본 낱말 전체에 영어 표기를 붙인다. 키는 게임에서 쓰는 원래 낱말 문자열 그대로라서
  // 방 상태·호출·줄 판정은 기존과 똑같이 동작한다.
  const WORD_EN_MAP = {
    // 동물 친구들
    "강아지 🐶": "Dog", "고양이 🐱": "Cat", "카피바라 🦫": "Capybara", "코끼리 🐘": "Elephant",
    "기린 🦒": "Giraffe", "사자 🦁": "Lion", "호랑이 🐯": "Tiger", "판다 🐼": "Panda",
    "펭귄 🐧": "Penguin", "토끼 🐰": "Rabbit", "여우 🦊": "Fox", "곰돌이 🐻": "Bear",
    "개구리 🐸": "Frog", "돌고래 🐬": "Dolphin", "원숭이 🐵": "Monkey", "부엉이 🦉": "Owl",
    "햄스터 🐹": "Hamster", "거북이 🐢": "Turtle", "코알라 🐨": "Koala", "플라밍고 🦩": "Flamingo",
    "얼룩말 🦓": "Zebra", "악어 🐊": "Crocodile", "하마 🦛": "Hippo", "공룡 🦖": "Dinosaur",
    "다람쥐 🐿️": "Squirrel", "병아리 🐥": "Chick", "고슴도치 🦔": "Hedgehog", "수달 🦦": "Otter",
    "알파카 🦙": "Alpaca", "나비 🦋": "Butterfly",
    // 과일·간식
    "딸기 🍓": "Strawberry", "망고 🥭": "Mango", "수박 🍉": "Watermelon", "바나나 🍌": "Banana",
    "포도 🍇": "Grape", "복숭아 🍑": "Peach", "사과 🍎": "Apple", "오렌지 🍊": "Orange",
    "파인애플 🍍": "Pineapple", "체리 🍒": "Cherry", "키위 🥝": "Kiwi", "블루베리 🫐": "Blueberry",
    "코코넛 🥥": "Coconut", "아이스크림 🍦": "Ice Cream", "케이크 🍰": "Cake", "도넛 🍩": "Donut",
    "쿠키 🍪": "Cookie", "초콜릿 🍫": "Chocolate", "푸딩 🍮": "Pudding", "피자 🍕": "Pizza",
    "감자튀김 🍟": "French Fries", "와플 🧇": "Waffle", "크루아상 🥐": "Croissant", "팬케이크 🥞": "Pancake",
    "솜사탕 🍭": "Cotton Candy", "팝콘 🍿": "Popcorn", "떡볶이 🌶️": "Tteokbokki", "김밥 🍙": "Gimbap",
    "마카롱 🧁": "Macaron", "젤리 🍬": "Jelly",
    // 발리 여행
    "해변 🏖️": "Beach", "야자수 🌴": "Palm Tree", "수영장 🏊": "Swimming Pool", "스쿠터 🛵": "Scooter",
    "서핑 🏄": "Surfing", "노을 🌅": "Sunset", "조개껍데기 🐚": "Seashell", "꽃잎 🌺": "Flower Petal",
    "도마뱀 🦎": "Lizard", "젤라또 🍨": "Gelato", "코코넛주스 🥥": "Coconut Juice", "탄두리 🍗": "Tandoori",
    "망고라씨 🥤": "Mango Lassi", "우산 ☂️": "Umbrella", "선글라스 🕶️": "Sunglasses", "원숭이숲 🐒": "Monkey Forest",
    "거대동상 🗿": "Giant Statue", "파도 🌊": "Wave", "모래성 🏰": "Sandcastle", "별빛 ⭐": "Starlight",
    "캠프 🎒": "Camp", "친구 🤝": "Friend", "사진 📸": "Photo", "수영복 🩱": "Swimsuit",
    "무지개 🌈": "Rainbow", "구름 ☁️": "Cloud", "나시고렝 🍳": "Nasi Goreng", "셔틀버스 🚌": "Shuttle Bus",
    "보석 💎": "Gem",
    // 전체 섞기 보충 낱말
    "코뿔소 🦏": "Rhino", "사랑 ❤️": "Love", "풍선 🎈": "Balloon", "로봇 🤖": "Robot",
    "별님 🌟": "Star", "구슬 🪩": "Marble",
  };

  const NUM_ONES = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  ];
  const NUM_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

  function numberToEnglish(n) {
    n = Number(n);
    if (!isFinite(n) || n < 0 || n > 100 || Math.floor(n) !== n) return "";
    if (n === 100) return "one hundred";
    if (n < 20) return NUM_ONES[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return NUM_TENS[t] + (o ? "-" + NUM_ONES[o] : "");
  }

  function stripEmojiChars(s) {
    try {
      return String(s || "").replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F\u200D]/gu, " ");
    } catch (e) {
      return String(s || "").replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\uFE0F\u200D]/gu, " ");
    }
  }

  // 어떤 낱말이든 영어 읽기용 문자열을 돌려준다 (없으면 빈 문자열).
  function getWordEnglish(word) {
    const w = String(word === undefined || word === null ? "" : word).trim();
    if (!w) return "";
    if (/^\d+$/.test(w)) return numberToEnglish(parseInt(w, 10));
    if (Object.prototype.hasOwnProperty.call(WORD_EN_MAP, w)) return WORD_EN_MAP[w];
    const parsed = splitWordEmoji(w);
    if (parsed.isEng && parsed.emoji) return parsed.emoji; // "Apple 사과" -> "Apple"
    if (Object.prototype.hasOwnProperty.call(WORD_EN_MAP, parsed.label)) return WORD_EN_MAP[parsed.label];
    // 직접 입력한 낱말: 영어 알파벳 부분만 추려서 읽는다. 한글뿐이면 읽지 않는다.
    const latin = stripEmojiChars(w).replace(/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g, " ").replace(/\s+/g, " ").trim();
    if (/[A-Za-z]/.test(latin)) return latin;
    return "";
  }

  // 화면 표시용 { ko, en, emoji } — 숫자·영어 주제·한국어 주제를 한 모양으로 돌려준다.
  function getWordDisplay(word) {
    const w = String(word === undefined || word === null ? "" : word).trim();
    if (!w) return { ko: "", en: "", emoji: "", isNumber: false, isEnglishFirst: false };
    if (/^\d+$/.test(w)) {
      return { ko: w, en: numberToEnglish(parseInt(w, 10)), emoji: "", isNumber: true, isEnglishFirst: false };
    }
    const parsed = splitWordEmoji(w);
    if (parsed.isEng) {
      return { ko: parsed.label, en: parsed.emoji, emoji: "", isNumber: false, isEnglishFirst: true };
    }
    return { ko: parsed.label, en: getWordEnglish(w), emoji: parsed.emoji, isNumber: false, isEnglishFirst: false };
  }

  // 칩·배지용 두 줄 표기: main(한글 또는 영어) + sub(영어 또는 한글)
  function getWordChipParts(word) {
    const d = getWordDisplay(word);
    let main = "";
    let sub = "";
    if (d.isEnglishFirst) {
      main = d.en || d.ko;
      sub = d.ko;
    } else if (d.isNumber) {
      main = d.ko;
      sub = d.en;
    } else {
      main = d.ko + (d.emoji ? " " + d.emoji : "");
      if (d.en && d.en.toLowerCase() !== d.ko.toLowerCase()) sub = d.en;
    }
    return { main: main, sub: sub, d: d };
  }

  function wordLabel(word) {
    const d = getWordDisplay(word);
    if (!d.ko) return "";
    if (d.isEnglishFirst) return (d.en || d.ko) + (d.ko ? " · " + d.ko : "");
    if (d.en && d.en.toLowerCase() !== d.ko.toLowerCase()) return d.ko + " · " + d.en;
    return d.ko;
  }

  function isValidBoardSize(size) {
    return typeof size === "number" && isFinite(size) &&
      Math.floor(size) === size && size >= MIN_BOARD_SIZE && size <= MAX_BOARD_SIZE;
  }

  // 한 판에서 만들 수 있는 빙고 줄 수는 가로 size + 세로 size + 대각선 2 = 2*size+2.
  // 목표 줄 수 선택지는 1줄 ~ min(size+2, 10)줄.
  function maxGoalFor(size) {
    return Math.min(size + 2, 10);
  }

  function goalOptionsFor(size) {
    const max = maxGoalFor(size);
    const out = [];
    for (let g = 1; g <= max; g++) out.push(g);
    return out;
  }

  function defaultGoalFor(size) {
    if (size === 3) return 2;
    if (size >= 8) return 2; // 큰 판은 한 줄도 만들기 어려워서 기본 목표를 낮춰요
    return 3;
  }

  function boardSizeLabel(sz) {
    if (sz === 3) return "3×3 (별이 추천)";
    if (sz === 5) return "5×5 (정통)";
    if (sz === 10) return "10×10 (도전!)";
    return sz + "×" + sz;
  }

  // 좁은 화면에서 큰 판의 칸이 너무 작아지지 않도록 가로 스크롤 상자로 감싼다.
  // 8×8 이상은 카드 좌우 여백까지 써서 칸을 최대한 넓게 보여 준다.
  function boardScroller(boardEl, size) {
    return el("div", { class: "board-scroll" + (size >= 8 ? " board-scroll-wide" : "") }, [boardEl]);
  }

  const PRESET_PROFILES = [
    { name: "지미", emoji: "👨" },
    { name: "한나", emoji: "👩" },
    { name: "별이", emoji: "⭐" },
    { name: "토끼", emoji: "🐰" },
    { name: "사자", emoji: "🦁" },
    { name: "펭귄", emoji: "🐧" },
  ];

  const EMOJI_CHOICES = ["👨", "👩", "⭐", "👧", "🐰", "🐶", "🐱", "🦁", "🐼", "🐧", "🦫", "🌴"];

  // ---------------------------------------------------------------- app state
  const state = {
    view: "lobby", // lobby | create | connecting | room
    profile: { name: "", emoji: "⭐" },
    sound: true,
    voice: true, // 영어 읽어주기 (Text-to-Speech)
    pendingLocalCall: null, // 내가 방금 부른 낱말 (같은 낱말을 두 번 읽지 않도록)
    hintCalled: true,

    // create form
    cSize: 3,
    cGoal: 2,
    cTheme: "animals",
    cPicked: [],
    cCustom: "",

    // room view
    room: null, // 내 화면용 스냅샷 (view)
    myId: null,
    draft: null, // { roomId, board, selectedTrayWord, swapIndex }
    lastLineCount: 0,
    lastEventText: "",

    // networking
    net: null, // host: { role, status, code, peer, conns, byPeer, seqByPid, attempts } / guest: { role, status, code, peer, conn, seq, lastSeq, pending, joined }
    inviteCode: null,
    connectingMsg: "",
    connectingCode: "",
  };

  // 호스트만 사용: 권위 있는 방 상태
  let host = null; // { room, conns: Map<peerId, conn>, byPeer: Map<peerId, pid>, seqByPid: Map<pid, seq> }

  let heartbeatTimer = null;
  let lastNetToast = 0;

  // ---------------------------------------------------------------- dom refs
  const appEl = document.getElementById("app");
  const btnSound = document.getElementById("btnSound");
  const btnVoice = document.getElementById("btnVoice");
  const btnHome = document.getElementById("btnHome");
  const toastEl = document.getElementById("toast");
  const connBadgeEl = document.getElementById("connBadge");

  // ---------------------------------------------------------------- helpers
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        const v = attrs[k];
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k === "on") {
          Object.keys(v).forEach(function (ev) {
            node.addEventListener(ev, v[ev]);
          });
        } else if (k === "value") {
          node.value = v === undefined || v === null ? "" : String(v);
          if (tag === "input") node.setAttribute("value", String(v === undefined || v === null ? "" : v));
        } else if (v !== undefined && v !== null && v !== false) {
          node.setAttribute(k, v === true ? "" : String(v));
        }
      });
    }
    appendChildren(node, children);
    return node;
  }

  function appendChildren(node, children) {
    if (children === null || children === undefined || children === false) return;
    (Array.isArray(children) ? children : [children]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      if (typeof c === "string" || typeof c === "number") {
        node.appendChild(document.createTextNode(String(c)));
      } else if (Array.isArray(c)) {
        appendChildren(node, c);
      } else {
        node.appendChild(c);
      }
    });
  }

  let toastTimer = null;
  function showToast(msg) {
    const text = String(msg || "");
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    // 긴 안내문은 읽을 시간을 더 준다.
    toastTimer = setTimeout(function () {
      toastEl.classList.remove("show");
    }, text.length > 40 ? 6000 : 2400);
  }

  function sanitizeWord(w) {
    return String(w === undefined || w === null ? "" : w).trim().replace(/\s+/g, " ").slice(0, 24);
  }

  function sanitizeName(s) {
    return String(s === undefined || s === null ? "" : s).trim().replace(/\s+/g, " ").slice(0, 16);
  }

  function sanitizeEmoji(v) {
    const s = String(v === undefined || v === null ? "" : v).trim();
    if (!s) return "⭐";
    const arr = Array.from(s).slice(0, 3).join("");
    return arr.slice(0, 12) || "⭐";
  }

  function randId(n) {
    const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    let out = "";
    for (let i = 0; i < n; i++) out += chars[Math.floor(Math.random() * chars.length)];
    return out;
  }

  function shuffleArray(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = a[i];
      a[i] = a[j];
      a[j] = tmp;
    }
    return a;
  }

  function themeById(id) {
    return THEMES.find(function (t) { return t.id === id; }) || null;
  }

  // Python 쪽 compute_bingo_lines를 그대로 옮김
  function computeBingoLines(board, marks, size) {
    const markSet = new Set(marks || []);
    const lines = [];
    const filled = function (i) { return !!board[i] && markSet.has(board[i]); };

    for (let r = 0; r < size; r++) {
      const idxs = [];
      for (let c = 0; c < size; c++) idxs.push(r * size + c);
      if (idxs.every(filled)) lines.push({ type: "row", index: r, cells: idxs });
    }
    for (let c = 0; c < size; c++) {
      const idxs = [];
      for (let r = 0; r < size; r++) idxs.push(r * size + c);
      if (idxs.every(filled)) lines.push({ type: "col", index: c, cells: idxs });
    }
    const d1 = [];
    for (let i = 0; i < size; i++) d1.push(i * size + i);
    if (d1.every(filled)) lines.push({ type: "diag", index: 0, cells: d1 });
    const d2 = [];
    for (let i = 0; i < size; i++) d2.push(i * size + (size - 1 - i));
    if (d2.every(filled)) lines.push({ type: "diag", index: 1, cells: d2 });
    return lines;
  }

  function splitWordEmoji(word) {
    const parts = String(word || "").trim().split(/\s+/);
    if (parts.length >= 2) {
      const last = parts[parts.length - 1];
      if (/^[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(last)) {
        return { emoji: last, label: parts.slice(0, -1).join(" ") };
      }
      const first = parts[0];
      if (/^[A-Za-z]+$/.test(first) && parts.length === 2) {
        return { emoji: first, label: parts[1], isEng: true };
      }
    }
    return { emoji: "", label: String(word || "") };
  }

  function renderCellContent(word) {
    if (!word) return [el("span", { class: "cell-text", text: "+" })];
    const d = getWordDisplay(word);
    const distinctEn = !!d.en && d.en.toLowerCase() !== d.ko.toLowerCase();
    if (d.isEnglishFirst) {
      return [
        el("span", { class: "cell-text cell-main-en", text: d.en || d.ko }),
        d.ko ? el("span", { class: "cell-sub", text: d.ko }) : null,
      ];
    }
    const kids = [];
    if (d.emoji) kids.push(el("span", { class: "cell-emoji", text: d.emoji }));
    kids.push(el("span", { class: "cell-text", text: d.ko }));
    if (distinctEn) kids.push(el("span", { class: "cell-en", text: d.en }));
    return kids;
  }

  // 낱말 칩(고르기·배치·불린 낱말) 공통 표기: 한국어 + English 두 줄
  function renderWordChipContent(word, suffix) {
    const parts = getWordChipParts(word);
    const kids = [el("span", { class: "chip-main", text: parts.main + (suffix || "") })];
    if (parts.sub && parts.sub.toLowerCase() !== parts.main.toLowerCase()) {
      kids.push(el("span", { class: "chip-en", text: parts.sub }));
    }
    return kids;
  }

  // ---------------------------------------------------------------- storage
  function loadProfile() {
    try {
      const raw = localStorage.getItem(LS_PROFILE);
      if (raw) {
        const p = JSON.parse(raw);
        if (p && typeof p.name === "string") {
          return { name: sanitizeName(p.name), emoji: sanitizeEmoji(p.emoji) };
        }
      }
    } catch (e) {}
    return { name: "", emoji: "⭐" };
  }

  function saveProfile() {
    try {
      localStorage.setItem(LS_PROFILE, JSON.stringify(state.profile));
    } catch (e) {}
  }

  function loadRecent() {
    try {
      const raw = localStorage.getItem(LS_RECENT);
      const list = raw ? JSON.parse(raw) : [];
      if (Array.isArray(list)) {
        return list.filter(function (x) {
          return x && typeof x.code === "string" && /^\d{4}$/.test(x.code);
        });
      }
    } catch (e) {}
    return [];
  }

  function rememberRoom(room) {
    try {
      if (!room || !room.code) return;
      const list = loadRecent();
      const idx = list.findIndex(function (x) { return x.code === room.code; });
      const entry = {
        code: room.code,
        title: room.title || ("빙고방 " + room.code),
        size: room.size,
        goal_lines: room.goal_lines,
        at: Date.now(),
      };
      if (idx === 0 &&
          list[0].title === entry.title &&
          list[0].size === entry.size &&
          list[0].goal_lines === entry.goal_lines) {
        return;
      }
      const next = [entry].concat(list.filter(function (x) { return x.code !== room.code; })).slice(0, 6);
      localStorage.setItem(LS_RECENT, JSON.stringify(next));
    } catch (e) {}
  }

  function getStoredPid(code) {
    try {
      return sessionStorage.getItem(SS_PID_PREFIX + code) || "";
    } catch (e) {
      return "";
    }
  }

  function savePid(code, pid) {
    try {
      sessionStorage.setItem(SS_PID_PREFIX + code, pid);
    } catch (e) {}
  }

  function timeAgo(ts) {
    const diff = Math.max(0, Date.now() - (Number(ts) || 0));
    const min = Math.floor(diff / 60000);
    if (min < 1) return "방금 전";
    if (min < 60) return min + "분 전";
    const hr = Math.floor(min / 60);
    if (hr < 24) return hr + "시간 전";
    return Math.floor(hr / 24) + "일 전";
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

  // ---------------------------------------------------------------- audio
  let audioCtx = null;
  function playTone(freq, dur, type, gainVal) {
    if (!state.sound) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      osc.type = type || "triangle";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(gainVal || 0.12, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(g);
      g.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch (e) {}
  }

  function sfxTap() { playTone(520, 0.06, "sine", 0.08); }
  function sfxStamp() {
    playTone(220, 0.09, "triangle", 0.16);
    setTimeout(function () { playTone(440, 0.12, "sine", 0.12); }, 40);
  }
  function sfxBingo() {
    [523, 659, 784, 1046].forEach(function (f, i) {
      setTimeout(function () { playTone(f, 0.22, "triangle", 0.14); }, i * 85);
    });
  }

  // ---------------------------------------------------------------- english voice (Web Speech API)
  function pickEnglishVoice(synth) {
    try {
      const voices = synth.getVoices ? synth.getVoices() : [];
      if (!voices || !voices.length) return null;
      let fallback = null;
      for (let i = 0; i < voices.length; i++) {
        const v = voices[i];
        const lang = String(v.lang || "").toLowerCase().replace("_", "-");
        if (lang.indexOf("en") !== 0) continue;
        if (lang === "en-us") return v;
        if (!fallback) fallback = v;
      }
      return fallback;
    } catch (e) {
      return null;
    }
  }

  function stopEnglishSpeech() {
    try {
      const synth = window.speechSynthesis;
      if (synth && typeof synth.cancel === "function") synth.cancel();
    } catch (e) {}
  }

  // 낱말의 영어를 소리 내어 읽어 준다. (음성 토글이 꺼져 있거나 읽을 영어가 없으면 조용히 넘어감)
  function speakEnglish(word) {
    if (!state.voice) return false;
    const text = getWordEnglish(word);
    if (!text) return false;
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof synth.speak !== "function") return false;
      if (typeof window.SpeechSynthesisUtterance !== "function") return false;
      if (typeof synth.cancel === "function") synth.cancel();
      const utter = new window.SpeechSynthesisUtterance(text);
      utter.lang = "en-US";
      const voice = pickEnglishVoice(synth);
      if (voice) utter.voice = voice;
      utter.rate = 0.88;
      utter.pitch = 1.05;
      utter.volume = 1;
      synth.speak(utter);
      return true;
    } catch (e) {
      return false;
    }
  }

  // ========================================================================
  //  HOST (권위 있는 방 상태)
  // ========================================================================
  function isHostNow() {
    return !!(state.net && state.net.role === "host" && host);
  }

  function defaultTitle(themeId, size) {
    const t = themeById(themeId);
    const label = themeId === "custom" ? "직접 만든 빙고" : (t ? t.label : "우리 가족 빙고");
    const full = label + " " + size + "×" + size;
    // 이름은 16자까지라서 긴 주제 이름(전체 섞기 · 숫자 1~100 등)에 큰 판이 붙으면
    // 잘리지 않게 "10×10 빙고"로 줄인다.
    return sanitizeName(full.length <= 16 ? full : (size + "×" + size + " 빙고"));
  }

  function createHostRoom(code, payload) {
    const needed = payload.size * payload.size;
    const net = state.net;
    host = {
      room: {
        roomId: "r_" + randId(10),
        code: code,
        title: sanitizeName(payload.title) || defaultTitle(payload.theme, payload.size),
        theme: payload.theme,
        size: payload.size,
        goal_lines: payload.goal_lines,
        words: payload.words.slice(),
        phase: "arranging",
        turn_order: [],
        turn_index: 0,
        called: [],
        winners: [],
        last_event: {
          type: "created",
          by: payload.player_name,
          emoji: payload.player_emoji,
          text: payload.player_name + "님이 빙고방을 열었어요!",
        },
        rev: 1,
        players: [
          {
            id: "host",
            name: payload.player_name,
            emoji: payload.player_emoji,
            board: new Array(needed).fill(""),
            marks: [],
            ready: false,
            connected: true,
            joined_at: Date.now(),
          },
        ],
      },
      conns: net.conns,
      byPeer: net.byPeer,
      seqByPid: net.seqByPid,
    };
  }

  function buildView(pid, youSeq) {
    const r = host.room;
    const size = r.size;
    const inGame = r.phase === "playing" || r.phase === "finished";
    const linesCache = new Map();
    const linesOf = function (p) {
      if (!linesCache.has(p.id)) {
        linesCache.set(p.id, inGame ? computeBingoLines(p.board, p.marks, size) : []);
      }
      return linesCache.get(p.id);
    };

    const players = r.players.map(function (p) {
      const detail = linesOf(p);
      const d = {
        id: p.id,
        name: p.name,
        emoji: p.emoji,
        ready: !!p.ready,
        filled_count: p.board.filter(Boolean).length,
        mark_count: p.marks.length,
        lines: detail.length,
        is_host: p.id === "host",
        is_me: p.id === pid,
        is_winner: r.winners.some(function (w) { return w.id === p.id; }),
        connected: p.connected !== false,
      };
      if (p.id === pid || r.phase === "finished") {
        d.board = p.board.slice();
        d.marks = p.marks.slice();
        d.line_cells = detail;
      }
      return d;
    });

    const meRaw = r.players.find(function (p) { return p.id === pid; }) || null;
    const meDetail = meRaw ? linesOf(meRaw) : [];
    const me = meRaw
      ? {
          id: meRaw.id,
          name: meRaw.name,
          emoji: meRaw.emoji,
          board: meRaw.board.slice(),
          marks: meRaw.marks.slice(),
          lines: meDetail.length,
          line_cells: meDetail,
          ready: !!meRaw.ready,
        }
      : null;

    let currentTurnId = null;
    if (r.phase === "playing" && r.turn_order.length) {
      currentTurnId = r.turn_order[r.turn_index % r.turn_order.length];
    }

    return {
      roomId: r.roomId,
      code: r.code,
      title: r.title,
      theme: r.theme,
      size: size,
      goal_lines: r.goal_lines,
      words: r.words.slice(),
      phase: r.phase,
      turn_order: r.turn_order.slice(),
      turn_index: r.turn_index,
      current_turn_id: currentTurnId,
      is_my_turn: r.phase === "playing" && currentTurnId === pid,
      is_host: pid === "host",
      called: r.called.slice(),
      winners: r.winners.map(function (w) {
        return { id: w.id, name: w.name, emoji: w.emoji, lines: w.lines };
      }),
      last_event: r.last_event ? Object.assign({}, r.last_event) : null,
      rev: r.rev,
      players: players,
      me: me,
      you: pid,
      you_seq: youSeq || 0,
    };
  }

  function safeSend(conn, msg) {
    try {
      if (conn && conn.open) conn.send(msg);
    } catch (e) {}
  }

  function sendStateTo(conn, pid) {
    if (!host || !conn) return;
    safeSend(conn, { t: "state", room: buildView(pid, host.seqByPid.get(pid) || 0) });
  }

  function hostBroadcast() {
    if (!host) return;
    applyView(buildView("host", 0));
    host.conns.forEach(function (conn, peerId) {
      const pid = host.byPeer.get(peerId);
      if (!pid || !conn || !conn.open) return;
      try {
        conn.send({ t: "state", room: buildView(pid, host.seqByPid.get(pid) || 0) });
      } catch (e) {}
    });
  }

  function isPidActive(pid) {
    if (!host) return false;
    let active = false;
    host.byPeer.forEach(function (mappedPid, peerId) {
      if (mappedPid === pid) {
        const c = host.conns.get(peerId);
        if (c && c.open) active = true;
      }
    });
    return active;
  }

  function advanceTurn() {
    const r = host.room;
    const n = r.turn_order.length;
    if (!n) return;
    let idx = r.turn_index % n;
    for (let i = 0; i < n; i++) {
      idx = (idx + 1) % n;
      const p = r.players.find(function (x) { return x.id === r.turn_order[idx]; });
      if (!p) continue;
      if (p.connected !== false || p.id === "host") {
        r.turn_index = idx;
        return;
      }
    }
    r.turn_index = (r.turn_index + 1) % n;
  }

  function finishAllCalled() {
    const r = host.room;
    const size = r.size;
    let best = 0;
    const scores = r.players.map(function (p) {
      const lines = computeBingoLines(p.board, p.marks, size).length;
      if (lines > best) best = lines;
      return { p: p, lines: lines };
    });
    r.winners = [];
    if (best > 0) {
      scores.forEach(function (s) {
        if (s.lines === best) {
          r.winners.push({ id: s.p.id, name: s.p.name, emoji: s.p.emoji, lines: s.lines });
        }
      });
    }
    r.phase = "finished";
  }

  // 호스트 방 상태를 바꾸는 유일한 길목. { error } 또는 { changed } 반환.
  function applyAction(pid, action) {
    const r = host.room;
    const a = action && action.a;
    const player = r.players.find(function (p) { return p.id === pid; });
    if (!player) return { error: "참가자를 찾을 수 없어요. 다시 들어와 주세요." };

    const size = r.size;
    const needed = size * size;

    if (a === "update_board") {
      if (r.phase !== "arranging") return { error: "지금은 판을 바꿀 수 없어요." };
      const board = action.board;
      if (!Array.isArray(board) || board.length !== needed) return { error: "빙고판 크기가 맞지 않아요." };
      const wordSet = new Set(r.words);
      const used = new Set();
      const clean = [];
      for (let i = 0; i < board.length; i++) {
        const sw = sanitizeWord(board[i]);
        if (sw === "") {
          clean.push("");
        } else if (wordSet.has(sw) && !used.has(sw)) {
          used.add(sw);
          clean.push(sw);
        } else {
          return { error: "방에 없는 낱말이나 중복된 낱말이 있어요." };
        }
      }
      player.board = clean;
      player.ready = false;
      return { changed: true };
    }

    if (a === "toggle_ready") {
      if (r.phase !== "arranging") return { error: "지금은 준비 상태를 바꿀 수 없어요." };
      const want = action.ready === undefined ? !player.ready : !!action.ready;
      if (want) {
        const filled = new Set(player.board.filter(Boolean));
        if (filled.size !== needed) return { error: "빈칸을 모두 채워야 준비 완료할 수 있어요!" };
      }
      if (want && !player.ready) {
        r.last_event = {
          type: "ready",
          by: player.name,
          emoji: player.emoji,
          text: player.name + "님 준비 완료!",
        };
      }
      player.ready = want;
      return { changed: true };
    }

    if (a === "start_game") {
      if (pid !== "host") return { error: "방을 만든 사람만 시작할 수 있어요." };
      if (r.phase !== "arranging") return { error: "이미 시작됐어요." };
      if (r.players.length < MIN_PLAYERS) {
        return { error: "최소 2명 이상 방에 들어와야 시작할 수 있어요!" };
      }
      for (let i = 0; i < r.players.length; i++) {
        const p = r.players[i];
        if (p.board.filter(Boolean).length !== needed) {
          return { error: p.name + "님의 빙고판이 아직 덜 채워졌어요." };
        }
      }
      r.phase = "playing";
      r.turn_order = r.players.map(function (p) { return p.id; });
      r.turn_index = 0;
      r.called = [];
      r.winners = [];
      r.players.forEach(function (p) {
        p.marks = [];
        p.ready = true;
      });
      const first = r.players[0];
      r.last_event = {
        type: "start",
        by: first.name,
        emoji: "🎉",
        text: "게임 시작! " + first.name + "님부터 첫 낱말을 불러 주세요!",
      };
      return { changed: true };
    }

    if (a === "call_word") {
      if (r.phase !== "playing") return { error: "게임 중이 아니에요." };
      if (!r.turn_order.length || r.turn_order[r.turn_index % r.turn_order.length] !== pid) {
        return { error: "아직 내 차례가 아니에요!" };
      }
      const word = sanitizeWord(action.word);
      if (r.words.indexOf(word) === -1) return { error: "이 방의 낱말이 아니에요." };
      if (r.called.indexOf(word) !== -1) return { error: "이미 부른 낱말이에요." };

      r.called.push(word);
      if (player.board.indexOf(word) !== -1 && player.marks.indexOf(word) === -1) {
        player.marks.push(word);
      }
      const lines = computeBingoLines(player.board, player.marks, size).length;
      const alreadyWinner = r.winners.some(function (w) { return w.id === pid; });
      let eventText = player.name + "님이 「" + word + "」 불렀어요!";

      if (lines >= r.goal_lines && !alreadyWinner) {
        r.winners.push({ id: pid, name: player.name, emoji: player.emoji, lines: lines });
        r.phase = "finished";
        eventText = "🎊 " + player.name + "님 " + lines + "줄 빙고 완성! 우승!";
        r.last_event = { type: "call", word: word, by: player.name, emoji: player.emoji, text: eventText };
      } else if (r.called.length >= r.words.length) {
        eventText = "모든 낱말을 다 불렀어요! 결과를 확인해 보세요!";
        finishAllCalled();
        r.last_event = { type: "call", word: word, by: player.name, emoji: player.emoji, text: eventText };
      } else {
        r.last_event = { type: "call", word: word, by: player.name, emoji: player.emoji, text: eventText };
        advanceTurn();
      }
      return { changed: true };
    }

    if (a === "mark_word") {
      if (r.phase !== "playing") return { error: "게임 중이 아니에요." };
      const word = sanitizeWord(action.word);
      if (r.called.indexOf(word) === -1) return { error: "아직 불리지 않은 낱말이에요!" };
      if (player.board.indexOf(word) === -1) return { error: "내 빙고판에 없는 낱말이에요!" };
      if (player.marks.indexOf(word) !== -1) return { changed: false };

      player.marks.push(word);
      const lines = computeBingoLines(player.board, player.marks, size).length;
      if (lines >= r.goal_lines && !r.winners.some(function (w) { return w.id === pid; })) {
        r.winners.push({ id: pid, name: player.name, emoji: player.emoji, lines: lines });
        r.phase = "finished";
        r.last_event = {
          type: "win",
          by: player.name,
          emoji: player.emoji,
          text: "🎊 " + player.name + "님 " + lines + "줄 빙고 완성! 우승!",
        };
      }
      return { changed: true };
    }

    if (a === "rematch") {
      if (pid !== "host") return { error: "방을 만든 사람만 다시 시작할 수 있어요." };
      r.players = r.players.filter(function (p) { return p.id === "host" || p.connected !== false; });
      r.turn_order = r.turn_order.filter(function (id) {
        return r.players.some(function (p) { return p.id === id; });
      });
      r.players.forEach(function (p) {
        p.board = new Array(needed).fill("");
        p.marks = [];
        p.ready = false;
      });
      r.phase = "arranging";
      r.turn_index = 0;
      r.called = [];
      r.winners = [];
      r.last_event = { type: "rematch", emoji: "🔄", text: "새 판 시작! 각자 빙고판을 다시 배치해 주세요." };
      return { changed: true };
    }

    return { error: "알 수 없는 요청이에요." };
  }

  function rejectConn(conn, code, message) {
    safeSend(conn, { t: "reject", code: code, message: message });
    setTimeout(function () {
      try { conn.close(); } catch (e) {}
    }, 500);
  }

  function handleJoinRequest(conn, msg) {
    const r = host.room;
    const name = sanitizeName(msg.name);
    const emoji = sanitizeEmoji(msg.emoji);
    if (!name) {
      rejectConn(conn, "bad-name", "이름을 입력해 주세요.");
      return;
    }
    const wantedPid = typeof msg.pid === "string" ? msg.pid.slice(0, 40) : "";
    const existing = wantedPid ? r.players.find(function (x) { return x.id === wantedPid; }) : null;

    if (existing) {
      if (isPidActive(existing.id)) {
        rejectConn(conn, "in-use", "이미 이 방에 접속 중이에요. 잠시 후 다시 시도해 주세요.");
        return;
      }
      // 끊겼던 참가자 다시 붙이기
      existing.connected = true;
      existing.name = name;
      existing.emoji = emoji;
      host.conns.forEach(function (c, peerId2) {
        if (host.byPeer.get(peerId2) === existing.id && peerId2 !== conn.peer) {
          host.byPeer.delete(peerId2);
          host.conns.delete(peerId2);
          try { c.close(); } catch (e) {}
        }
      });
      host.conns.set(conn.peer, conn);
      host.byPeer.set(conn.peer, existing.id);
      r.last_event = {
        type: "joined",
        by: existing.name,
        emoji: existing.emoji,
        text: existing.name + "님이 다시 들어왔어요!",
      };
      r.rev += 1;
      hostBroadcast();
      return;
    }

    if (r.phase !== "arranging") {
      rejectConn(conn, "playing", "이미 게임이 시작된 방이에요. 다음 판에 같이 해요!");
      return;
    }
    if (r.players.length >= MAX_PLAYERS) {
      rejectConn(conn, "full", "정원(" + MAX_PLAYERS + "명)이 가득 찼어요! 이 방은 " + MAX_PLAYERS + "명까지만 함께할 수 있어요.");
      return;
    }

    const pid = "p_" + randId(8);
    r.players.push({
      id: pid,
      name: name,
      emoji: emoji,
      board: new Array(r.size * r.size).fill(""),
      marks: [],
      ready: false,
      connected: true,
      joined_at: Date.now(),
    });
    host.conns.set(conn.peer, conn);
    host.byPeer.set(conn.peer, pid);
    host.seqByPid.set(pid, 0);
    r.last_event = { type: "joined", by: name, emoji: emoji, text: name + "님이 들어왔어요!" };
    r.rev += 1;
    hostBroadcast();
  }

  function onHostData(conn, msg) {
    if (!host || !msg || typeof msg !== "object") return;
    if (msg.t === "ping") {
      safeSend(conn, { t: "pong", ts: msg.ts });
      return;
    }
    if (msg.t !== "action") return;

    const a = String(msg.a || "");
    const pid = host.byPeer.get(conn.peer);

    if (a === "join") {
      if (pid) {
        sendStateTo(conn, pid);
        return;
      }
      handleJoinRequest(conn, msg);
      return;
    }
    if (!pid) return;

    const seq = Number(msg.seq) || 0;
    if (seq > (host.seqByPid.get(pid) || 0)) host.seqByPid.set(pid, seq);

    const res = applyAction(pid, msg);
    if (res.error) {
      safeSend(conn, { t: "error", action: a, message: res.error });
      return;
    }
    if (res.changed) {
      host.room.rev += 1;
      hostBroadcast();
    } else {
      sendStateTo(conn, pid);
    }
  }

  function onHostConnClosed(conn) {
    if (!host) return;
    const peerId = conn.peer;
    const pid = host.byPeer.get(peerId);
    host.conns.delete(peerId);
    if (!pid) return;
    host.byPeer.delete(peerId);
    if (isPidActive(pid)) return;

    const r = host.room;
    const p = r.players.find(function (x) { return x.id === pid; });
    if (!p) return;
    p.connected = false;

    if (r.phase === "arranging") {
      r.players = r.players.filter(function (x) { return x.id !== pid; });
      r.last_event = { type: "left", emoji: "👋", text: p.name + "님이 나갔어요." };
    } else if (r.phase === "playing") {
      r.last_event = { type: "left", emoji: "👋", text: p.name + "님의 연결이 끊겼어요." };
      const cur = r.turn_order.length ? r.turn_order[r.turn_index % r.turn_order.length] : null;
      if (cur === pid) advanceTurn();
    } else {
      r.last_event = { type: "left", emoji: "👋", text: p.name + "님의 연결이 끊겼어요." };
    }
    r.rev += 1;
    hostBroadcast();
  }

  // ---------------------------------------------------------------- P2P 연결 안정화 (PeerJS 1.5.4 + 안전 릴레이)
  // 연결 경로는 두 가지다.
  //  ① P2P(PeerJS · WebRTC): 같은 와이파이/일반 NAT에서는 가장 빠르고 브로커를 거치지 않는다.
  //  ② 안전 릴레이(relay.js · MQTT over WSS 443 · AES-GCM): P2P가 안 되는 환경(CGNAT·대칭 NAT·AP 격리)에서도
  //     WSS만 되면 반드시 이어지도록 만든 보조 경로. 게스트는 ①을 먼저 시도하고, 실패하면 자동으로 ②로 넘어간다.
  // 호스트는 ①과 ②를 동시에 열어 두고, 게스트는 둘 중 먼저 이어지는 쪽으로 입장한다.
  const RELAY_GAME = "bingo";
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
    return el("div", { class: "webview-hint", role: "note" }, [
      "💡 카카오톡·인앱 브라우저에서는 연결이 끊기기 쉬워요. ",
      el("strong", { text: "외부 브라우저(Chrome/Safari)로 열면 연결이 훨씬 잘 돼요." }),
    ]);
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

  function noteHostNetIssue() {
    const now = Date.now();
    if (now - lastNetToast < 8000) return;
    lastNetToast = now;
    showToast("연결 서버가 잠시 불안정해요. 자동으로 다시 연결할게요.");
  }

  function noteGuestNetIssue() {
    const now = Date.now();
    if (now - lastNetToast < 8000) return;
    lastNetToast = now;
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
        el("span", { class: "conn-step-icon", "aria-hidden": "true", text: icon }),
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

  // ---------------------------------------------------------------- host peer setup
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

  // 호스트 쪽 P2P 연결의 ICE가 'disconnected'로 오래 머물면 restartIce를 한 번 시도하고,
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

  // 호스트: 두 경로 중 하나라도 준비되면 방을 연다.
  function markHostReady(net, kind) {
    if (!net || state.net !== net || net.role !== "host") return;
    if (kind === "relay") net.relayReady = true;
    else if (kind === "p2p") net.p2pReady = true;
    updateHostTransport(net);
    if (net.status !== "connected") {
      net.status = "connected";
      if (net.slowTimer) { clearTimeout(net.slowTimer); net.slowTimer = null; }
      if (state.connectingCode) state.connectingCode = "";
      // hostBroadcast → applyView 가 state.room 과 view="room" 을 채우고 렌더까지 한다.
      hostBroadcast();
      showToast("방을 열었어요! 가족을 초대해 보세요.");
    } else {
      updateConnBadge();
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
          else updateConnBadge();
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
          if (state.net === net && net.status === "connected") {
            updateConnBadge();
          }
        },
      });
    } catch (e) {
      setStep(net, "relay", "fail", "릴레이를 시작하지 못했어요");
    }
  }

  function startHostPeer(net, payload) {
    if (!net || state.net !== net || net.role !== "host") return;
    if (typeof window.Peer !== "function") {
      net.p2pFailed = true;
      net.p2pError = "no-lib";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", "연결 모듈 없음");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      return;
    }
    if (net.peerAttempts >= HOST_PEER_MAX_ATTEMPTS) {
      net.p2pFailed = true;
      net.p2pError = net.p2pError || "attempts";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", net.relayReady ? "P2P 실패 · 릴레이로 연결됨" : "P2P 주소를 열지 못했어요");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      return;
    }
    net.peerAttempts += 1;
    const code = net.code;

    let peer;
    try {
      peer = new window.Peer(PEER_PREFIX + code, buildPeerOptions());
    } catch (e) {
      scheduleHostPeerRetry(net, payload, "create");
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
      scheduleHostPeerRetry(net, payload, "timeout");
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
        updateConnBadge();
        return;
      }
      if (abandoned || net.peer) {
        // 시간 초과로 버린 peer의 늦은 open, 또는 이미 다른 peer를 잡은 경우
        try { peer.destroy(); } catch (e) {}
        return;
      }
      abandoned = true; // 더 이상 타임아웃 대상이 아님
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
      lastNetToast = 0;
      markHostReady(net, "p2p");
      hostBroadcast();
    });

    peer.on("error", function (err) {
      const type = err && err.type ? err.type : "unknown";
      if (state.net !== net) return;
      if (net.peer !== peer) {
        // 아직 열리기 전의 peer
        if (abandoned) return;
        abandon();
        if (type === "unavailable-id") {
          // 이 코드의 P2P 주소를 다른 방이 이미 쓰는 중 → 코드는 그대로 두고 P2P만 포기(릴레이로 계속)
          net.p2pFailed = true;
          net.p2pError = type;
          setStep(net, "p2p", "warn", "P2P 주소가 사용 중이라 릴레이로 연결");
          updateHostTransport(net);
          if (state.view === "connecting") render();
          else updateConnBadge();
          return;
        }
        scheduleHostPeerRetry(net, payload, type);
        return;
      }
      // 이미 열린 peer의 오류
      if (type === "peer-unavailable") return;
      if (type === "network" || type === "server-error" || type === "socket-error" || type === "socket-closed" || type === "unavailable-id") {
        if (net.status === "connected") noteHostNetIssue();
        scheduleHostReconnect(net, 1500);
      } else {
        console.warn("[bingo] host peer error", err);
      }
    });

    peer.on("disconnected", function () {
      if (peer.destroyed || state.net !== net) return;
      if (net.peer !== peer) return;
      scheduleHostReconnect(net, 1500);
    });
  }

  function scheduleHostPeerRetry(net, payload, why) {
    if (!net || state.net !== net || net.role !== "host" || net.p2pReady) return;
    if (net.peerAttempts >= HOST_PEER_MAX_ATTEMPTS) {
      net.p2pFailed = true;
      net.p2pError = why || "attempts";
      setStep(net, "p2p", net.relayReady ? "warn" : "fail", net.relayReady ? "P2P 실패 · 릴레이로 연결됨" : "P2P 연결 실패");
      updateHostTransport(net);
      if (state.view === "connecting") render();
      return;
    }
    setStep(net, "p2p", "warn", "다시 시도 중… (" + (net.peerAttempts + 1) + "/" + HOST_PEER_MAX_ATTEMPTS + ")");
    if (state.view === "connecting") render();
    if (net.peerRetryTimer) clearTimeout(net.peerRetryTimer);
    net.peerRetryTimer = setTimeout(function () {
      net.peerRetryTimer = null;
      if (state.net !== net || net.p2pReady) return;
      startHostPeer(net, payload);
    }, Math.min(1200 * net.peerAttempts, 4000));
  }

  function hostOpenRoom(payload) {
    if (typeof window.Peer !== "function" && !(window.FamilyRelay && window.FamilyRelay.createHostSession)) {
      showToast("연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
      return;
    }
    payload = payload || {};
    const size = Number(payload.size);
    if (!isValidBoardSize(size)) {
      showToast("빙고판 크기는 " + MIN_BOARD_SIZE + "×" + MIN_BOARD_SIZE + "부터 " + MAX_BOARD_SIZE + "×" + MAX_BOARD_SIZE + "까지 고를 수 있어요.");
      return;
    }
    const needed = size * size;
    if (!Array.isArray(payload.words) || payload.words.length !== needed) {
      showToast(size + "×" + size + " 빙고는 낱말이 정확히 " + needed + "개 필요해요.");
      return;
    }
    const goalLines = Math.max(1, Math.min(Math.floor(Number(payload.goal_lines) || 1), size * 2 + 2));
    payload = Object.assign({}, payload, { size: size, goal_lines: goalLines });
    closeHostRoom(null);
    cleanupNet();
    state.inviteCode = null;

    const code = String(1000 + Math.floor(Math.random() * 9000));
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
      conns: new Map(),
      byPeer: new Map(),
      seqByPid: new Map(),
      attempts: 1,
      peerAttempts: 0,
      createdAt: Date.now(),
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
    createHostRoom(code, payload);
    state.view = "connecting";
    state.connectingMsg = "빙고방을 여는 중이에요…";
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
    startHostPeer(net, payload);
  }

  // 호스트 방을 닫는다. notifyMsg가 있으면 참가자에게 이유를 알려 준다.
  function closeHostRoom(notifyMsg) {
    const oldHost = host;
    const oldNet = state.net && state.net.role === "host" ? state.net : null;
    host = null;
    if (oldNet && state.net === oldNet) state.net = null;
    stopHeartbeat();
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
    if (oldHost) {
      if (notifyMsg) {
        oldHost.conns.forEach(function (conn) {
          safeSend(conn, { t: "closed", message: notifyMsg });
        });
      }
      setTimeout(function () {
        oldHost.conns.forEach(function (c) { try { c.close(); } catch (e) {} });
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

  // ========================================================================
  //  GUEST (참가자 · PeerJS + 안전 릴레이 폴백)
  // ========================================================================
  function startHeartbeat(net) {
    stopHeartbeat();
    net.lastPongAt = Date.now();
    heartbeatTimer = setInterval(function () {
      if (state.net !== net || net.role !== "guest") return;
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - net.lastPongAt > 26000) {
        onHostLost(net, null);
        return;
      }
      if (net.conn && net.conn.open) {
        try { net.conn.send({ t: "ping", ts: now }); } catch (e) {}
      }
    }, 6000);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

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
    if (net.retryTimer) { clearTimeout(net.retryTimer); net.retryTimer = null; }
    if (net.attemptTimer) { clearTimeout(net.attemptTimer); net.attemptTimer = null; }
    if (net.reconnectTimer) { clearTimeout(net.reconnectTimer); net.reconnectTimer = null; }
    if (net.autoReconnectTimer) { clearTimeout(net.autoReconnectTimer); net.autoReconnectTimer = null; }
    if (net.peerRetryTimer) { clearTimeout(net.peerRetryTimer); net.peerRetryTimer = null; }
    if (net.p2pOpenTimer) { clearTimeout(net.p2pOpenTimer); net.p2pOpenTimer = null; }
    if (net.slowTimer) { clearTimeout(net.slowTimer); net.slowTimer = null; }
    if (net.relayLink) {
      try { net.relayLink.dispose(); } catch (e) {}
      net.relayLink = null;
    }
    if (net.relay) {
      try { net.relay.stop(); } catch (e) {}
      net.relay = null;
    }
    try { if (net.conn) net.conn.close(); } catch (e) {}
    try { if (net.peer && !net.peer.destroyed) net.peer.destroy(); } catch (e) {}
    if (net.conns && typeof net.conns.forEach === "function") {
      net.conns.forEach(function (c) { try { c.close(); } catch (e) {} });
    }
  }

  function guestJoinFailed(net, message) {
    if (state.net !== net) return;
    cleanupNet();
    state.view = "lobby";
    state.room = null;
    state.draft = null;
    render();
    showToast(message);
  }

  function onHostLost(net, message, opts) {
    if (state.net !== net || net.status === "host-lost") return;
    opts = opts || {};
    net.status = "host-lost";
    net.lostMessage = message || "호스트와의 연결이 끊겼어요. 호스트가 화면을 닫았거나 연결이 불안정할 수 있어요.";
    stopHeartbeat();
    try { if (net.conn) net.conn.close(); } catch (e) {}
    if (net.relayLink) {
      try { net.relayLink.dispose(); } catch (e) {}
      net.relayLink = null;
    }
    try { if (net.peer && !net.peer.destroyed) net.peer.destroy(); } catch (e) {}
    net.conn = null;
    net.peer = null;
    net.noAutoReconnect = !!opts.noAuto;
    render();
    if (!net.noAutoReconnect) scheduleGuestAutoReconnect(net);
  }

  // 호스트가 사라졌을 때 자동으로 몇 번 다시 붙어 본다. (수동 [🔄 다시 연결] 버튼도 그대로 남는다)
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
      // 입장이 끝나기 전에 연결이 닫힘 (호스트가 방을 막 닫았거나 연결을 거부한 경우)
      if (net.onJoinConnClosed) {
        net.onJoinConnClosed();
        return;
      }
      guestJoinFailed(net, "방에 연결하지 못했어요. 호스트가 방을 닫았거나 연결이 끊겼어요.");
      return;
    }
    onHostLost(net, null);
  }

  function onGuestData(net, msg, failJoin) {
    if (state.net !== net || !msg || typeof msg !== "object") return;
    net.lastPongAt = Date.now();

    if (msg.t === "pong") return;

    if (msg.t === "state" && msg.room) {
      const room = msg.room;
      if (!net.joined) {
        net.joined = true;
        net.status = "connected";
        net.lastSeq = 0;
        net.pending = 0;
        savePid(room.code, room.you);
        state.inviteCode = null;
        startHeartbeat(net);
      }
      if ((room.you_seq || 0) >= (net.lastSeq || 0)) net.pending = 0;
      applyView(room);
      return;
    }

    if (msg.t === "error") {
      net.pending = 0;
      if (state.draft && state.room && state.room.me && state.room.phase === "arranging") {
        state.draft.board = state.room.me.board.slice();
      }
      render();
      showToast(msg.message || "요청을 처리하지 못했어요.");
      return;
    }

    if (msg.t === "reject") {
      failJoin(msg.message || "방에 들어가지 못했어요.");
      return;
    }

    if (msg.t === "closed") {
      onHostLost(net, msg.message || "호스트가 빙고방을 닫았어요.", { noAuto: true });
    }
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
    const cleanCode = String(code || "").trim();
    if (!/^\d{4}$/.test(cleanCode)) {
      showToast("4자리 숫자 방 코드를 입력해 주세요.");
      return;
    }
    if (!ensureProfile()) return;
    const hasPeer = typeof window.Peer === "function";
    const hasRelay = !!(window.FamilyRelay && typeof window.FamilyRelay.createGuestLink === "function");
    if (!hasPeer && !hasRelay) {
      showToast("연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.");
      return;
    }
    if (state.net && state.net.role === "host") closeHostRoom(null);
    else cleanupNet();

    const storedPid = getStoredPid(cleanCode);
    const net = {
      role: "guest",
      status: "connecting",
      code: cleanCode,
      peer: null,
      conn: null,
      transport: "",
      seq: 0,
      lastSeq: 0,
      pending: 0,
      joined: false,
      leaving: false,
      reconnecting: !!opts.reconnect,
      lastPongAt: Date.now(),
      lostMessage: "",
      relayLink: null,
      relayRounds: 0,
      autoReconnectTimer: null,
      autoReconnectCount: 0,
      autoReconnectActive: false,
      steps: [
        newStep("signal", "시그널링 서버(PeerJS)", hasPeer ? "active" : "warn", hasPeer ? "연결 중…" : "건너뜀"),
        newStep("dial", "P2P 직접 연결", hasPeer ? "pending" : "pending", hasPeer ? "" : "건너뜀"),
        newStep("relay", "안전 릴레이", "pending", "P2P가 안 되면 자동으로 연결"),
      ],
    };
    state.net = net;

    state.view = "connecting";
    state.connectingMsg = opts.reconnect
      ? "방 " + cleanCode + "에 다시 연결하는 중이에요…"
      : "방 " + cleanCode + "에 연결하는 중이에요…";
    state.connectingCode = cleanCode;
    render();

    let done = false; // 입장 성공 또는 최종 실패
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
      else if (state.net === net) updateConnBadge();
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
      updateConnBadge();
    };

    // ---------------- ② 안전 릴레이 (폴백)
    const startRelayRound = function (why) {
      if (done || net.joined || state.net !== net) return;
      const FR = window.FamilyRelay;
      if (!FR || typeof FR.createGuestLink !== "function") {
        setStep(net, "relay", "fail", "릴레이 모듈 없음");
        finalFail("방 " + cleanCode + "에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
        return;
      }
      relayRound += 1;
      net.relayRounds = relayRound;
      if (relayRound > GUEST_RELAY_MAX_ROUNDS) {
        setStep(net, "relay", "fail", "연결 실패");
        finalFail(
          "방 " + cleanCode + "에 연결하지 못했어요. ① 호스트가 지금 빙고 화면을 켜 두었는지, ② 인터넷 연결이 좋은지 확인해 주세요. 잠시 뒤 다시 시도해도 돼요."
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
        code: cleanCode,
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
          link.send({
            t: "action",
            a: "join",
            seq: 0,
            name: state.profile.name.trim(),
            emoji: state.profile.emoji || "⭐",
            pid: storedPid || "",
          });
        } catch (e) {}
      });
      link.on("data", function (msg) {
        if (state.net !== net || currentConn !== link) return;
        clearTimers({ relay: true });
        net.transport = "relay";
        onGuestData(net, msg, finalFail);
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
        conn = p.connect(PEER_PREFIX + cleanCode, { reliable: true });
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
          conn.send({
            t: "action",
            a: "join",
            seq: 0,
            name: state.profile.name.trim(),
            emoji: state.profile.emoji || "⭐",
            pid: storedPid || "",
          });
        } catch (e) {}
      });
      conn.on("data", function (msg) {
        if (state.net !== net || currentConn !== conn) return;
        clearTimers({ dial: true });
        net.transport = "p2p";
        onGuestData(net, msg, finalFail);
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
        console.warn("[bingo] guest peer error", err);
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

  function guestSend(action) {
    const net = state.net;
    if (!net || net.role !== "guest") {
      showToast("방에 연결되어 있지 않아요.");
      return false;
    }
    if (!net.conn || !net.conn.open || net.status !== "connected") {
      showToast("호스트와 연결되어 있지 않아요. 다시 연결해 주세요.");
      return false;
    }
    net.seq += 1;
    net.lastSeq = net.seq;
    net.pending += 1;
    try {
      net.conn.send(Object.assign({ t: "action", seq: net.seq }, action));
      return true;
    } catch (e) {
      net.pending = Math.max(0, net.pending - 1);
      showToast("요청을 보내지 못했어요. 다시 시도해 주세요.");
      return false;
    }
  }

  // ========================================================================
  //  ACTION DISPATCH (호스트 로컬 / 참가자 전송 공통)
  // ========================================================================
  function submitAction(action, opts) {
    opts = opts || {};
    if (isHostNow()) {
      const res = applyAction("host", action);
      if (res.error) {
        showToast(res.error);
        if (opts.onError) opts.onError();
        render();
        return false;
      }
      if (res.changed) {
        host.room.rev += 1;
        hostBroadcast();
      } else {
        render();
      }
      return true;
    }
    if (state.net && state.net.role === "guest") {
      const ok = guestSend(action);
      if (ok) render();
      else if (opts.onError) opts.onError();
      return ok;
    }
    showToast("방에 연결되어 있지 않아요.");
    return false;
  }

  function submitBoard(newBoard) {
    if (!state.draft) return;
    state.draft.board = newBoard.slice();
    const resetDraft = function () {
      if (state.draft && state.room && state.room.me && Array.isArray(state.room.me.board)) {
        state.draft.board = state.room.me.board.slice();
      }
    };
    submitAction({ a: "update_board", board: state.draft.board.slice() }, { onError: resetDraft });
    render();
  }

  function submitToggleReady() {
    const r = state.room;
    const isReady = !!(r && r.me && r.me.ready);
    submitAction({ a: "toggle_ready", ready: !isReady });
  }

  function submitStart() {
    submitAction({ a: "start_game" });
  }

  function submitRematch() {
    submitAction({ a: "rematch" });
  }

  function submitCallWord(word) {
    state.pendingLocalCall = { word: word, at: Date.now() };
    const ok = submitAction({ a: "call_word", word: word });
    if (!ok) state.pendingLocalCall = null;
    return ok;
  }

  function submitMarkWord(word) {
    submitAction({ a: "mark_word", word: word });
  }

  // ========================================================================
  //  VIEW APPLICATION
  // ========================================================================
  let lastAppliedRoomId = "";

  function applyView(room) {
    const prev = state.room;
    const sameRoom = !!(prev && prev.roomId === room.roomId);
    const prevPhase = prev ? prev.phase : null;
    const prevEventText = state.lastEventText || "";
    const prevLines = state.lastLineCount || 0;

    if (!sameRoom) {
      state.draft = null;
      state.lastLineCount = (room.me && room.me.lines) || 0;
      state.lastEventText = (room.last_event && room.last_event.text) || "";
    }
    state.room = room;
    state.myId = room.you;
    state.view = "room";
    lastAppliedRoomId = room.roomId;

    const needed = room.size * room.size;

    if (room.phase === "arranging") {
      if (!state.draft || state.draft.roomId !== room.roomId) {
        state.draft = {
          roomId: room.roomId,
          board: room.me && Array.isArray(room.me.board)
            ? room.me.board.slice()
            : new Array(needed).fill(""),
          selectedTrayWord: null,
          swapIndex: null,
        };
      } else {
        const guestPending = !!(state.net && state.net.role === "guest" && state.net.pending > 0);
        if (!guestPending && room.me && Array.isArray(room.me.board)) {
          state.draft.board = room.me.board.slice();
          if (state.draft.selectedTrayWord && state.draft.board.indexOf(state.draft.selectedTrayWord) !== -1) {
            state.draft.selectedTrayWord = null;
          }
          if (state.draft.swapIndex !== null && state.draft.swapIndex >= state.draft.board.length) {
            state.draft.swapIndex = null;
          }
        }
      }
    }

    if (sameRoom) {
      const newLines = (room.me && room.me.lines) || 0;
      const newEventText = (room.last_event && room.last_event.text) || "";
      if (room.phase === "playing" && newLines > prevLines) {
        sfxBingo();
        showToast("🎉 " + newLines + "줄 빙고 완성!!");
      } else if (room.phase === "finished" && prevPhase === "playing") {
        sfxBingo();
      } else if (newEventText && newEventText !== prevEventText) {
        sfxTap();
        // 다른 사람이 부른 낱말도 영어로 읽어 준다. (내가 방금 부른 낱말은 탭할 때 이미 읽었으니 건너뜀)
        if (room.last_event && room.last_event.type === "call" && room.last_event.word) {
          const pending = state.pendingLocalCall;
          state.pendingLocalCall = null;
          const isOwnCall = !!(pending && pending.word === room.last_event.word && Date.now() - pending.at < 5000);
          if (!isOwnCall) speakEnglish(room.last_event.word);
        }
      }
      state.lastLineCount = newLines;
      state.lastEventText = newEventText;
    }

    rememberRoom(room);
    render(room);
  }

  // ========================================================================
  //  RENDERING
  // ========================================================================
  function render() {
    btnHome.classList.toggle("hidden", state.view === "lobby");
    updateConnBadge();
    appEl.textContent = "";

    if (state.view === "lobby") {
      renderLobby();
    } else if (state.view === "create") {
      renderCreate();
    } else if (state.view === "connecting") {
      renderConnecting();
    } else if (state.view === "room" && state.room) {
      if (state.net && state.net.role === "guest" && state.net.status === "host-lost") {
        renderLost();
      } else {
        renderRoom();
      }
    } else {
      state.view = "lobby";
      renderLobby();
    }
  }

  function updateConnBadge() {
    const net = state.net;
    let cls = "";
    let text = "";
    if (net && net.role === "host") {
      if (net.status === "connected" && host) {
        cls = "ok";
        const tl = transportLabel(net.transport);
        text = "🟢 연결됨 · " + host.room.players.length + "/" + MAX_PLAYERS + "명" + (tl ? " · " + tl : "");
      } else if (net.status === "connecting") {
        cls = "wait";
        text = "🟡 연결 중…";
      }
    } else if (net && net.role === "guest") {
      if (net.status === "connected") {
        cls = "ok";
        const tl = transportLabel(net.transport);
        text = "🟢 연결됨" + (tl ? " · " + tl : "");
      } else if (net.status === "connecting") {
        cls = "wait";
        text = "🟡 연결 중…";
      } else if (net.status === "host-lost") {
        cls = "bad";
        text = net.autoReconnectTimer || net.autoReconnectActive ? "🟠 다시 연결 중…" : "🔴 호스트 연결 끊김";
      }
    }
    if (!text) {
      connBadgeEl.className = "conn-badge hidden";
      connBadgeEl.textContent = "";
      connBadgeEl.title = "";
    } else {
      connBadgeEl.className = "conn-badge " + cls;
      connBadgeEl.textContent = text;
      connBadgeEl.title =
        net && net.transport === "relay"
          ? "안전 릴레이(WSS)로 연결되어 있어요"
          : net && net.transport === "p2p"
          ? "P2P(WebRTC)로 직접 연결되어 있어요"
          : net && net.transport === "both"
          ? "P2P와 안전 릴레이가 모두 준비되어 있어요"
          : "";
    }
  }

  function renderConnecting() {
    const net = state.net;
    appEl.appendChild(
      el("section", { class: "sheet" }, [
        el("div", { class: "connecting-box" }, [
          el("div", { class: "spinner", "aria-hidden": "true" }),
          el("h2", { class: "sheet-title", style: "margin:0;", text: state.connectingMsg || "연결 중…" }),
          state.connectingCode ? el("span", { class: "code-pill", text: state.connectingCode }) : null,
          el("p", { class: "muted", style: "margin:0;", text: "잠시만 기다려 주세요. P2P가 안 되면 자동으로 안전 릴레이로 연결돼요." }),
        ]),
        diagStepsEl(net && net.steps),
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-block",
          text: "취소하고 돌아가기",
          on: {
            click: function () {
              sfxTap();
              goHome();
            },
          },
        }),
      ])
    );
  }

  function renderLost() {
    const net = state.net || {};
    const r = state.room;
    const code = net.code || (r && r.code) || "";
    const autoText = net.autoReconnectTimer
      ? "자동으로 다시 연결하는 중… (" + (net.autoReconnectCount || 1) + "/" + GUEST_AUTO_RECONNECT_MAX + ")"
      : net.noAutoReconnect
      ? "호스트가 방을 닫았어요."
      : net.autoReconnectCount >= GUEST_AUTO_RECONNECT_MAX
      ? "자동 재연결을 모두 시도했어요. 아래 [🔄 다시 연결]을 눌러 주세요."
      : "";
    appEl.appendChild(
      el("section", { class: "sheet" }, [
        el("div", { class: "connecting-box" }, [
          el("div", { class: "lost-icon", text: "🔴" }),
          el("h2", { class: "sheet-title", style: "margin:0;", text: "호스트 연결 끊김" }),
          el("p", { class: "muted", style: "margin:0;", text: net.lostMessage || "호스트와의 연결이 끊겼어요." }),
          autoText ? el("p", { class: "muted", style: "margin:0;", text: autoText }) : null,
          code ? el("span", { class: "code-pill", text: code }) : null,
        ]),
        diagStepsEl(net.steps),
        el("ul", { class: "lost-list" }, [
          el("li", { text: "호스트(방을 만든 사람)가 화면을 닫거나 인터넷이 끊기면 방이 사라져요." }),
          el("li", { text: "호스트가 다시 방을 열었다면 [🔄 다시 연결]로 같은 방에 들어갈 수 있어요." }),
          el("li", { text: "아니면 로비에서 새 방을 만들거나, 가족에게 받은 링크로 다시 들어가면 돼요." }),
        ]),
        el("div", { class: "row-stretch", style: "margin-top:14px;" }, [
          el("button", {
            type: "button",
            class: "btn btn-ghost",
            text: "🏠 로비로",
            on: {
              click: function () {
                sfxTap();
                leaveGuestRoom();
              },
            },
          }),
          el("button", {
            type: "button",
            class: "btn btn-primary",
            text: "🔄 다시 연결",
            on: {
              click: function () {
                sfxTap();
                if (code) guestConnect(code, { reconnect: true });
                else leaveGuestRoom();
              },
            },
          }),
        ]),
      ])
    );
  }

  function renderLobby() {
    const webviewHint = inAppBrowserHint();
    if (webviewHint) appEl.appendChild(webviewHint);
    // 초대 링크로 들어온 경우
    if (state.inviteCode) {
      const code = state.inviteCode;
      appEl.appendChild(
        el("section", { class: "sheet" }, [
          el("h2", { class: "sheet-title" }, [
            el("span", { text: "🎉 빙고방 초대가 왔어요!" }),
            el("span", { class: "code-pill", text: code }),
          ]),
          el("p", {
            class: "muted",
            style: "margin:0;",
            text: "아래에서 내 이름을 고르고 들어가면 바로 함께 놀 수 있어요. (최대 4명)",
          }),
          el("div", { class: "spacer" }),
          el("button", {
            type: "button",
            class: "btn btn-primary btn-block",
            text: "방 " + code + "에 들어가기 →",
            on: {
              click: function () {
                sfxTap();
                guestConnect(code);
              },
            },
          }),
        ])
      );
    }

    const profileSheet = el("section", { class: "sheet" }, [
      el("h2", { class: "sheet-title", text: "나는 누구?" }),
      el(
        "div",
        { class: "preset-row" },
        PRESET_PROFILES.map(function (p) {
          const active = state.profile.name === p.name;
          return el("button", {
            type: "button",
            class: "chip" + (active ? " active" : ""),
            text: p.emoji + " " + p.name,
            on: {
              click: function () {
                sfxTap();
                state.profile.name = p.name;
                state.profile.emoji = p.emoji;
                saveProfile();
                render();
              },
            },
          });
        })
      ),
      el("div", { class: "row" }, [
        el("input", {
          class: "input",
          style: "flex:1;",
          type: "text",
          maxlength: "16",
          placeholder: "직접 이름 쓰기 (예: 별이)",
          value: state.profile.name || "",
          on: {
            input: function (e) {
              state.profile.name = e.target.value;
              saveProfile();
            },
          },
        }),
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-sm",
          text: state.profile.emoji || "⭐",
          title: "이모지 바꾸기",
          on: {
            click: function () {
              sfxTap();
              const idx = EMOJI_CHOICES.indexOf(state.profile.emoji);
              state.profile.emoji = EMOJI_CHOICES[(idx + 1) % EMOJI_CHOICES.length];
              saveProfile();
              render();
            },
          },
        }),
      ]),
    ]);

    const joinInput = el("input", {
      class: "input",
      type: "text",
      inputmode: "numeric",
      maxlength: "4",
      placeholder: "4자리",
      "aria-label": "방 코드 4자리",
    });

    const actionSheet = el("section", { class: "sheet" }, [
      el("button", {
        type: "button",
        class: "btn btn-primary btn-block",
        text: "🎲 새 빙고방 만들기",
        on: {
          click: function () {
            sfxTap();
            if (!ensureProfile()) return;
            initCreateDefaults("animals", 3);
            state.view = "create";
            render();
          },
        },
      }),
      el("div", { class: "spacer" }),
      el("div", { class: "muted", style: "margin:8px 0 6px;", text: "방 코드로 들어가기" }),
      el("div", { class: "join-bar" }, [
        joinInput,
        el("button", {
          type: "button",
          class: "btn btn-amber",
          style: "flex:1;",
          text: "들어가기",
          on: {
            click: function () {
              sfxTap();
              const code = joinInput.value.trim();
              if (!code) return showToast("방 코드를 입력해 주세요.");
              guestConnect(code);
            },
          },
        }),
      ]),
    ]);

    appEl.appendChild(profileSheet);
    appEl.appendChild(actionSheet);

    const recent = loadRecent();
    if (recent.length) {
      appEl.appendChild(
        el("section", { class: "sheet" }, [
          el("h2", { class: "sheet-title", text: "최근에 들어간 빙고방" }),
          el(
            "div",
            { class: "room-list" },
            recent.map(function (rm) {
              return el(
                "button",
                {
                  type: "button",
                  class: "room-item",
                  on: {
                    click: function () {
                      sfxTap();
                      guestConnect(rm.code);
                    },
                  },
                },
                [
                  el("div", {}, [
                    el("div", { class: "room-item-title", text: rm.title || "빙고방 " + rm.code }),
                    el("div", {
                      class: "room-item-meta",
                      text:
                        rm.size + "×" + rm.size + " · 목표 " + rm.goal_lines + "줄 · " + timeAgo(rm.at),
                    }),
                  ]),
                  el("span", { class: "code-pill", text: rm.code }),
                ]
              );
            })
          ),
        ])
      );
    }

    appEl.appendChild(
      el("p", {
        class: "muted",
        style: "text-align:center; color:rgba(255,249,238,0.85); margin:4px 8px;",
        text: "가족끼리 최대 4명까지 함께해요. 방을 만든 사람(호스트)이 화면을 켜 두어야 게임이 이어져요!",
      })
    );
  }

  function initCreateDefaults(themeId, size) {
    if (!isValidBoardSize(size)) size = 3;
    state.cSize = size;
    state.cGoal = defaultGoalFor(size);
    state.cTheme = themeId;
    const t = themeById(themeId);
    const needed = size * size;
    state.cPicked = t ? shuffleArray(t.words).slice(0, needed) : [];
    state.cCustom = "";
  }

  function getCreateWordsPool() {
    if (state.cTheme === "custom") return [];
    const t = themeById(state.cTheme);
    return t ? t.words : [];
  }

  function renderCreate() {
    const needed = state.cSize * state.cSize;
    const pool = getCreateWordsPool();

    const sizeRow = el(
      "div",
      { class: "row" },
      BOARD_SIZES.map(function (sz) {
        return el("button", {
          type: "button",
          class: "chip" + (state.cSize === sz ? " active" : ""),
          text: boardSizeLabel(sz),
          on: {
            click: function () {
              sfxTap();
              state.cSize = sz;
              state.cGoal = defaultGoalFor(sz);
              const n = sz * sz;
              if (state.cPicked.length > n) {
                state.cPicked = state.cPicked.slice(0, n);
              } else if (state.cPicked.length < n && pool.length) {
                const remain = shuffleArray(
                  pool.filter(function (w) { return state.cPicked.indexOf(w) === -1; })
                );
                state.cPicked = state.cPicked.concat(remain.slice(0, n - state.cPicked.length));
              }
              render();
            },
          },
        });
      })
    );

    const goalRow = el(
      "div",
      { class: "row" },
      goalOptionsFor(state.cSize).map(function (g) {
        return el("button", {
          type: "button",
          class: "chip" + (state.cGoal === g ? " active" : ""),
          text: g + "줄 빙고",
          on: {
            click: function () {
              sfxTap();
              state.cGoal = Math.max(1, Math.min(g, maxGoalFor(state.cSize)));
              render();
            },
          },
        });
      })
    );

    const themeTabs = THEMES.concat([{ id: "custom", label: "직접 입력", emoji: "✏️" }]);
    const themeRow = el(
      "div",
      { class: "row" },
      themeTabs.map(function (t) {
        return el("button", {
          type: "button",
          class: "chip" + (state.cTheme === t.id ? " selected" : ""),
          text: t.emoji + " " + t.label,
          on: {
            click: function () {
              sfxTap();
              state.cTheme = t.id;
              if (t.id === "custom") {
                state.cPicked = [];
              } else {
                state.cPicked = shuffleArray(t.words).slice(0, needed);
              }
              render();
            },
          },
        });
      })
    );

    const themeDef = themeById(state.cTheme);
    let shortageNotice = null;
    if (state.cTheme !== "custom" && themeDef && pool.length < needed) {
      const lack = needed - pool.length;
      const switchTheme = function (id) {
        sfxTap();
        const tt = themeById(id);
        if (!tt) return;
        state.cTheme = id;
        state.cPicked = shuffleArray(tt.words).slice(0, needed);
        render();
      };
      shortageNotice = el("div", { class: "notice-warn" }, [
        el("p", {
          class: "notice-warn-text",
          text:
            "「" + themeDef.label + "」 낱말은 " + pool.length + "개라서 " +
            state.cSize + "×" + state.cSize + " (" + needed + "칸)에는 " + lack +
            "개가 더 필요해요. 아래 ‘직접 추가’로 낱말을 더 담거나, 다른 주제를 골라 주세요.",
        }),
        el("div", { class: "row", style: "margin-top:6px;" }, [
          el("button", {
            type: "button",
            class: "chip chip-sm",
            text: "🎁 전체 섞기 (" + ALL_WORDS.length + "개)로 바꾸기",
            on: {
              click: function () { switchTheme("all"); },
            },
          }),
          el("button", {
            type: "button",
            class: "chip chip-sm",
            text: "💯 숫자 (1~100)로 바꾸기",
            on: {
              click: function () { switchTheme("numbers100"); },
            },
          }),
        ]),
      ]);
    } else if (state.cTheme !== "custom" && pool.length >= needed && state.cPicked.length < needed) {
      shortageNotice = el("p", {
        class: "muted",
        style: "margin:0 2px 10px;",
        text: "낱말을 " + (needed - state.cPicked.length) + "개 더 고르거나 [🎲 랜덤 다시 뽑기]를 눌러 주세요.",
      });
    }

    const pickCountBadge = el("span", {
      class: "badge " + (state.cPicked.length === needed ? "badge-mint" : "badge-amber"),
      text: "선택 " + state.cPicked.length + " / " + needed,
    });

    const wordsSheetChildren = [
      el("h2", { class: "sheet-title" }, [
        el("span", { text: "들어갈 낱말 고르기" }),
        pickCountBadge,
      ]),
    ];
    if (shortageNotice) wordsSheetChildren.push(shortageNotice);

    if (pool.length) {
      wordsSheetChildren.push(
        el("div", { class: "row", style: "margin-bottom:6px;" }, [
          el("button", {
            type: "button",
            class: "btn btn-ghost btn-sm",
            text: "🎲 랜덤 다시 뽑기",
            on: {
              click: function () {
                sfxTap();
                state.cPicked = shuffleArray(pool).slice(0, needed);
                render();
              },
            },
          }),
          el("button", {
            type: "button",
            class: "btn btn-ghost btn-sm",
            text: "전체 해제",
            on: {
              click: function () {
                sfxTap();
                state.cPicked = [];
                render();
              },
            },
          }),
        ])
      );

      const poolEl = el(
        "div",
        { class: "word-pool" },
        pool.map(function (w) {
          const picked = state.cPicked.indexOf(w) !== -1;
          return el(
            "button",
            {
              type: "button",
              class: "word-chip" + (picked ? " picked" : ""),
              title: wordLabel(w),
              "aria-label": wordLabel(w),
              on: {
                click: function () {
                  sfxTap();
                  speakEnglish(w);
                  const idx = state.cPicked.indexOf(w);
                  if (idx !== -1) {
                    state.cPicked.splice(idx, 1);
                  } else {
                    if (state.cPicked.length >= needed) {
                      showToast("이미 " + needed + "개를 다 골랐어요! 하나를 빼고 골라 주세요.");
                      return;
                    }
                    state.cPicked.push(w);
                  }
                  render();
                },
              },
            },
            renderWordChipContent(w)
          );
        })
      );
      wordsSheetChildren.push(poolEl);
    }

    const customInput = el("textarea", {
      class: "textarea",
      style: "margin-top:12px;",
      placeholder: "직접 추가할 낱말을 쉼표(,)나 줄바꿈으로 써 주세요\n예: 공룡, 로봇, 젤리, 아이스크림",
      value: state.cCustom || "",
      on: {
        input: function (e) {
          state.cCustom = e.target.value;
        },
      },
    });

    const addCustomBtn = el("button", {
      type: "button",
      class: "btn btn-amber btn-sm",
      style: "margin-top:8px;",
      text: "+ 입력한 낱말 담기",
      on: {
        click: function () {
          sfxTap();
          const raw = (state.cCustom || "")
            .split(/[,\n]+/)
            .map(sanitizeWord)
            .filter(Boolean);
          if (!raw.length) return showToast("추가할 낱말을 써 주세요.");
          let added = 0;
          raw.forEach(function (w) {
            if (state.cPicked.length < needed && state.cPicked.indexOf(w) === -1) {
              state.cPicked.push(w);
              added++;
            }
          });
          state.cCustom = "";
          if (added) showToast(added + "개 추가했어요!");
          else showToast("더 넣을 자리가 없거나 이미 담긴 낱말이에요.");
          render();
        },
      },
    });

    wordsSheetChildren.push(customInput);
    wordsSheetChildren.push(addCustomBtn);

    if (state.cTheme === "custom" && state.cPicked.length) {
      wordsSheetChildren.push(
        el(
          "div",
          { class: "word-pool", style: "margin-top:10px;" },
          state.cPicked.map(function (w, idx) {
            return el(
              "button",
              {
                type: "button",
                class: "word-chip picked",
                title: wordLabel(w),
                "aria-label": wordLabel(w),
                on: {
                  click: function () {
                    sfxTap();
                    speakEnglish(w);
                    state.cPicked.splice(idx, 1);
                    render();
                  },
                },
              },
              renderWordChipContent(w, " ×")
            );
          })
        )
      );
    }

    const createBtn = el("button", {
      type: "button",
      class: "btn btn-primary btn-block",
      text:
        state.cPicked.length === needed
          ? "🎉 이 낱말로 빙고방 열기!"
          : state.cTheme !== "custom" && themeDef && pool.length < needed
            ? "낱말이 " + (needed - pool.length) + "개 부족해요 · 아래에서 더 담아 주세요"
            : "낱말을 " + (needed - state.cPicked.length) + "개 더 골라 주세요",
      disabled: state.cPicked.length !== needed,
      on: {
        click: function () {
          sfxTap();
          if (!ensureProfile()) return;
          const size = state.cSize;
          const words = state.cPicked.map(sanitizeWord).filter(Boolean);
          const uniq = [];
          words.forEach(function (w) {
            if (uniq.indexOf(w) === -1) uniq.push(w);
          });
          if (uniq.length !== size * size) {
            showToast(size + "×" + size + " 빙고는 낱말이 정확히 " + size * size + "개 필요해요.");
            return;
          }
          const maxLines = size * 2 + 2;
          const goal = Math.max(1, Math.min(state.cGoal, maxLines));
          hostOpenRoom({
            size: size,
            goal_lines: goal,
            theme: state.cTheme,
            title: "",
            words: uniq,
            player_name: state.profile.name.trim(),
            player_emoji: state.profile.emoji || "⭐",
          });
        },
      },
    });

    appEl.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "판 크기 & 목표" }),
        sizeRow,
        el("div", { class: "spacer" }),
        goalRow,
        el("p", {
          class: "muted",
          style: "margin:8px 2px 0;",
          text:
            state.cSize + "×" + state.cSize + " 판은 가로·세로·대각선까지 최대 " +
            (state.cSize * 2 + 2) + "줄이에요. 목표는 1~" + maxGoalFor(state.cSize) +
            "줄에서 고를 수 있어요.",
        }),
        el("div", { class: "spacer" }),
        el("h2", { class: "sheet-title", style: "margin-top:10px;", text: "주제 고르기" }),
        themeRow,
        el("p", {
          class: "muted",
          style: "margin:10px 2px 0;",
          text: "방을 열면 초대 링크가 생겨요. 가족은 링크를 눌러 최대 4명까지 들어올 수 있어요!",
        }),
      ])
    );

    appEl.appendChild(el("section", { class: "sheet" }, wordsSheetChildren));
    appEl.appendChild(
      el("div", { class: "row-stretch" }, [
        el("button", {
          type: "button",
          class: "btn btn-ghost",
          style: "max-width:110px; flex:0 0 110px;",
          text: "취소",
          on: {
            click: function () {
              sfxTap();
              state.view = "lobby";
              render();
            },
          },
        }),
        createBtn,
      ])
    );
  }

  function renderRoom() {
    const r = state.room;
    if (!r) return;

    const playersStrip = el(
      "div",
      { class: "players-strip" },
      r.players.map(function (p) {
        let cls = "player-pill";
        let status = "";
        if (r.phase === "arranging") {
          if (p.ready) {
            cls += " ready";
            status = " ✓";
          } else {
            status = " " + p.filled_count + "/" + r.size * r.size;
          }
        } else if (r.phase === "playing") {
          if (r.current_turn_id === p.id) cls += " turn";
          status = " " + p.lines + "줄";
        } else if (r.phase === "finished") {
          if (p.is_winner) {
            cls += " winner";
            status = " 🏆";
          } else {
            status = " " + p.lines + "줄";
          }
        }
        if (p.connected === false) {
          cls += " off";
          status += " (끊김)";
        }
        return el("span", { class: cls, text: p.emoji + " " + p.name + status });
      })
    );

    const headerKids = [
      el("div", { class: "sheet-title" }, [
        el("span", { text: r.title + " · " + r.goal_lines + "줄 승리" }),
        el("span", { class: "code-pill", text: r.code }),
      ]),
      playersStrip,
    ];
    if (r.last_event && r.last_event.text) {
      headerKids.push(el("p", { class: "room-event", text: r.last_event.text }));
    }
    appEl.appendChild(el("section", { class: "sheet" }, headerKids));

    if (r.is_host && r.phase === "arranging") {
      appEl.appendChild(renderInviteSheet(r));
    }

    if (!r.me) {
      appEl.appendChild(
        el("section", { class: "sheet" }, [
          el("p", { class: "muted", text: "이 방의 참가자 정보를 찾을 수 없어요. 로비로 돌아가 다시 들어와 주세요." }),
        ])
      );
      return;
    }

    if (r.phase === "arranging") renderArranging(r);
    else if (r.phase === "playing") renderPlaying(r);
    else if (r.phase === "finished") renderFinished(r);
  }

  function renderInviteSheet(r) {
    const url = buildInviteUrl(r.code);
    const full = r.players.length >= MAX_PLAYERS;
    const kids = [
      el("h2", { class: "sheet-title" }, [
        el("span", { text: "가족 초대하기" }),
        el("span", {
          class: "badge " + (full ? "badge-stamp" : "badge-mint"),
          text: r.players.length + " / " + MAX_PLAYERS + "명",
        }),
      ]),
    ];

    if (full) {
      kids.push(el("p", { class: "muted", style: "margin:0;", text: "4명이 가득 찼어요! 이 방에는 더 이상 들어올 수 없어요." }));
      return el("section", { class: "sheet invite-sheet" }, kids);
    }

    kids.push(el("div", { class: "invite-link", text: url }));
    const btns = [
      el("button", {
        type: "button",
        class: "btn btn-amber btn-sm",
        text: "🔗 초대 링크 복사",
        on: {
          click: async function () {
            sfxTap();
            const ok = await copyText(url);
            showToast(
              ok
                ? "초대 링크를 복사했어요! 가족에게 보내 주세요."
                : "복사가 안 됐어요. 링크를 길게 눌러 복사해 주세요."
            );
          },
        },
      }),
    ];
    if (typeof navigator.share === "function") {
      btns.push(
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-sm",
          text: "📤 공유",
          on: {
            click: async function () {
              sfxTap();
              try {
                await navigator.share({
                  title: "우리 가족 빙고",
                  text: "같이 빙고 놀아요! 방 코드 " + r.code + " (최대 4명)",
                  url: url,
                });
              } catch (e) {}
            },
          },
        })
      );
    }
    kids.push(el("div", { class: "row" }, btns));
    kids.push(
      el("p", {
        class: "muted",
        text:
          "링크를 누르면 방 코드(" + r.code + ")가 자동으로 채워져요. 코드를 직접 입력해도 들어올 수 있어요.",
      })
    );
    return el("section", { class: "sheet invite-sheet" }, kids);
  }

  function renderArranging(r) {
    const draft = state.draft;
    if (!draft) return;
    const needed = r.size * r.size;
    const boardWords = draft.board;

    const usedSet = new Set(boardWords.filter(Boolean));
    const remainingWords = r.words.filter(function (w) { return !usedSet.has(w); });
    const allFilled = usedSet.size === needed;
    const isReady = !!(r.me && r.me.ready);
    const allPlayersReady = r.players.every(function (p) { return p.filled_count === needed; });
    const hasEnoughPlayers = r.players.length >= MIN_PLAYERS;
    const canStart = hasEnoughPlayers && allPlayersReady;

    const guide = draft.selectedTrayWord
      ? "「" + draft.selectedTrayWord + "」 놓을 빈칸을 탭해요!"
      : draft.swapIndex !== null
        ? "자리를 바꿀 다른 칸을 탭해요!"
        : allFilled
          ? "다 채웠어요! 두 칸을 탭해 바꾸거나 [준비 완료]를 눌러요."
          : "아래 낱말을 탭하고 빈칸을 탭해 나만의 판을 만들어요!";

    const boardEl = el(
      "div",
      { class: "board size-" + r.size },
      boardWords.map(function (w, idx) {
        const cls =
          "cell" +
          (!w ? " empty" : "") +
          (draft.swapIndex === idx ? " swap-pick" : "");
        return el(
          "button",
          {
            type: "button",
            class: cls,
            title: w ? wordLabel(w) : "",
            "aria-label": w ? wordLabel(w) : "빈칸",
            on: {
              click: function () {
                sfxTap();
                if (isReady) {
                  showToast("바꾸려면 먼저 [준비 취소]를 눌러 주세요.");
                  return;
                }
                if (draft.selectedTrayWord) {
                  const placed = draft.selectedTrayWord;
                  boardWords[idx] = placed;
                  draft.selectedTrayWord = null;
                  speakEnglish(placed);
                  submitBoard(boardWords);
                  return;
                }
                if (draft.swapIndex !== null) {
                  if (draft.swapIndex === idx) {
                    draft.swapIndex = null;
                    render();
                  } else {
                    const tappedWord = boardWords[idx] || boardWords[draft.swapIndex];
                    const tmp = boardWords[draft.swapIndex];
                    boardWords[draft.swapIndex] = boardWords[idx];
                    boardWords[idx] = tmp;
                    draft.swapIndex = null;
                    if (tappedWord) speakEnglish(tappedWord);
                    submitBoard(boardWords);
                  }
                  return;
                }
                if (boardWords[idx]) {
                  draft.swapIndex = idx;
                  speakEnglish(boardWords[idx]);
                  render();
                } else if (remainingWords.length) {
                  const placed = remainingWords[0];
                  boardWords[idx] = placed;
                  speakEnglish(placed);
                  submitBoard(boardWords);
                }
              },
            },
          },
          renderCellContent(w)
        );
      })
    );

    const trayEl = el(
      "div",
      { class: "word-pool", style: "margin-top:12px;" },
      remainingWords.map(function (w) {
        const sel = draft.selectedTrayWord === w;
        return el(
          "button",
          {
            type: "button",
            class: "word-chip" + (sel ? " tray-selected" : ""),
            title: wordLabel(w),
            "aria-label": wordLabel(w),
            on: {
              click: function () {
                sfxTap();
                speakEnglish(w);
                draft.swapIndex = null;
                draft.selectedTrayWord = sel ? null : w;
                render();
              },
            },
          },
          renderWordChipContent(w)
        );
      })
    );

    const buttons = [];
    if (!isReady) {
      buttons.push(
        el("button", {
          type: "button",
          class: "btn btn-amber btn-sm",
          text: "🎲 자동 섞기",
          on: {
            click: function () {
              sfxTap();
              draft.selectedTrayWord = null;
              draft.swapIndex = null;
              submitBoard(shuffleArray(r.words));
            },
          },
        })
      );
      buttons.push(
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-sm",
          text: "비우기",
          on: {
            click: function () {
              sfxTap();
              draft.selectedTrayWord = null;
              draft.swapIndex = null;
              submitBoard(new Array(needed).fill(""));
            },
          },
        })
      );
    }

    const readyBtn = el("button", {
      type: "button",
      class: "btn " + (isReady ? "btn-ghost" : "btn-mint") + " btn-block",
      text: isReady ? "준비 취소하기" : "✓ 배치 끝! 준비 완료",
      disabled: !isReady && !allFilled,
      on: {
        click: function () {
          sfxStamp();
          submitToggleReady();
        },
      },
    });

    const sheetKids = [
      el("div", { class: "event-banner", style: "margin-bottom:12px;", text: guide }),
      boardScroller(boardEl, r.size),
      el("div", { class: "spacer" }),
      el("div", { class: "row", style: "justify-content:center; margin-top:10px;" }, buttons),
    ];

    if (remainingWords.length) {
      sheetKids.push(
        el("div", {
          class: "muted",
          style: "margin-top:12px;",
          text: "남은 낱말 (" + remainingWords.length + "개)",
        })
      );
      sheetKids.push(trayEl);
    }

    sheetKids.push(el("div", { class: "spacer" }));
    sheetKids.push(readyBtn);

    if (r.is_host) {
      const startLabel = !hasEnoughPlayers
        ? "최소 2명 이상 들어오면 시작할 수 있어요 (현재 " + r.players.length + "명)"
        : allPlayersReady
          ? "🎉 모두 준비됐어요! 게임 시작!"
          : "모든 참가자가 판을 채우면 시작할 수 있어요";
      const startBtn = el("button", {
        type: "button",
        class: "btn btn-primary btn-block",
        style: "margin-top:10px;",
        text: startLabel,
        disabled: !canStart,
        on: {
          click: function () {
            sfxBingo();
            submitStart();
          },
        },
      });
      sheetKids.push(startBtn);
    } else {
      sheetKids.push(
        el("p", {
          class: "muted",
          style: "text-align:center; margin-top:10px;",
          text: "방을 만든 사람이 시작을 누르면 게임이 시작돼요!",
        })
      );
    }

    appEl.appendChild(el("section", { class: "sheet" }, sheetKids));
  }

  function renderPlaying(r) {
    const me = r.me;
    if (!me) return;

    const calledSet = new Set(r.called || []);
    const markSet = new Set(me.marks || []);
    const lineCellSet = new Set();
    (me.line_cells || []).forEach(function (ln) {
      (ln.cells || []).forEach(function (i) { lineCellSet.add(i); });
    });

    const turnPlayer = r.players.find(function (p) { return p.id === r.current_turn_id; });
    const turnText = r.is_my_turn
      ? "내 차례! 판에서 낱말을 하나 탭해 불러 주세요 👆"
      : turnPlayer
        ? turnPlayer.emoji + " " + turnPlayer.name + "님이 고르는 중이에요..."
        : "진행 중";

    const latestWord = r.called && r.called.length ? r.called[r.called.length - 1] : null;
    let bannerClass = "event-banner";
    if (r.is_my_turn) bannerClass += " my-turn";
    const bannerKids = [];
    if (latestWord && !r.is_my_turn) {
      bannerClass += " callout";
      const parts = getWordChipParts(latestWord);
      bannerKids.push(el("span", { class: "callout-label", text: "방금 부른 낱말: 「" + parts.main + "」" }));
      if (parts.sub) bannerKids.push(el("span", { class: "callout-en", text: parts.sub }));
    } else if (r.is_my_turn) {
      bannerKids.push(el("span", { class: "callout-label", text: turnText }));
      if (latestWord) {
        const parts = getWordChipParts(latestWord);
        bannerKids.push(el("span", {
          class: "callout-sub",
          text: "방금 부른 낱말: 「" + parts.main + "」" + (parts.sub ? " · " + parts.sub : ""),
        }));
      }
    } else {
      bannerKids.push(el("span", { class: "callout-label", text: turnText }));
    }
    const banner = el("div", { class: bannerClass, title: latestWord ? wordLabel(latestWord) : "" }, bannerKids);

    const boardEl = el(
      "div",
      { class: "board size-" + r.size },
      (me.board || []).map(function (w, idx) {
        const isCalled = calledSet.has(w);
        const isMarked = markSet.has(w);
        const inLine = lineCellSet.has(idx);
        let cls = "cell";
        if (isMarked) cls += " stamped";
        if (inLine) cls += " in-line";
        else if (isCalled && !isMarked && state.hintCalled) cls += " hint-called";

        const kids = renderCellContent(w);
        if (isMarked) kids.push(el("span", { class: "cell-stamp-mark", text: inLine ? "⭐" : "●" }));

        return el(
          "button",
          {
            type: "button",
            class: cls,
            title: wordLabel(w),
            "aria-label": wordLabel(w),
            on: {
              click: function () {
                if (isMarked) return;
                if (isCalled) {
                  sfxStamp();
                  speakEnglish(w);
                  submitMarkWord(w);
                  return;
                }
                if (r.is_my_turn) {
                  sfxStamp();
                  speakEnglish(w);
                  submitCallWord(w);
                } else {
                  playTone(190, 0.08, "sawtooth", 0.06);
                  showToast(
                    turnPlayer ? "지금은 " + turnPlayer.name + "님 차례예요!" : "아직 내 차례가 아니에요."
                  );
                }
              },
            },
          },
          kids
        );
      })
    );

    const unStampedCount = (me.board || []).filter(function (w) {
      return calledSet.has(w) && !markSet.has(w);
    }).length;

    const kids = [
      banner,
      unStampedCount > 0
        ? el("div", {
            class: "muted",
            style: "text-align:center; margin-top:8px; color:var(--stamp); font-weight:700;",
            text: "아직 도장 안 찍은 불린 낱말이 " + unStampedCount + "개 있어요! 탭해서 도장 쾅!",
          })
        : el("div", {
            class: "muted",
            style: "text-align:center; margin-top:8px;",
            text: "내 빙고: " + me.lines + "줄 / 목표 " + r.goal_lines + "줄",
          }),
      el("div", { class: "spacer" }),
      boardScroller(boardEl, r.size),
      el("div", { class: "row", style: "justify-content:center; margin-top:12px;" }, [
        el("button", {
          type: "button",
          class: "chip" + (state.hintCalled ? " active" : ""),
          text: state.hintCalled ? "💡 힌트 켜짐" : "💡 힌트 꺼짐",
          on: {
            click: function () {
              sfxTap();
              state.hintCalled = !state.hintCalled;
              render();
            },
          },
        }),
      ]),
    ];

    appEl.appendChild(el("section", { class: "sheet" }, kids));

    if (r.called && r.called.length) {
      appEl.appendChild(
        el("section", { class: "sheet" }, [
          el("h2", {
            class: "sheet-title",
            text: "부른 낱말 (" + r.called.length + "/" + r.words.length + ")",
          }),
          el(
            "div",
            { class: "called-strip" },
            r.called
              .slice()
              .reverse()
              .map(function (w, i) {
                const parts = getWordChipParts(w);
                return el(
                  "span",
                  { class: "called-tag" + (i === 0 ? " latest" : ""), title: wordLabel(w) },
                  [
                    el("span", { class: "called-main", text: parts.main }),
                    parts.sub ? el("span", { class: "called-en", text: parts.sub }) : null,
                  ]
                );
              })
          ),
        ])
      );
    }
  }

  function renderFinished(r) {
    const winnersText = (r.winners || [])
      .map(function (w) { return w.emoji + " " + w.name + " (" + w.lines + "줄)"; })
      .join(", ");

    const grid = el(
      "div",
      { class: "boards-grid" },
      r.players.map(function (p) {
        const mset = new Set(p.marks || []);
        const lset = new Set();
        (p.line_cells || []).forEach(function (ln) {
          (ln.cells || []).forEach(function (i) { lset.add(i); });
        });
        const bEl = el(
          "div",
          { class: "board size-" + r.size },
          (p.board || []).map(function (w, idx) {
            let cls = "cell";
            if (mset.has(w)) cls += " stamped";
            if (lset.has(idx)) cls += " in-line";
            return el("div", { class: cls, title: wordLabel(w) }, renderCellContent(w));
          })
        );
        return el("div", { class: "mini-board-wrap" + (p.is_winner ? " winner" : "") }, [
          el("div", { class: "sheet-title", style: "font-size:17px; margin-bottom:8px;" }, [
            el("span", {
              text: (p.is_winner ? "🏆 " : "") + p.emoji + " " + p.name + (p.connected === false ? " (끊김)" : ""),
            }),
            el("span", {
              class: "badge " + (p.is_winner ? "badge-amber" : "badge-stamp"),
              text: p.lines + "줄",
            }),
          ]),
          boardScroller(bEl, r.size),
        ]);
      })
    );

    const actions = [];
    if (r.is_host) {
      actions.push(
        el("button", {
          type: "button",
          class: "btn btn-primary",
          text: "🔄 같은 낱말로 다시 하기",
          on: {
            click: function () {
              sfxTap();
              submitRematch();
            },
          },
        })
      );
      actions.push(
        el("button", {
          type: "button",
          class: "btn btn-amber",
          text: "🎲 새 주제로 새 방 만들기",
          on: {
            click: function () {
              sfxTap();
              const size = r.size;
              closeHostRoom("호스트가 새 방을 만들기 위해 이 방을 닫았어요. 수고했어요!");
              resetRoomLocal();
              initCreateDefaults(size >= 7 ? "numbers100" : "fruits", size);
              state.view = "create";
              render();
            },
          },
        })
      );
    } else {
      actions.push(
        el("button", {
          type: "button",
          class: "btn btn-ghost btn-block",
          text: "🏠 로비로 돌아가기",
          on: {
            click: function () {
              sfxTap();
              leaveGuestRoom();
            },
          },
        })
      );
    }

    appEl.appendChild(
      el("section", { class: "sheet" }, [
        el("div", {
          class: "event-banner win",
          text: winnersText ? "🎊 우승: " + winnersText + "!" : "게임 끝!",
        }),
        el("div", { class: "spacer" }),
        el("div", { class: "row-stretch", style: "margin-top:8px; flex-wrap:wrap;" }, actions),
      ])
    );

    appEl.appendChild(
      el("section", { class: "sheet" }, [
        el("h2", { class: "sheet-title", text: "모두의 빙고판 구경하기" }),
        grid,
      ])
    );
  }

  // ========================================================================
  //  NAVIGATION HELPERS
  // ========================================================================
  function resetRoomLocal() {
    state.room = null;
    state.draft = null;
    state.myId = null;
    state.lastLineCount = 0;
    state.lastEventText = "";
    lastAppliedRoomId = "";
  }

  function leaveGuestRoom() {
    if (state.net && state.net.role === "guest") {
      state.net.leaving = true;
      try { if (state.net.conn) state.net.conn.close(); } catch (e) {}
    }
    cleanupNet();
    resetRoomLocal();
    state.view = "lobby";
    render();
    if (state.net === null && !state.room) showToast("방에서 나왔어요.");
  }

  function goHome() {
    sfxTap();
    if (state.view === "create" || state.view === "lobby") {
      state.view = "lobby";
      render();
      return;
    }
    if (state.view === "connecting") {
      if (state.net && state.net.role === "host") closeHostRoom(null);
      else cleanupNet();
      state.view = "lobby";
      resetRoomLocal();
      render();
      return;
    }
    if (state.view === "room") {
      if (isHostNow()) {
        closeHostRoom("호스트가 빙고방을 닫았어요.");
        resetRoomLocal();
        state.view = "lobby";
        render();
        showToast("빙고방을 닫았어요.");
      } else if (state.net && state.net.role === "guest" && state.net.status === "host-lost") {
        leaveGuestRoom();
      } else {
        leaveGuestRoom();
      }
    }
  }

  // ========================================================================
  //  INIT
  // ========================================================================
  function ensureProfile() {
    const nm = (state.profile.name || "").trim();
    if (!nm) {
      showToast("먼저 내 이름을 선택하거나 입력해 주세요!");
      return false;
    }
    state.profile.name = nm;
    saveProfile();
    return true;
  }

  btnSound.textContent = state.sound ? "🔊" : "🔇";
  btnSound.addEventListener("click", function () {
    state.sound = !state.sound;
    btnSound.textContent = state.sound ? "🔊" : "🔇";
    try {
      localStorage.setItem(LS_SOUND, state.sound ? "1" : "0");
    } catch (e) {}
    if (state.sound) sfxTap();
  });

  function syncVoiceButton() {
    if (!btnVoice) return;
    btnVoice.textContent = state.voice ? "🔊 영어" : "🔇 영어";
    btnVoice.setAttribute("aria-pressed", state.voice ? "true" : "false");
    btnVoice.classList.toggle("off", !state.voice);
  }
  syncVoiceButton();
  if (btnVoice) {
    btnVoice.addEventListener("click", function () {
      state.voice = !state.voice;
      syncVoiceButton();
      try {
        localStorage.setItem(LS_VOICE, state.voice ? "1" : "0");
      } catch (e) {}
      if (state.voice) {
        sfxTap();
        speakEnglish("Hello");
      } else {
        stopEnglishSpeech();
      }
    });
  }

  btnHome.addEventListener("click", goHome);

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
      try { net.conn.send({ t: "ping", ts: Date.now() }); } catch (e) {}
    }
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      resumeHostSignaling();
      onGuestBackOnline();
    }
  });
  window.addEventListener("pageshow", function () { resumeHostSignaling(); });
  window.addEventListener("online", function () {
    resumeHostSignaling();
    onGuestBackOnline();
  });
  window.addEventListener("offline", function () {
    const net = state.net;
    if (net && net.role === "guest" && net.status === "connected") noteGuestNetIssue();
  });

  let swReg = null;
  let swHadController = false;
  let swReloading = false;
  let swLastCheck = 0;

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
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
      setTimeout(function () { swReloading = false; }, 3000);
    });

    const doRegister = function () {
      navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then(function (reg) {
          swReg = reg;
          if (reg.waiting) {
            try { reg.waiting.postMessage({ type: "SKIP_WAITING" }); } catch (e) {}
          }
          reg.addEventListener("updatefound", function () {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener("statechange", function () {
              if (nw.state === "installed" && navigator.serviceWorker.controller) {
                try { nw.postMessage({ type: "SKIP_WAITING" }); } catch (e) {}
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
          console.warn("[bingo] service worker registration failed", err);
        });
    };
    if (document.readyState === "complete") doRegister();
    else window.addEventListener("load", doRegister);
  }

  function init() {
    state.profile = loadProfile();
    try {
      if (localStorage.getItem(LS_SOUND) === "0") state.sound = false;
      if (localStorage.getItem(LS_VOICE) === "0") state.voice = false;
    } catch (e) {}
    btnSound.textContent = state.sound ? "🔊" : "🔇";
    syncVoiceButton();
    try {
      const params = new URLSearchParams(location.search);
      const room = (params.get("room") || "").trim();
      if (/^\d{4}$/.test(room)) state.inviteCode = room;
    } catch (e) {}

    state.view = "lobby";
    render();
    registerServiceWorker();
  }

  // 검증(테스트)용으로 낱말 표기·영어 읽기 도우미를 살짝 열어 둔다.
  window.__bingoDebug = {
    getWordEnglish: getWordEnglish,
    getWordDisplay: getWordDisplay,
    getWordChipParts: getWordChipParts,
    numberToEnglish: numberToEnglish,
    speakEnglish: speakEnglish,
    getThemes: function () {
      return THEMES.map(function (t) { return { id: t.id, label: t.label, words: t.words.slice() }; });
    },
    getState: function () {
      const n = state.net;
      return {
        voice: state.voice,
        sound: state.sound,
        view: state.view,
        net: n
          ? {
              role: n.role,
              status: n.status,
              code: n.code,
              transport: n.transport || "",
              joined: !!n.joined,
              relayReady: !!n.relayReady,
              p2pReady: !!n.p2pReady,
              relayRounds: n.relayRounds || 0,
              autoReconnectCount: n.autoReconnectCount || 0,
              steps: (n.steps || []).map(function (s) { return { key: s.key, state: s.state, detail: s.detail }; }),
            }
          : null,
      };
    },
  };

  init();
})();
