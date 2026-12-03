// =========================================================
// 1. Firebase Initialization (Read-Only Client Mode)
// =========================================================
const firebaseConfig = {
  apiKey: "AIzaSyBR9cx11EjwDzoCshY_8_j-pBix_brYA50",
  authDomain: "ads-earning-26019.firebaseapp.com",
  databaseURL: "https://ads-earning-26019-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "ads-earning-26019",
  storageBucket: "ads-earning-26019.firebasestorage.app",
  messagingSenderId: "226920017119",
  appId: "1:226920017119:web:f9e5d2baac8cc86ab30d6a"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// =========================================================
// 2. Secure Backend API (Cloudflare Worker)
// =========================================================
const WORKER_URLS = [
  "https://security-domen-4cea.mh3755904.workers.dev"
];

async function callApi(endpoint, body = {}) {
  const urls = WORKER_URLS
    .map(u => String(u || "").trim().replace(/\/+$/, ""))
    .filter(u => /^https?:\/\//i.test(u));

  if (urls.length === 0) {
    throw new Error("Backend API URL is not configured.");
  }

  let lastError = null;

  for (let i = 0; i < urls.length; i++) {
    const baseUrl = urls[i];
    let res;

    try {
      res = await fetch(`${baseUrl}${endpoint}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Telegram-Init-Data": tg?.initData || ""
        },
        body: JSON.stringify(body)
      });
    } catch (networkErr) {
      lastError = new Error("Connection failed. Please check your internet and try again.");
      if (i < urls.length - 1) continue;
      throw lastError;
    }

    const data = await res.json().catch(() => ({}));

    if ((res.status === 429 || res.status >= 500) && i < urls.length - 1) {
      lastError = new Error(data.error || "Server busy.");
      continue;
    }

    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Server request failed. Please try again.");
    }

    return data;
  }

  throw lastError || new Error("Server request failed. Please try again.");
}

// =========================================================
// 3. Dynamic Configuration (Synced from Firebase `config`)
// =========================================================
const APP_NAME = "LuckyWheel TON";

const DEFAULT_SPIN_SEGMENTS = [
  { label: "0.001 TON",  type: "ton",  value: 0.001,  weight: 30, color: "#2563eb" },
  { label: "0.004 TON",  type: "ton",  value: 0.004,  weight: 10, color: "#7c3aed" },
  { label: "+2 Spins",   type: "spin", value: 2,      weight: 18, color: "#059669" },
  { label: "0.002 TON",  type: "ton",  value: 0.002,  weight: 22, color: "#0284c7" },
  { label: "0.008 TON",  type: "ton",  value: 0.008,  weight: 4,  color: "#d97706" },
  { label: "0.0005 TON", type: "ton",  value: 0.0005, weight: 11, color: "#334155" },
  { label: "0.015 TON",  type: "ton",  value: 0.015,  weight: 2,  color: "#db2777" },
  { label: "0.003 TON",  type: "ton",  value: 0.003,  weight: 3,  color: "#4f46e5" }
];

const DEFAULT_CONFIG = {
  botUsername: "",
  adsgramBlockId: "",
  adsgramTaskBlockId: "",
  monetagZoneId: "",
  adsterraDirectLink: "",
  adsterraBannerKey: "",
  telegramChannelUrl: "",
  payoutChannelUrl: "",
  supportUrl: "",
  tonConnectManifestUrl: "",
  noticeText: "Claim free daily check-in spins, play the Lucky Wheel to win TON rewards, and watch optional bonus ads for extra spins!",
  maintenanceMode: false,
  maintenanceMessage: "Scheduled maintenance is currently in progress. Please check back shortly.",
  welcomeSpins: 3,
  minWithdrawTon: 0.05,
  rewardSpins: {
    dailyBonus: 2,
    adsgram: 1,
    adsgramTask: 2,
    monetag: 1,
    adsterra: 1,
    tgChannel: 3,
    referBonus: 3
  },
  limits: {
    adsgram: 20,
    monetag: 25,
    adsterra: 15
  },
  customTasks: {},
  spinSegments: DEFAULT_SPIN_SEGMENTS
};

let CONFIG = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
let SPIN_SEGMENTS = [...DEFAULT_SPIN_SEGMENTS];
let isConfigLoaded = false;

// Clean browser/Telegram tab title from Unicode styling
if (document.title) {
  document.title = document.title.replace("𝗟𝗨𝗖𝗞𝗬𝗪𝗛𝗘𝗘𝗟 𝗧𝗢𝗡", APP_NAME);
}

// =========================================================
// 4. Telegram WebApp & User Verification
// =========================================================
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
  try {
    tg.setHeaderColor("#070c18");
    tg.setBackgroundColor("#070c18");
  } catch (e) {}
}

const tgUser = (tg && tg.initData && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id)
  ? tg.initDataUnsafe.user
  : null;

const USER_ID = tgUser ? String(tgUser.id) : null;
const userRef = USER_ID ? db.ref(`users/${USER_ID}`) : null;

let serverTimeOffset = 0;
db.ref(".info/serverTimeOffset").on("value", (snap) => {
  serverTimeOffset = snap.val() || 0;
});

function getServerNow() {
  return Date.now() + serverTimeOffset;
}

function getTodayUtcStr() {
  return new Date(getServerNow()).toISOString().slice(0, 10);
}

function roundTon(num) {
  return Math.round((Number(num || 0) + Number.EPSILON) * 10000) / 10000;
}

function hasNonLatinScript(str) {
  return /[\u0980-\u09FF]/.test(String(str || ""));
}

function sanitizeEnglishText(str, fallback) {
  const txt = String(str || "").trim();
  if (!txt || hasNonLatinScript(txt)) return fallback;
  return txt;
}

let userData = {
  id: USER_ID || "",
  name: tgUser ? ([tgUser.first_name, tgUser.last_name].filter(Boolean).join(" ") || "Telegram Player") : "",
  username: tgUser?.username || "",
  photoUrl: tgUser?.photo_url || "",
  spins: 0,
  tonBalance: 0,
  totalTonEarned: 0,
  totalSpins: 0,
  totalTasks: 0,
  referCount: 0,
  referredBy: null,
  isBanned: false,
  lastDailyClaim: 0,
  lastResetDate: "",
  dailyCounts: { adsgram: 0, monetag: 0, adsterra: 0 },
  completedSocial: {},
  tonAddress: "",
  walletType: "",
  spinHistory: {},
  withdrawHistory: {},
  referrals: {}
};

let isFirebaseLoaded = false;
let isSpinning = false;
let isWithdrawing = false;
let isAdsterraRunning = false;
let runningDynamicTasks = {};
let currentWheelDeg = 0;
let activeLeaderboardTab = "ton";
let cachedLeaderboardUsers = [];
let cachedPublicPayouts = [];
let firebaseRootTasks = [];
let cachedMergedTasks = [];
let adsgramController = null;
let loadedMonetagZone = "";
let loadedBannerKey = "";
let tonUsdPrice = 0;

let tonConnectInitialized = false;
let tonConnectUI = null;
let tonConnectRetryCount = 0;
let pendingTonWallet = undefined;
let hadConnectedTonWallet = false;
let isSyncingTonWallet = false;

// =========================================================
// 5. Realistic Audio Engine (Web Audio API — Zero External Files)
// =========================================================
let audioCtx = null;
let isSoundMuted = false;

try {
  isSoundMuted = localStorage.getItem("lw_sound_muted") === "1";
} catch (e) {}

function ensureAudioContext() {
  if (isSoundMuted) return null;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch (e) {
    return null;
  }
}

function playWheelTickSound() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(720, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.035);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.035);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.04);
  } catch (e) {}
}

function playWinChime() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch (e) {}
}

function toggleSoundMute() {
  haptic("light");
  isSoundMuted = !isSoundMuted;
  try {
    localStorage.setItem("lw_sound_muted", isSoundMuted ? "1" : "0");
  } catch (e) {}
  if (!isSoundMuted) ensureAudioContext();
  updateSoundToggleBtn();
  showToast(isSoundMuted ? "Sound muted" : "Sound enabled");
}

function updateSoundToggleBtn() {
  const btn = document.getElementById("soundToggleBtn");
  if (!btn) return;
  btn.innerHTML = isSoundMuted
    ? `${getUiIcon("volumeOff", 14)} <span>Muted</span>`
    : `${getUiIcon("volumeOn", 14)} <span>Sound</span>`;
}

// =========================================================
// 6. Live TON / USD Price Fetcher (Cached 5 Mins)
// =========================================================
async function fetchLiveTonPrice() {
  try {
    const cachedRaw = sessionStorage.getItem("spinton_ton_usd");
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached && cached.price > 0 && (Date.now() - cached.ts) < 5 * 60 * 1000) {
        tonUsdPrice = Number(cached.price);
        renderUsdEstimates();
        return;
      }
    }
  } catch (e) {}

  let fetchedPrice = 0;

  try {
    const res = await fetch("https://tonapi.io/v2/rates?tokens=ton&currencies=usd");
    if (res.ok) {
      const json = await res.json();
      fetchedPrice = Number(json?.rates?.TON?.prices?.USD || 0);
    }
  } catch (e) {}

  if (!fetchedPrice) {
    try {
      const res = await fetch("https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd");
      if (res.ok) {
        const json = await res.json();
        fetchedPrice = Number(json?.["the-open-network"]?.usd || 0);
      }
    } catch (e) {}
  }

  if (fetchedPrice > 0) {
    tonUsdPrice = fetchedPrice;
    try {
      sessionStorage.setItem("spinton_ton_usd", JSON.stringify({ price: fetchedPrice, ts: Date.now() }));
    } catch (e) {}
    renderUsdEstimates();
  }
}

function formatUsdEquivalent(tonAmount) {
  if (!tonUsdPrice || tonUsdPrice <= 0) return "";
  const usd = Number(tonAmount || 0) * tonUsdPrice;
  if (usd <= 0) return "≈ $0.00 USD";
  if (usd < 0.01) return `≈ $${usd.toFixed(4)} USD`;
  return `≈ $${usd.toFixed(2)} USD`;
}

function renderUsdEstimates() {
  if (!tonUsdPrice || tonUsdPrice <= 0) return;
  const ton = roundTon(userData.tonBalance);
  const usdText = formatUsdEquivalent(ton);

  const homeUsdEl = document.getElementById("homeTonUsd");
  if (homeUsdEl) homeUsdEl.innerText = usdText;

  const spinUsdEl = document.getElementById("spinPageTonUsd");
  if (spinUsdEl) spinUsdEl.innerText = usdText;

  const wdUsdEl = document.getElementById("withdrawTonUsd");
  if (wdUsdEl) wdUsdEl.innerText = usdText;
}

// =========================================================
// 7. Modern Luminous UI Styles, Entry Loader & Win Modal
// =========================================================
const loaderStartTime = Date.now();
let loaderHideScheduled = false;

function isInternalNavigation() {
  try {
    if (sessionStorage.getItem("spinton_entered") === "1") return true;
  } catch (e) {}
  try {
    if (document.referrer && new URL(document.referrer).origin === window.location.origin) {
      return true;
    }
  } catch (e) {}
  return false;
}

function markAppEntered() {
  try {
    sessionStorage.setItem("spinton_entered", "1");
  } catch (e) {}
}

function saveUiSessionCache() {
  try {
    if (USER_ID) {
      sessionStorage.setItem("spinton_cache_user", JSON.stringify(userData));
    }
    sessionStorage.setItem("spinton_cache_config", JSON.stringify(CONFIG));
    sessionStorage.setItem("spinton_cache_segments", JSON.stringify(SPIN_SEGMENTS));
    sessionStorage.setItem("spinton_cache_tasks", JSON.stringify(firebaseRootTasks));
  } catch (e) {}
}

function hydrateUiFromSessionCache() {
  try {
    const cachedCfg = sessionStorage.getItem("spinton_cache_config");
    const cachedSegs = sessionStorage.getItem("spinton_cache_segments");
    const cachedUsr = sessionStorage.getItem("spinton_cache_user");
    const cachedTasks = sessionStorage.getItem("spinton_cache_tasks");

    if (cachedCfg) CONFIG = { ...DEFAULT_CONFIG, ...JSON.parse(cachedCfg) };
    if (cachedSegs) {
      const parsedSegs = JSON.parse(cachedSegs);
      if (Array.isArray(parsedSegs) && parsedSegs.length > 0) SPIN_SEGMENTS = parsedSegs;
    }
    if (cachedTasks) {
      const parsedTasks = JSON.parse(cachedTasks);
      if (Array.isArray(parsedTasks)) firebaseRootTasks = parsedTasks;
    }
    if (cachedUsr && USER_ID) {
      const parsedUsr = JSON.parse(cachedUsr);
      if (String(parsedUsr.id) === USER_ID) userData = { ...userData, ...parsedUsr };
    }
  } catch (e) {}
}

const SHOW_ENTRY_LOADER = !isInternalNavigation();

function injectDynamicStylesAndLoader() {
  if (!document.getElementById("dynamicEnhancementStyles")) {
    const style = document.createElement("style");
    style.id = "dynamicEnhancementStyles";
    style.textContent = `
      /* Entry-Only Full-Screen Spin Wheel Loader */
      #appSpinLoader {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        background:
          radial-gradient(circle at 20% 15%, rgba(56, 189, 248, 0.22), transparent 45%),
          radial-gradient(circle at 80% 80%, rgba(139, 92, 246, 0.22), transparent 45%),
          #070b16;
        z-index: 99999;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 24px;
        gap: 22px;
        transition: opacity 0.4s ease, visibility 0.4s ease, transform 0.4s ease;
      }
      #appSpinLoader.hidden {
        opacity: 0;
        visibility: hidden;
        transform: scale(1.04);
        pointer-events: none;
      }
      #appSpinLoader .wheel-stage {
        margin: 0 auto;
        transform: scale(1.02);
      }
      #loaderSpinWheelCanvas {
        width: 100%;
        height: 100%;
        display: block;
        animation: appLoaderRotate 1.45s linear infinite;
        will-change: transform;
      }
      .spin-loader-glow {
        position: absolute;
        inset: -20px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(56, 189, 248, 0.36), rgba(139, 92, 246, 0.2) 55%, transparent 72%);
        filter: blur(16px);
        animation: loaderPulse 1.5s ease-in-out infinite;
        pointer-events: none;
      }
      .spin-loader-title {
        font-size: 21px;
        font-weight: 800;
        background: linear-gradient(90deg, #38bdf8, #a78bfa, #fbbf24, #38bdf8);
        background-size: 200% auto;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        animation: gradientFlow 3s linear infinite;
        letter-spacing: 0.3px;
        text-align: center;
      }
      .spin-loader-sub {
        font-size: 13px;
        color: #cbd5e1;
        animation: loaderPulse 1.3s ease-in-out infinite;
        text-align: center;
        margin-top: 6px;
      }
      @keyframes appLoaderRotate {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      @keyframes loaderPulse {
        0%, 100% { opacity: 0.65; }
        50% { opacity: 1; }
      }
      @keyframes gradientFlow {
        0% { background-position: 0% center; }
        100% { background-position: 200% center; }
      }

      /* Realistic Wheel Pointer Wobble */
      .wheel-pointer.tick-wobble {
        animation: pointerWobble 0.14s ease-out;
        transform-origin: top center;
      }
      @keyframes pointerWobble {
        0% { transform: translateX(-50%) rotate(0deg); }
        40% { transform: translateX(-50%) rotate(-14deg); }
        100% { transform: translateX(-50%) rotate(0deg); }
      }

      /* Modern Static Announcement Card */
      .notice-pro-wrap {
        display: flex;
        align-items: flex-start;
        gap: 10px;
      }
      .notice-pro-icon {
        width: 28px;
        height: 28px;
        border-radius: 9px;
        background: rgba(56, 189, 248, 0.18);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: #38bdf8;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        margin-top: 1px;
      }
      .notice-pro-text {
        font-size: 12px;
        color: #cbd5e1;
        line-height: 1.5;
        white-space: normal;
      }
      .notice-pro-text strong {
        color: #f8fafc;
      }

      /* USD Valuation & Sound Pill */
      .usd-sub-pill {
        font-size: 11.5px;
        font-weight: 600;
        color: rgba(240, 249, 255, 0.85);
        margin-top: -4px;
        margin-bottom: 10px;
        position: relative;
      }
      .sound-toggle-btn {
        background: rgba(15, 23, 42, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.28);
        color: #cbd5e1;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
      }

      /* Prize Odds Grid */
      .odds-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      .odds-item {
        background: rgba(7, 12, 24, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.15);
        border-radius: 11px;
        padding: 8px 10px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
      }
      .odds-left {
        display: flex;
        align-items: center;
        gap: 7px;
        font-weight: 700;
        color: #f8fafc;
      }
      .odds-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .odds-pct {
        font-size: 11px;
        font-weight: 700;
        color: #7dd3fc;
        font-variant-numeric: tabular-nums;
      }

      /* Clean Static Task Text */
      .task-left {
        min-width: 0;
        overflow: hidden;
      }
      .task-title {
        color: #f8fafc !important;
        background: none !important;
        -webkit-text-fill-color: #f8fafc !important;
        animation: none !important;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        display: block !important;
      }
      .task-desc {
        color: #94a3b8 !important;
        animation: none !important;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .task-badge {
        display: inline-block;
        background: rgba(16, 185, 129, 0.14) !important;
        border: 1px solid rgba(52, 211, 153, 0.35);
        color: #34d399 !important;
        -webkit-text-fill-color: #34d399 !important;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        margin-top: 5px;
        animation: none !important;
      }

      /* Custom Dynamic Task Icon Themes */
      .bg-youtube { background: rgba(239, 68, 68, 0.16); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.32); }
      .bg-twitter { background: rgba(56, 189, 248, 0.16); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.32); }
      .bg-star    { background: rgba(251, 191, 36, 0.16); color: #fbbf24; border: 1px solid rgba(251, 191, 36, 0.32); }
      .bg-gift    { background: rgba(168, 85, 247, 0.16); color: #c084fc; border: 1px solid rgba(168, 85, 247, 0.32); }
      .bg-web     { background: rgba(14, 165, 233, 0.16); color: #38bdf8; border: 1px solid rgba(14, 165, 233, 0.32); }

      /* Verified Blockchain Link */
      .tx-explorer-link {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        font-size: 11px;
        font-weight: 700;
        color: #38bdf8;
        text-decoration: none;
        margin-top: 3px;
      }
      .tx-explorer-link:hover {
        text-decoration: underline;
      }
      .withdraw-meta-box {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        background: rgba(7, 12, 24, 0.68);
        border: 1px solid rgba(148, 163, 184, 0.15);
        border-radius: 10px;
        padding: 9px 11px;
        font-size: 11px;
        color: #94a3b8;
        margin-bottom: 12px;
      }

      /* Win Celebration Modal */
      #winModalOverlay {
        position: fixed;
        inset: 0;
        background: rgba(5, 8, 17, 0.78);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.25s ease, visibility 0.25s ease;
      }
      #winModalOverlay.show {
        opacity: 1;
        visibility: visible;
      }
      .win-modal-card {
        width: 100%;
        max-width: 340px;
        background: linear-gradient(180deg, rgba(30, 41, 68, 0.96), rgba(15, 23, 42, 0.98));
        border: 1px solid rgba(56, 189, 248, 0.35);
        border-top: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 22px;
        padding: 26px 20px 20px;
        text-align: center;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), 0 0 35px rgba(56, 189, 248, 0.2);
        transform: scale(0.9) translateY(12px);
        transition: transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1.15);
        position: relative;
        overflow: hidden;
      }
      #winModalOverlay.show .win-modal-card {
        transform: scale(1) translateY(0);
      }
      .win-modal-glow {
        position: absolute;
        top: -40px;
        left: 50%;
        transform: translateX(-50%);
        width: 180px;
        height: 120px;
        background: radial-gradient(circle, rgba(251, 191, 36, 0.38), rgba(56, 189, 248, 0.15) 60%, transparent 80%);
        filter: blur(18px);
        pointer-events: none;
      }
      .win-modal-icon {
        width: 66px;
        height: 66px;
        margin: 0 auto 14px;
        border-radius: 20px;
        background: linear-gradient(135deg, rgba(56, 189, 248, 0.22), rgba(139, 92, 246, 0.24));
        border: 1px solid rgba(125, 211, 252, 0.4);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 32px;
        box-shadow: 0 8px 24px rgba(56, 189, 248, 0.25);
        position: relative;
      }
      .win-modal-title {
        font-size: 13px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 1px;
        color: #38bdf8;
        margin-bottom: 6px;
      }
      .win-modal-prize {
        font-size: 28px;
        font-weight: 800;
        background: linear-gradient(90deg, #ffffff, #7dd3fc, #fbbf24);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        margin-bottom: 8px;
      }
      .win-modal-desc {
        font-size: 12.5px;
        color: #cbd5e1;
        margin-bottom: 18px;
        line-height: 1.5;
      }
    `;
    document.head.appendChild(style);
  }

  if (SHOW_ENTRY_LOADER && !document.getElementById("appSpinLoader") && document.body) {
    const loader = document.createElement("div");
    loader.id = "appSpinLoader";
    loader.innerHTML = `
      <div class="wheel-stage">
        <div class="spin-loader-glow"></div>
        <div class="wheel-pointer"></div>
        <div class="wheel-outer-ring">
          <div class="wheel-canvas-wrap">
            <canvas id="loaderSpinWheelCanvas" width="264" height="264"></canvas>
          </div>
          <div class="wheel-hub">TON</div>
        </div>
      </div>
      <div>
        <div class="spin-loader-title">${APP_NAME}</div>
        <div class="spin-loader-sub">Connecting to TON & Loading Rewards...</div>
      </div>
    `;
    document.body.appendChild(loader);
    drawWheelOnCanvas(document.getElementById("loaderSpinWheelCanvas"));
  }

  if (!document.getElementById("winModalOverlay") && document.body) {
    const modal = document.createElement("div");
    modal.id = "winModalOverlay";
    modal.innerHTML = `
      <div class="win-modal-card">
        <div class="win-modal-glow"></div>
        <div class="win-modal-icon" id="winModalIcon"></div>
        <div class="win-modal-title" id="winModalTitle">Congratulations</div>
        <div class="win-modal-prize" id="winModalPrize">+0.001 TON</div>
        <div class="win-modal-desc" id="winModalDesc">Your reward has been added to your balance.</div>
        <button type="button" class="btn btn-primary" onclick="closeWinModal()">Collect & Continue</button>
      </div>
    `;
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeWinModal();
    });
    document.body.appendChild(modal);
  }
}

function showWinModal(title, prize, desc, iconHtml = getTonSvgIcon(34)) {
  injectDynamicStylesAndLoader();
  const overlay = document.getElementById("winModalOverlay");
  if (!overlay) return;
  document.getElementById("winModalTitle").innerText = title;
  document.getElementById("winModalPrize").innerText = prize;
  document.getElementById("winModalDesc").innerText = desc;
  document.getElementById("winModalIcon").innerHTML = iconHtml;
  overlay.classList.add("show");
}

function closeWinModal() {
  haptic("light");
  const overlay = document.getElementById("winModalOverlay");
  if (overlay) overlay.classList.remove("show");
}

function hideSpinLoader(immediate = false) {
  markAppEntered();
  const loader = document.getElementById("appSpinLoader");
  if (!loader || loader.classList.contains("hidden")) return;

  const minDisplayMs = immediate ? 0 : 750;
  const elapsed = Date.now() - loaderStartTime;
  const waitMs = Math.max(0, minDisplayMs - elapsed);

  if (loaderHideScheduled && !immediate) return;
  loaderHideScheduled = true;

  setTimeout(() => {
    const el = document.getElementById("appSpinLoader");
    if (!el) return;
    el.classList.add("hidden");
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 420);
  }, waitMs);
}

if (document.body) {
  injectDynamicStylesAndLoader();
} else {
  document.addEventListener("DOMContentLoaded", injectDynamicStylesAndLoader);
}

if (SHOW_ENTRY_LOADER) {
  setTimeout(() => hideSpinLoader(true), 8000);
} else {
  markAppEntered();
}

// =========================================================
// 8. Helpers & Clean Vector SVG Icons
// =========================================================
function haptic(type = "light") {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch (e) {}
}

function hapticTick() {
  try { tg?.HapticFeedback?.selectionChanged(); } catch (e) {}
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.innerText = msg;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function shortenAddress(addr) {
  if (!addr || addr.length < 14) return addr || "--";
  return `${addr.slice(0, 6)}...${addr.slice(-6)}`;
}

function maskUserId(uid) {
  const s = String(uid || "");
  if (s.length <= 4) return "User";
  return `ID ${s.slice(0, 2)}***${s.slice(-2)}`;
}

function getTonSvgIcon(size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" style="vertical-align:middle;flex-shrink:0;">
    <circle cx="12" cy="12" r="11" fill="#0ea5e9" />
    <path d="M7.6 8.3h8.8c.7 0 1.1.8.8 1.4l-4.5 7.7c-.3.5-1.1.5-1.4 0L6.8 9.7c-.3-.6.1-1.4.8-1.4zm3.7 1.8H8.9l2.4 4.2v-4.2zm1.4 0v4.2l2.4-4.2h-2.4z" fill="#fff"/>
  </svg>`;
}

function getUiIcon(name, size = 16) {
  const icons = {
    megaphone: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>`,
    gift: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>`,
    wheel: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 0 1-7.45-5.06L12 12V4a8 8 0 0 1 0 16zm0-9.5A1.5 1.5 0 1 0 13.5 12 1.5 1.5 0 0 0 12 10.5z"/></svg>`,
    bolt: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L3 14h7l-1 8 10-12h-7l1-8z"/></svg>`,
    shield: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
    volumeOn: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    volumeOff: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
    lock: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    external: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`
  };
  return icons[name] || "";
}

function getDynamicTaskIconMeta(iconKey) {
  const key = String(iconKey || "web").trim().toLowerCase();
  if (key === "telegram" || key === "tg") {
    return {
      cls: "bg-tg",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>`
    };
  }
  if (key === "youtube" || key === "yt") {
    return {
      cls: "bg-youtube",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.78 12 4.78 12 4.78s-5.93 0-7.64.46A2.75 2.75 0 0 0 2.42 7.2 28.8 28.8 0 0 0 2 12a28.8 28.8 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.71.46 7.64.46 7.64.46s5.93 0 7.64-.46a2.75 2.75 0 0 0 1.94-1.95A28.8 28.8 0 0 0 22 12a28.8 28.8 0 0 0-.42-4.81zM10 15V9l5.2 3L10 15z"/></svg>`
    };
  }
  if (key === "twitter" || key === "x") {
    return {
      cls: "bg-twitter",
      svg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`
    };
  }
  if (key === "gift" || key === "bonus") {
    return {
      cls: "bg-gift",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M20 7h-2.18A2.99 2.99 0 0 0 15 3c-1.28 0-2.37.81-2.8 1.95A2.99 2.99 0 0 0 9 3a2.99 2.99 0 0 0-2.82 4H4c-1.1 0-2 .9-2 2v2c0 .55.45 1 1 1h1v7c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-7h1c.55 0 1-.45 1-1V9c0-1.1-.9-2-2-2zm-5-2a1 1 0 1 1 0 2h-2V6a1 1 0 0 1 1-1h1zM9 5h1a1 1 0 0 1 1 1v1H9a1 1 0 1 1 0-2zm-3 7h5v7H6v-7zm12 7h-5v-7h5v7z"/></svg>`
    };
  }
  if (key === "star" || key === "partner") {
    return {
      cls: "bg-star",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.92 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.08-1.01L12 2z"/></svg>`
    };
  }
  if (key === "web" || key === "link" || !iconKey) {
    return {
      cls: "bg-web",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.26 8.26 0 0 1 4 12c0-.69.09-1.36.26-2h3.38a16.5 16.5 0 0 0 0 4zm.81 2h2.95a15.65 15.65 0 0 0 1.38 3.56A8.03 8.03 0 0 1 5.07 16zm2.95-8H5.07a8.03 8.03 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.02 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.4 14.4 0 0 1 0-4h4.68a14.4 14.4 0 0 1 0 4zm.26 5.56A15.65 15.65 0 0 0 15.98 16h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.5 16.5 0 0 0 0-4h3.38c.17.64.26 1.31.26 2s-.09 1.36-.26 2z"/></svg>`
    };
  }
  return { cls: "bg-star", svg: `<span>${escapeHtml(iconKey)}</span>` };
}

function renderBlockedScreen(title, message) {
  hideSpinLoader(true);
  const main = document.querySelector("main.container");
  const nav = document.querySelector("nav.bottom-nav");
  if (nav) nav.style.display = "none";
  if (main) {
    main.innerHTML = `
      <div class="card" style="text-align:center; padding:30px 18px; margin-top:30px;">
        <div style="width:54px;height:54px;margin:0 auto 12px;border-radius:16px;background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.35);color:#f87171;display:flex;align-items:center;justify-content:center;">
          ${getUiIcon("lock", 26)}
        </div>
        <h3 style="font-size:16px; margin-bottom:8px; color:#f8fafc;">${escapeHtml(title)}</h3>
        <p style="font-size:13px; color:#94a3b8; line-height:1.6;">${escapeHtml(message)}</p>
      </div>
    `;
  }
}

// =========================================================
// 9. Load & Listen to Firebase Config + Dynamic Tasks
// =========================================================
function normalizeTaskList(raw, sourcePrefix = "task") {
  if (!raw) return [];
  const items = [];
  if (Array.isArray(raw)) {
    raw.forEach((t, idx) => {
      if (t && typeof t === "object") {
        items.push({ ...t, id: String(t.id || `${sourcePrefix}_${idx}`) });
      }
    });
  } else if (typeof raw === "object") {
    Object.entries(raw).forEach(([key, t]) => {
      if (t && typeof t === "object") {
        items.push({ ...t, id: String(t.id || key) });
      }
    });
  }
  return items;
}

function rebuildMergedTasks() {
  const map = new Map();
  normalizeTaskList(CONFIG.customTasks, "cfg").forEach(t => map.set(t.id, t));
  firebaseRootTasks.forEach(t => map.set(t.id, t));

  cachedMergedTasks = Array.from(map.values())
    .filter(t => t && t.active !== false && t.title && t.url && /^https?:\/\//i.test(String(t.url).trim()))
    .sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
}

function applyFirebaseConfig(remote) {
  if (!remote || typeof remote !== "object") return;

  CONFIG = {
    ...DEFAULT_CONFIG,
    ...remote,
    noticeText: sanitizeEnglishText(remote.noticeText, DEFAULT_CONFIG.noticeText),
    maintenanceMessage: sanitizeEnglishText(remote.maintenanceMessage, DEFAULT_CONFIG.maintenanceMessage),
    rewardSpins: {
      ...DEFAULT_CONFIG.rewardSpins,
      ...(remote.rewardSpins || {})
    },
    limits: {
      ...DEFAULT_CONFIG.limits,
      ...(remote.limits || {})
    }
  };

  let rawSegments = [];
  if (Array.isArray(remote.spinSegments) && remote.spinSegments.length > 0) {
    rawSegments = remote.spinSegments;
  } else if (remote.spinSegments && typeof remote.spinSegments === "object") {
    rawSegments = Object.values(remote.spinSegments);
  }

  const validSegments = rawSegments
    .filter(s => s && s.label && Number(s.weight) > 0)
    .map(s => {
      if (hasNonLatinScript(s.label)) {
        return {
          ...s,
          label: s.type === "spin" ? `+${Number(s.value || 1)} Spins` : `${Number(s.value || 0.001)} TON`
        };
      }
      return s;
    });

  SPIN_SEGMENTS = validSegments.length > 0 ? validSegments : [...DEFAULT_SPIN_SEGMENTS];
  rebuildMergedTasks();
  isConfigLoaded = true;
  saveUiSessionCache();

  if (CONFIG.maintenanceMode) {
    renderBlockedScreen("Under Maintenance", CONFIG.maintenanceMessage);
    return;
  }

  initAdsgramSdk();
  initAdsgramTaskWidget();
  initMonetagSdk();
  renderBannerSlot();
  initTonConnect();
  drawSpinWheel();
  if (!isSpinning) renderAll();
}

function initFirebaseConfigListener() {
  return new Promise((resolve) => {
    const configRef = db.ref("config");
    let resolved = false;

    configRef.on("value", (snap) => {
      if (snap.exists()) {
        applyFirebaseConfig(snap.val());
      } else {
        applyFirebaseConfig(DEFAULT_CONFIG);
      }

      if (!resolved) {
        resolved = true;
        resolve();
      }
    }, (err) => {
      console.error("Config Load Error:", err);
      applyFirebaseConfig(DEFAULT_CONFIG);
      if (!resolved) {
        resolved = true;
        resolve();
      }
    });
  });
}

function initDynamicTasksListener() {
  db.ref("tasks").on("value", (snap) => {
    firebaseRootTasks = snap.exists() ? normalizeTaskList(snap.val(), "fb") : [];
    rebuildMergedTasks();
    saveUiSessionCache();
    if (!CONFIG.maintenanceMode && !isSpinning) {
      renderHomePage();
    }
  }, (err) => {
    console.warn("Dynamic tasks listener:", err?.message || err);
  });
}

// =========================================================
// 10. Secure User Init (Session-Throttled) & Live Sync
// =========================================================
function subscribeUserLiveUpdates() {
  if (!userRef) return;

  userRef.on("value", async (snap) => {
    if (!snap.exists()) {
      try {
        await callApi("/api/init-user");
      } catch (e) {}
      return;
    }

    const val = snap.val();
    userData = {
      ...userData,
      ...val,
      spins: Number(val.spins || 0),
      tonBalance: roundTon(val.tonBalance || 0),
      totalTonEarned: roundTon(val.totalTonEarned || 0),
      totalSpins: Number(val.totalSpins || 0),
      referCount: Number(val.referCount || 0),
      isBanned: Boolean(val.isBanned),
      dailyCounts: {
        adsgram: Number(val.dailyCounts?.adsgram || 0),
        monetag: Number(val.dailyCounts?.monetag || 0),
        adsterra: Number(val.dailyCounts?.adsterra || 0)
      },
      completedSocial: val.completedSocial || {},
      spinHistory: val.spinHistory || {},
      withdrawHistory: val.withdrawHistory || {},
      referrals: val.referrals || {}
    };

    const wasLoaded = isFirebaseLoaded;
    isFirebaseLoaded = true;
    saveUiSessionCache();
    hideSpinLoader();

    if (pendingTonWallet !== undefined) {
      const w = pendingTonWallet;
      pendingTonWallet = undefined;
      syncTonConnectWalletToServer(w);
    } else if (!wasLoaded && tonConnectUI && tonConnectUI.wallet && userData.walletType !== "manual") {
      syncTonConnectWalletToServer(tonConnectUI.wallet);
    }

    if (userData.isBanned) {
      renderBlockedScreen(
        "Account Suspended",
        "Your account has been suspended due to a violation of our terms. Please contact support for details."
      );
      return;
    }

    if (!CONFIG.maintenanceMode && !isSpinning) {
      renderAll();
    }
  });
}

async function initUserInFirebase() {
  if (!USER_ID || !userRef) return;

  const todayUtc = getTodayUtcStr();
  let alreadyInitedToday = false;

  try {
    alreadyInitedToday =
      sessionStorage.getItem("spinton_inited_uid") === USER_ID &&
      sessionStorage.getItem("spinton_inited_date") === todayUtc &&
      userData.lastResetDate === todayUtc;
  } catch (e) {}

  try {
    if (!alreadyInitedToday) {
      await callApi("/api/init-user");
      try {
        sessionStorage.setItem("spinton_inited_uid", USER_ID);
        sessionStorage.setItem("spinton_inited_date", todayUtc);
      } catch (e) {}
    }
    subscribeUserLiveUpdates();
  } catch (err) {
    console.error("Sync Error:", err);
    hideSpinLoader(true);
    showToast(err.message || "Connection error. Please try again.");
  }
}

// =========================================================
// 11. Render UI Across All Pages
// =========================================================
function renderHeader() {
  const nameEl = document.getElementById("userName");
  const idEl = document.getElementById("userId");
  const avatarEl = document.getElementById("userAvatar");
  const spinsEl = document.getElementById("headerSpins");
  const tonEl = document.getElementById("headerTon");

  if (nameEl) nameEl.innerText = userData.name || "Telegram Player";
  if (idEl) idEl.innerText = `ID: ${USER_ID || "--"}`;
  if (spinsEl) spinsEl.innerText = userData.spins || 0;
  if (tonEl) tonEl.innerText = roundTon(userData.tonBalance).toFixed(4);
  if (avatarEl) {
    if (tgUser?.photo_url || userData.photoUrl) {
      avatarEl.innerHTML = `<img src="${escapeHtml(tgUser?.photo_url || userData.photoUrl)}" alt="Avatar">`;
    } else {
      avatarEl.innerText = (tgUser?.first_name || userData.name || "U").charAt(0).toUpperCase();
    }
  }
}

function renderBannerSlot() {
  const slot = document.querySelector(".banner-slot");
  if (!slot) return;

  const key = (CONFIG.adsterraBannerKey || "").trim();
  if (!key) {
    slot.style.display = "none";
    return;
  }

  slot.style.display = "block";
  if (loadedBannerKey === key) return;
  loadedBannerKey = key;

  slot.innerHTML = "";
  window.atOptions = {
    key: key,
    format: "iframe",
    height: 50,
    width: 320,
    params: {}
  };
  const s = document.createElement("script");
  s.type = "text/javascript";
  s.src = `https://www.highperformanceformat.com/${encodeURIComponent(key)}/invoke.js`;
  slot.appendChild(s);
}

function renderDynamicTasksUI() {
  const container = document.querySelector("main.container");
  if (!container) return;

  let listEl = document.getElementById("dynamicTasksList");
  if (!listEl) {
    listEl = document.createElement("div");
    listEl.id = "dynamicTasksList";

    const bannerSlot = container.querySelector(".banner-slot");
    if (bannerSlot) {
      container.insertBefore(listEl, bannerSlot);
    } else {
      container.appendChild(listEl);
    }
  }

  if (cachedMergedTasks.length === 0) {
    listEl.innerHTML = "";
    return;
  }

  const tasksHtml = cachedMergedTasks.map((task) => {
    const taskId = String(task.id);
    const isCompleted = Boolean(userData.completedSocial[taskId]);
    const isRunning = Boolean(runningDynamicTasks[taskId]);
    const reward = Number(task.reward || 1);
    const iconMeta = getDynamicTaskIconMeta(task.icon);
    const btnLabel = isCompleted ? "Completed" : (isRunning ? "Verifying..." : (task.buttonText || "Start"));

    return `
      <div class="task-item" data-task-id="${escapeHtml(taskId)}">
        <div class="task-left">
          <div class="task-icon ${iconMeta.cls}">${iconMeta.svg}</div>
          <div>
            <div class="task-title">${escapeHtml(task.title)}</div>
            <div class="task-desc">${escapeHtml(task.description || "Complete this task to earn bonus spins")}</div>
            <span class="task-badge">+${reward} Spin${reward !== 1 ? "s" : ""}</span>
          </div>
        </div>
        <button
          id="dynTaskBtn_${escapeHtml(taskId)}"
          class="btn ${isCompleted ? "btn-outline" : "btn-accent"} btn-sm"
          ${isCompleted || isRunning ? "disabled" : ""}
          onclick="completeDynamicTask('${escapeHtml(taskId)}')"
        >${escapeHtml(btnLabel)}</button>
      </div>
    `;
  }).join("");

  listEl.innerHTML = `
    <div class="section-title" style="margin-top:8px;">
      <span>Partner & Special Tasks</span>
      <span style="font-size:11px; color:var(--text-muted);">${cachedMergedTasks.length} Available</span>
    </div>
    ${tasksHtml}
  `;
}

function renderHomePage() {
  const homeTon = document.getElementById("homeTon");
  if (!homeTon) return;

  // Replace old scrolling marquee with modern static notification banner
  const noticeBox = document.querySelector(".notice-box");
  if (noticeBox && CONFIG.noticeText) {
    noticeBox.innerHTML = `
      <div class="notice-pro-wrap">
        <div class="notice-pro-icon">${getUiIcon("megaphone", 15)}</div>
        <div class="notice-pro-text">
          <strong>Update:</strong> ${escapeHtml(CONFIG.noticeText)}
        </div>
      </div>
    `;
  }

  homeTon.innerText = roundTon(userData.tonBalance).toFixed(4);

  // Inject USD equivalent label under balance amount cleanly
  const balCard = homeTon.closest(".balance-card");
  if (balCard) {
    let usdEl = document.getElementById("homeTonUsd");
    if (!usdEl) {
      const balAmountDiv = balCard.querySelector(".balance-amount");
      if (balAmountDiv) {
        usdEl = document.createElement("div");
        usdEl.id = "homeTonUsd";
        usdEl.className = "usd-sub-pill";
        balAmountDiv.insertAdjacentElement("afterend", usdEl);
      }
    }
  }
  renderUsdEstimates();

  const homeSpinsEl = document.getElementById("homeSpins");
  if (homeSpinsEl) {
    homeSpinsEl.innerText = userData.spins || 0;
    if (homeSpinsEl.parentElement) {
      homeSpinsEl.parentElement.innerHTML = `Available Spins: <strong style="color:#fde047;"><span id="homeSpins">${userData.spins || 0}</span></strong>`;
    }
  }

  const dailyReward = Number(CONFIG.rewardSpins.dailyBonus || 0);
  const dailyRewardEl = document.getElementById("dailyBonusRewardText");
  if (dailyRewardEl) dailyRewardEl.innerText = `+${dailyReward} Spin${dailyReward !== 1 ? "s" : ""}`;

  const adsToday = userData.dailyCounts.adsgram + userData.dailyCounts.monetag + userData.dailyCounts.adsterra;
  const statAds = document.getElementById("statAdsToday");
  const statSpins = document.getElementById("statTotalSpins");
  if (statAds) statAds.innerText = adsToday;
  if (statSpins) statSpins.innerText = userData.totalSpins || 0;

  const dailyBtn = document.getElementById("dailyBonusBtn");
  if (dailyBtn) {
    const hoursPassed = (getServerNow() - (userData.lastDailyClaim || 0)) / (1000 * 60 * 60);
    if (userData.lastDailyClaim > 0 && hoursPassed < 24) {
      dailyBtn.disabled = true;
      dailyBtn.innerText = "Claimed Today";
    } else {
      dailyBtn.disabled = false;
      dailyBtn.innerText = "Claim Daily Free Spins";
    }
  }

  const adsgramCountEl = document.getElementById("adsgramCount");
  if (adsgramCountEl) {
    const agReward = Number(CONFIG.rewardSpins.adsgram || 0);
    const mnReward = Number(CONFIG.rewardSpins.monetag || 0);
    const asReward = Number(CONFIG.rewardSpins.adsterra || 0);
    const agTaskReward = Number(CONFIG.rewardSpins.adsgramTask || 0);
    const tgReward = Number(CONFIG.rewardSpins.tgChannel || 0);

    adsgramCountEl.innerText = userData.dailyCounts.adsgram;
    document.getElementById("adsgramLimit").innerText = CONFIG.limits.adsgram;
    document.getElementById("adsgramRewardText").innerText = `Optional Ad • +${agReward} Spin${agReward !== 1 ? "s" : ""}`;

    document.getElementById("monetagCount").innerText = userData.dailyCounts.monetag;
    document.getElementById("monetagLimit").innerText = CONFIG.limits.monetag;
    document.getElementById("monetagRewardText").innerText = `Optional Ad • +${mnReward} Spin${mnReward !== 1 ? "s" : ""}`;

    document.getElementById("adsterraCount").innerText = userData.dailyCounts.adsterra;
    document.getElementById("adsterraLimit").innerText = CONFIG.limits.adsterra;
    document.getElementById("adsterraRewardText").innerText = `Optional Visit • +${asReward} Spin${asReward !== 1 ? "s" : ""}`;

    document.getElementById("adsgramTaskRewardText").innerText = `+${agTaskReward} Spin${agTaskReward !== 1 ? "s" : ""}`;
    document.getElementById("tgJoinRewardText").innerText = `+${tgReward} Spin${tgReward !== 1 ? "s" : ""} (One-time)`;

    const taskWidget = document.getElementById("adsgramTaskWidget");
    if (taskWidget && taskWidget.parentElement) {
      const descP = taskWidget.parentElement.querySelector("p");
      if (descP) {
        descP.innerText = "Complete this optional sponsor task to earn instant bonus spins.";
      }
      taskWidget.parentElement.style.display = CONFIG.adsgramTaskBlockId ? "block" : "none";
    }

    const btnTg = document.getElementById("btnTgJoin");
    if (btnTg) {
      const tgRow = btnTg.closest(".task-item");
      if (tgRow && !(CONFIG.telegramChannelUrl || "").trim()) {
        tgRow.style.display = "none";
      } else if (tgRow) {
        tgRow.style.display = "flex";
      }

      if (userData.completedSocial["tg_channel"]) {
        btnTg.disabled = true;
        btnTg.innerText = "Completed";
      } else {
        btnTg.disabled = false;
        btnTg.innerText = "Join";
      }
    }
  }

  renderDynamicTasksUI();
}

function renderPrizeOddsCard() {
  const container = document.querySelector("main.container");
  const spinHero = document.querySelector(".spin-hero-card");
  if (!container || !spinHero || SPIN_SEGMENTS.length === 0) return;

  let oddsCard = document.getElementById("prizeOddsCard");
  if (!oddsCard) {
    oddsCard = document.createElement("div");
    oddsCard.id = "prizeOddsCard";
    oddsCard.className = "card";
    spinHero.insertAdjacentElement("afterend", oddsCard);
  }

  const totalWeight = SPIN_SEGMENTS.reduce((sum, s) => sum + Math.max(0, Number(s.weight || 0)), 0) || 1;
  const rowsHtml = SPIN_SEGMENTS.map(seg => {
    const pct = ((Math.max(0, Number(seg.weight || 0)) / totalWeight) * 100).toFixed(1);
    return `
      <div class="odds-item">
        <div class="odds-left">
          <span class="odds-dot" style="background:${escapeHtml(seg.color || "#38bdf8")};"></span>
          <span>${escapeHtml(seg.label)}</span>
        </div>
        <span class="odds-pct">${pct}%</span>
      </div>
    `;
  }).join("");

  oddsCard.innerHTML = `
    <div class="section-title">
      <span>Prize Pool & Win Odds</span>
      <span style="font-size:11px; color:var(--text-muted);">Transparent Rates</span>
    </div>
    <div class="odds-grid">${rowsHtml}</div>
  `;
}

function renderSpinPage() {
  const spinCountEl = document.getElementById("spinPageSpins");
  if (!spinCountEl) return;

  spinCountEl.innerText = userData.spins || 0;
  document.getElementById("spinPageTon").innerText = roundTon(userData.tonBalance).toFixed(4);

  // Inject Sound Mute Toggle cleanly in spin-stats-row
  const statsRow = document.querySelector(".spin-stats-row");
  if (statsRow && !document.getElementById("soundToggleBtn")) {
    const soundBtn = document.createElement("button");
    soundBtn.type = "button";
    soundBtn.id = "soundToggleBtn";
    soundBtn.className = "sound-toggle-btn";
    soundBtn.onclick = toggleSoundMute;
    statsRow.appendChild(soundBtn);
    updateSoundToggleBtn();
  }

  const btnSpin = document.getElementById("btnSpinNow");
  const btnNeed = document.getElementById("btnNeedSpins");
  if (!isSpinning) {
    if ((userData.spins || 0) <= 0) {
      btnSpin.disabled = true;
      btnSpin.innerText = "No Spins Left — Earn Free Spins";
      if (btnNeed) btnNeed.style.display = "flex";
    } else {
      btnSpin.disabled = false;
      btnSpin.innerText = "Spin Wheel (1 Spin)";
      if (btnNeed) btnNeed.style.display = "none";
    }
  }

  renderPrizeOddsCard();

  const listEl = document.getElementById("recentSpinsList");
  const arr = Object.values(userData.spinHistory || {});
  if (arr.length > 0) {
    arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    listEl.innerHTML = arr.slice(0, 10).map(item => `
      <div class="history-item">
        <div>
          <strong style="display:flex;align-items:center;gap:6px;">${getTonSvgIcon(14)} ${escapeHtml(item.label)}</strong>
          <small style="color:var(--text-muted);">${escapeHtml(item.timeStr || "")}</small>
        </div>
        <span class="status-paid">Credited</span>
      </div>
    `).join("");
  } else {
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:8px 0;">No spins recorded yet. Spin the wheel above to win!</p>`;
  }
}

function renderReferPage() {
  const referLinkBox = document.getElementById("referLinkBox");
  if (!referLinkBox) return;

  const refBonus = Number(CONFIG.rewardSpins.referBonus || 0);
  document.getElementById("referBonusText").innerText = `+${refBonus} Spin${refBonus !== 1 ? "s" : ""}`;
  document.getElementById("referCount").innerText = userData.referCount || 0;

  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();
  if (botUsername && USER_ID) {
    referLinkBox.innerText = `https://t.me/${botUsername}?startapp=ref_${USER_ID}`;
  } else {
    referLinkBox.innerText = "Referral link unavailable. Bot username not set.";
  }

  // Render Invited Friends list if stored in userData.referrals
  const container = document.querySelector("main.container");
  if (container) {
    let refListCard = document.getElementById("invitedFriendsCard");
    if (!refListCard) {
      refListCard = document.createElement("div");
      refListCard.id = "invitedFriendsCard";
      refListCard.className = "card";
      container.appendChild(refListCard);
    }

    const refsArr = Object.values(userData.referrals || {});
    if (refsArr.length > 0) {
      refsArr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      refListCard.innerHTML = `
        <div class="section-title">
          <span>Recent Invited Friends</span>
          <span style="font-size:11px; color:var(--text-muted);">${refsArr.length} Total</span>
        </div>
        ${refsArr.slice(0, 15).map(r => `
          <div class="history-item">
            <div>
              <strong>${escapeHtml(r.name || maskUserId(r.id || ""))}</strong><br>
              <small style="color:var(--text-muted);">${escapeHtml(r.date || "")}</small>
            </div>
            <span class="status-paid">+${Number(r.bonus || refBonus)} Spins</span>
          </div>
        `).join("")}
      `;
    } else {
      refListCard.innerHTML = `
        <div class="section-title">
          <span>Invited Friends</span>
          <span style="font-size:11px; color:var(--text-muted);">${userData.referCount || 0} Total</span>
        </div>
        <p style="font-size:12px; color:var(--text-muted); text-align:center; padding:6px 0;">
          ${(userData.referCount || 0) > 0
            ? `You have ${userData.referCount} verified referral${userData.referCount === 1 ? "" : "s"}.`
            : "No friends invited yet. Share your link above to earn bonus spins!"}
        </p>
      `;
    }
  }
}

function buildTxLinkHtml(item) {
  const hash = String(item.txHash || item.txId || item.hash || "").trim();
  if (!hash) return "";
  const url = `https://tonviewer.com/transaction/${encodeURIComponent(hash)}`;
  return `<a class="tx-explorer-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Tonviewer ${getUiIcon("external", 11)}</a>`;
}

function renderWithdrawPage() {
  const histEl = document.getElementById("withdrawHistoryList");
  if (!histEl) return;

  const minWithdraw = Number(CONFIG.minWithdrawTon || 0.05);
  const ton = roundTon(userData.tonBalance);

  document.getElementById("withdrawTon").innerText = ton.toFixed(4);
  document.getElementById("minWithdrawText").innerText = `Minimum Withdrawal: ${minWithdraw.toFixed(4)} TON`;
  document.getElementById("minWithdrawInputLabel").innerText = minWithdraw;

  // Inject USD value pill inside balance card
  const withdrawTonEl = document.getElementById("withdrawTon");
  const wdCard = withdrawTonEl?.closest(".card");
  if (wdCard && !document.getElementById("withdrawTonUsd")) {
    const usdRow = document.createElement("div");
    usdRow.id = "withdrawTonUsd";
    usdRow.style.cssText = "font-size:11.5px; color:#94a3b8; text-align:right; margin-top:-6px; margin-bottom:6px;";
    const titleEl = wdCard.querySelector(".section-title");
    if (titleEl) titleEl.insertAdjacentElement("afterend", usdRow);
  }
  renderUsdEstimates();

  // Inject transparent Network Fee & Processing time box
  const submitBtn = document.getElementById("withdrawSubmitBtn");
  if (submitBtn && !document.getElementById("withdrawMetaInfo")) {
    const metaBox = document.createElement("div");
    metaBox.id = "withdrawMetaInfo";
    metaBox.className = "withdraw-meta-box";
    metaBox.innerHTML = `
      <span>Network Fee: <strong style="color:#34d399;">Free</strong></span>
      <span>Processing: <strong style="color:#f8fafc;">1–24 Hours</strong></span>
    `;
    submitBtn.insertAdjacentElement("beforebegin", metaBox);
  }

  const withdrawInput = document.getElementById("withdrawAmount");
  if (withdrawInput) withdrawInput.min = minWithdraw;

  const percent = Math.min(100, Math.floor((ton / minWithdraw) * 100));
  document.getElementById("withdrawPercent").innerText = `${percent}%`;
  document.getElementById("withdrawProgress").style.width = `${percent}%`;

  const walletDisplay = document.getElementById("activeWalletDisplay");
  const walletBadge = document.getElementById("activeWalletTypeBadge");
  const manualInput = document.getElementById("manualTonAddress");

  if (userData.tonAddress) {
    walletDisplay.innerText = userData.tonAddress;
    walletDisplay.style.color = "#34d399";
    walletBadge.classList.add("connected");
    walletBadge.innerText = userData.walletType === "tonconnect" ? "TON Connect" : "Wallet Saved";
    if (manualInput && !manualInput.value && userData.walletType === "manual") {
      manualInput.value = userData.tonAddress;
    }
  } else {
    walletDisplay.innerText = "No TON wallet connected yet";
    walletDisplay.style.color = "#94a3b8";
    walletBadge.classList.remove("connected");
    walletBadge.innerText = "Not Set";
  }

  const historyArray = Object.values(userData.withdrawHistory || {});
  if (historyArray.length > 0) {
    historyArray.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    histEl.innerHTML = historyArray.map(item => {
      const statusLower = (item.status || "Pending").toLowerCase();
      const statusClass =
        statusLower === "paid" ? "status-paid" :
        statusLower === "rejected" ? "status-rejected" : "status-pending";
      const txLink = buildTxLinkHtml(item);

      return `
        <div class="history-item">
          <div>
            <strong>${escapeHtml(item.tonAmount)} TON</strong> <span style="font-size:11px; color:var(--text-muted);">(${escapeHtml(shortenAddress(item.tonAddress))})</span><br>
            <small style="color:var(--text-muted)">${escapeHtml(item.date)}</small>
            ${txLink ? `<div>${txLink}</div>` : ""}
          </div>
          <span class="${statusClass}">${escapeHtml(item.status || "Pending")}</span>
        </div>
      `;
    }).join("");
  } else {
    histEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px 0;">No withdrawal history yet.</p>`;
  }

  renderPublicPayoutsUI();
}

function renderAll() {
  renderHeader();
  renderHomePage();
  renderSpinPage();
  renderReferPage();
  renderWithdrawPage();
  if (document.getElementById("leaderboardList")) {
    renderLeaderboardUI();
  }
}

// =========================================================
// 12. Public Verified Payouts (Transparency & Proof)
// =========================================================
function loadPublicPayoutsData() {
  db.ref("withdraws").limitToLast(40).on("value", (snap) => {
    const payouts = [];
    snap.forEach(child => {
      const w = child.val();
      if (w && String(w.status || "").toLowerCase() === "paid") {
        payouts.push(w);
      }
    });
    payouts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    cachedPublicPayouts = payouts.slice(0, 15);
    renderPublicPayoutsUI();
  }, (err) => {
    console.error("Public Payouts Load Error:", err);
  });
}

function renderPublicPayoutsUI() {
  let listEl = document.getElementById("publicPayoutsList");
  const container = document.querySelector("main.container");
  const withdrawHistEl = document.getElementById("withdrawHistoryList");

  if (!listEl && withdrawHistEl && container) {
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="section-title">
        <span>Verified Community Payouts</span>
        <span style="font-size:11px; color:#34d399;">Live Proof</span>
      </div>
      <div id="publicPayoutsList"></div>
    `;
    container.appendChild(card);
    listEl = document.getElementById("publicPayoutsList");
  }

  if (!listEl) return;

  const channelLink = (CONFIG.payoutChannelUrl || CONFIG.telegramChannelUrl || "").trim();
  const channelBanner = channelLink
    ? `<div style="margin-bottom:10px; font-size:11px; color:var(--text-muted); display:flex; justify-content:space-between; align-items:center;">
         <span>All completed payouts are publicly verifiable.</span>
         <a href="${escapeHtml(channelLink)}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8; font-weight:600; text-decoration:none;">Proof Channel ↗</a>
       </div>`
    : "";

  if (cachedPublicPayouts.length === 0) {
    listEl.innerHTML = `
      ${channelBanner}
      <p style="font-size:12px; color:var(--text-muted); text-align:center; padding:8px 0;">
        No completed community payouts yet.
      </p>
    `;
    return;
  }

  listEl.innerHTML = channelBanner + cachedPublicPayouts.map(item => {
    const txLink = buildTxLinkHtml(item);
    return `
      <div class="history-item">
        <div>
          <strong style="display:inline-flex;align-items:center;gap:5px;">${getTonSvgIcon(14)} ${escapeHtml(item.tonAmount)} TON</strong>
          <span style="font-size:11px; color:var(--text-muted);">→ ${escapeHtml(shortenAddress(item.tonAddress))}</span><br>
          <small style="color:var(--text-muted);">${escapeHtml(maskUserId(item.userId))} • ${escapeHtml(item.date || "")}</small>
          ${txLink ? `<div>${txLink}</div>` : ""}
        </div>
        <span class="status-paid">Verified Paid</span>
      </div>
    `;
  }).join("");
}

// =========================================================
// 13. Daily Bonus, Ads & Dynamic Firebase Tasks
// =========================================================
async function claimDailyBonus() {
  haptic("medium");
  ensureAudioContext();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Syncing, please wait...");

  const btn = document.getElementById("dailyBonusBtn");
  btn.disabled = true;

  try {
    const res = await callApi("/api/daily-bonus");
    playWinChime();
    showWinModal(
      "Daily Check-In Claimed",
      `+${res.reward} Free Spin${res.reward !== 1 ? "s" : ""}`,
      "Come back in 24 hours to claim your next daily bonus spins.",
      getUiIcon("gift", 30)
    );
  } catch (err) {
    showToast(err.message);
    renderHomePage();
  }
}

function initAdsgramSdk() {
  const blockId = String(CONFIG.adsgramBlockId || "").trim();
  if (window.Adsgram && blockId) {
    try {
      adsgramController = window.Adsgram.init({ blockId: blockId });
    } catch (e) {
      adsgramController = null;
    }
  } else {
    adsgramController = null;
  }
}

function initMonetagSdk() {
  const zoneId = String(CONFIG.monetagZoneId || "").trim();
  if (!zoneId || loadedMonetagZone === zoneId) return;
  if (typeof window[`show_${zoneId}`] === "function") {
    loadedMonetagZone = zoneId;
    return;
  }

  loadedMonetagZone = zoneId;
  const s = document.createElement("script");
  s.src = "https://libtl.com/sdk.js";
  s.setAttribute("data-zone", zoneId);
  s.setAttribute("data-sdk", `show_${zoneId}`);
  s.async = true;
  document.head.appendChild(s);
}

function watchAdsgramAd() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (userData.dailyCounts.adsgram >= CONFIG.limits.adsgram) {
    return showToast("Today's Adsgram ad limit reached.");
  }
  if (!adsgramController) {
    return showToast("No video ads available right now. Please try again later.");
  }

  const btn = document.getElementById("btnAdsgram");
  btn.disabled = true;
  btn.innerText = "Loading...";

  adsgramController.show()
    .then(() => {
      showToast("Ad completed. Crediting your bonus spin...");
    })
    .catch(() => {
      showToast("Please watch the full video ad to earn your bonus spins.");
    })
    .finally(() => {
      btn.disabled = false;
      btn.innerText = "Watch Ad";
    });
}

function watchMonetagAd() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (userData.dailyCounts.monetag >= CONFIG.limits.monetag) {
    return showToast("Today's Monetag limit reached.");
  }

  const zoneId = String(CONFIG.monetagZoneId || "").trim();
  const monetagFn = zoneId ? window[`show_${zoneId}`] : null;
  if (!zoneId || typeof monetagFn !== "function") {
    return showToast("Ad is currently unavailable. Please try again shortly.");
  }

  const btn = document.getElementById("btnMonetag");
  btn.disabled = true;
  btn.innerText = "Loading...";

  monetagFn()
    .then(async () => {
      try {
        const res = await callApi("/api/task/monetag-claim");
        showToast(`+${res.reward} bonus spin${res.reward !== 1 ? "s" : ""} added!`);
      } catch (apiErr) {
        showToast(apiErr.message || "Could not verify reward.");
      }
    })
    .catch(() => {
      showToast("Could not load ad. Please try again.");
    })
    .finally(() => {
      btn.disabled = false;
      btn.innerText = "Watch Ad";
    });
}

async function visitAdsterraLink() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (isAdsterraRunning) return;
  if (userData.dailyCounts.adsterra >= CONFIG.limits.adsterra) {
    return showToast("Today's website visit limit reached.");
  }

  const directLink = (CONFIG.adsterraDirectLink || "").trim();
  if (!directLink || !/^https?:\/\//i.test(directLink)) {
    return showToast("No sponsor visit link is active right now.");
  }

  isAdsterraRunning = true;
  const btn = document.getElementById("btnAdsterra");
  btn.disabled = true;

  try {
    await callApi("/api/task/adsterra-start");
  } catch (err) {
    isAdsterraRunning = false;
    btn.disabled = false;
    return showToast(err.message);
  }

  if (tg && tg.openLink) {
    tg.openLink(directLink);
  } else {
    window.open(directLink, "_blank");
  }

  const waitMs = 15000;
  const startTime = Date.now();
  btn.innerText = "15s...";
  showToast("Please stay on the page for 15 seconds...");

  const timer = setInterval(async () => {
    const elapsed = Date.now() - startTime;
    const remain = Math.max(0, Math.ceil((waitMs - elapsed) / 1000));
    btn.innerText = `${remain}s...`;

    if (elapsed >= waitMs) {
      clearInterval(timer);
      try {
        const res = await callApi("/api/task/adsterra-claim");
        showToast(`Visit completed. +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
      } catch (err) {
        showToast(err.message);
      } finally {
        isAdsterraRunning = false;
        btn.disabled = false;
        btn.innerText = "Visit";
      }
    }
  }, 1000);
}

function openExternalSmartUrl(url) {
  const cleanUrl = String(url || "").trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return;
  if (tg && tg.openTelegramLink && cleanUrl.startsWith("https://t.me/")) {
    tg.openTelegramLink(cleanUrl);
  } else if (tg && tg.openLink) {
    tg.openLink(cleanUrl);
  } else {
    window.open(cleanUrl, "_blank");
  }
}

function completeSocialTask(taskId) {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded || userData.completedSocial[taskId]) return;

  const channelUrl = (CONFIG.telegramChannelUrl || "").trim();
  if (!channelUrl || !/^https?:\/\//i.test(channelUrl)) {
    return showToast("Official channel task is currently unavailable.");
  }

  openExternalSmartUrl(channelUrl);

  const btn = document.getElementById("btnTgJoin");
  btn.disabled = true;
  btn.innerText = "Verifying...";

  setTimeout(async () => {
    try {
      const res = await callApi("/api/task/social-claim", { taskId });
      showToast(`Channel task completed! +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
    } catch (err) {
      btn.disabled = false;
      btn.innerText = "Join";
      showToast(err.message);
    }
  }, 5000);
}

function completeDynamicTask(taskId) {
  haptic();
  ensureAudioContext();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (userData.completedSocial[taskId] || runningDynamicTasks[taskId]) return;

  const task = cachedMergedTasks.find(t => String(t.id) === String(taskId));
  if (!task || !task.url) return showToast("Task is no longer available.");

  runningDynamicTasks[taskId] = true;
  openExternalSmartUrl(task.url);

  const btn = document.getElementById(`dynTaskBtn_${taskId}`);
  const waitSec = Math.max(3, Math.min(30, Number(task.waitSeconds || 5)));
  let remaining = waitSec;

  if (btn) {
    btn.disabled = true;
    btn.innerText = `${remaining}s...`;
  }

  const timer = setInterval(async () => {
    remaining -= 1;
    if (btn && remaining > 0) {
      btn.innerText = `${remaining}s...`;
    }

    if (remaining <= 0) {
      clearInterval(timer);
      if (btn) btn.innerText = "Claiming...";

      try {
        const res = await callApi("/api/task/social-claim", { taskId });
        const rewardAmt = Number(res.reward || task.reward || 1);
        playWinChime();
        showWinModal(
          "Task Completed",
          `+${rewardAmt} Spin${rewardAmt !== 1 ? "s" : ""}`,
          `"${task.title}" verified and credited to your spin balance.`,
          getUiIcon("bolt", 30)
        );
      } catch (err) {
        showToast(err.message || "Could not verify task.");
      } finally {
        delete runningDynamicTasks[taskId];
        renderHomePage();
      }
    }
  }, 1000);
}

let adsgramTaskListenerAttached = false;
function initAdsgramTaskWidget() {
  const widget = document.getElementById("adsgramTaskWidget");
  if (!widget) return;

  const taskBlockId = String(CONFIG.adsgramTaskBlockId || "").trim();
  if (taskBlockId) {
    widget.setAttribute("data-block-id", taskBlockId);
  }

  if (!adsgramTaskListenerAttached) {
    adsgramTaskListenerAttached = true;
    widget.addEventListener("reward", () => {
      showToast("Sponsor task completed. Crediting your spin...");
    });
  }
}

// =========================================================
// 14. Lucky Spin Wheel (Luminous Canvas + Physics & Sound)
// =========================================================
function drawWheelOnCanvas(canvas) {
  if (!canvas || SPIN_SEGMENTS.length === 0) return;
  const ctx = canvas.getContext("2d");

  const dpr = window.devicePixelRatio || 1;
  const size = 264;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = size / 2;
  const cy = size / 2;
  const radius = size / 2;
  const count = SPIN_SEGMENTS.length;
  const sliceAngle = (2 * Math.PI) / count;

  ctx.clearRect(0, 0, size, size);

  for (let i = 0; i < count; i++) {
    const seg = SPIN_SEGMENTS[i];
    const startAngle = -Math.PI / 2 - sliceAngle / 2 + i * sliceAngle;
    const endAngle = startAngle + sliceAngle;
    const baseColor = seg.color || "#2563eb";

    const grad = ctx.createRadialGradient(cx, cy, 18, cx, cy, radius);
    grad.addColorStop(0, "#0f172a");
    grad.addColorStop(0.28, baseColor);
    grad.addColorStop(1, baseColor);

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius - 3, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.28)";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "700 11.5px 'Plus Jakarta Sans', 'Segoe UI', sans-serif";
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = 4;
    ctx.fillText(seg.label, radius - 18, 4);
    ctx.restore();
  }

  const bulbCount = count * 2;
  for (let j = 0; j < bulbCount; j++) {
    const angle = (j * 2 * Math.PI) / bulbCount;
    const bx = cx + Math.cos(angle) * (radius - 7);
    const by = cy + Math.sin(angle) * (radius - 7);

    ctx.beginPath();
    ctx.arc(bx, by, 2.3, 0, 2 * Math.PI);
    ctx.fillStyle = j % 2 === 0 ? "#fde047" : "#7dd3fc";
    ctx.shadowColor = j % 2 === 0 ? "#fbbf24" : "#38bdf8";
    ctx.shadowBlur = 6;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

function drawSpinWheel() {
  drawWheelOnCanvas(document.getElementById("spinWheelCanvas"));
  drawWheelOnCanvas(document.getElementById("loaderSpinWheelCanvas"));
}

function triggerPointerWobble() {
  const ptr = document.querySelector(".spin-hero-card .wheel-pointer");
  if (!ptr) return;
  ptr.classList.remove("tick-wobble");
  void ptr.offsetWidth;
  ptr.classList.add("tick-wobble");
}

async function spinWheel() {
  haptic("medium");
  ensureAudioContext();
  if (!isFirebaseLoaded || !userRef) return showToast("Syncing, please wait...");
  if (isSpinning) return;

  if ((userData.spins || 0) <= 0) {
    return showToast("No spins left! Claim daily bonus or complete tasks on Home.");
  }

  const btnSpin = document.getElementById("btnSpinNow");
  const resultBox = document.getElementById("spinResultBox");
  const canvas = document.getElementById("spinWheelCanvas");
  if (!canvas || !btnSpin) return;

  isSpinning = true;
  btnSpin.disabled = true;
  btnSpin.innerText = "Spinning...";
  if (resultBox) resultBox.classList.remove("show");

  let winIndex, winSeg;
  try {
    const res = await callApi("/api/spin");
    winIndex = (res.winIndex >= 0 && res.winIndex < SPIN_SEGMENTS.length) ? res.winIndex : 0;
    winSeg = res.winSeg;
  } catch (err) {
    isSpinning = false;
    renderSpinPage();
    return showToast(err.message || "Could not start spin.");
  }

  const sliceDeg = 360 / SPIN_SEGMENTS.length;
  const targetMod = (360 - winIndex * sliceDeg) % 360;
  const currentMod = ((currentWheelDeg % 360) + 360) % 360;
  let delta = targetMod - currentMod;
  if (delta < 0) delta += 360;

  const maxJitter = Math.max(4, (sliceDeg / 2) - 4);
  const jitter = (Math.random() * (maxJitter * 2)) - maxJitter;
  currentWheelDeg += (5 * 360) + delta + jitter;
  canvas.style.transform = `rotate(${currentWheelDeg}deg)`;

  const tickDelays = [160, 320, 500, 700, 920, 1170, 1460, 1800, 2200, 2680, 3240, 3850];
  tickDelays.forEach(ms => setTimeout(() => {
    if (!isSpinning) return;
    hapticTick();
    playWheelTickSound();
    triggerPointerWobble();
  }, ms));

  setTimeout(() => {
    haptic("heavy");
    playWinChime();
    const isTonWin = winSeg.type === "ton";

    if (resultBox) {
      resultBox.innerText = isTonWin
        ? `Congratulations! You won ${winSeg.label}.`
        : `Awesome! You received ${winSeg.label}.`;
      resultBox.classList.add("show");
    }

    showWinModal(
      isTonWin ? "TON Reward Won" : "Bonus Spins Won",
      winSeg.label,
      isTonWin
        ? "Credited directly to your withdrawable TON balance."
        : "Extra spins have been added to your spin balance.",
      isTonWin ? getTonSvgIcon(36) : getUiIcon("wheel", 32)
    );

    isSpinning = false;
    renderAll();
  }, 4300);
}

// =========================================================
// 15. Live Leaderboard Logic (Public Node Priority + Safe Fallback)
// =========================================================
function normalizeLeaderboardEntries(snap) {
  const users = [];
  snap.forEach(child => {
    const u = child.val();
    if (u && (u.id || child.key) && !u.isBanned) {
      users.push({
        id: String(u.id || child.key),
        name: u.name || "Telegram Player",
        username: u.username || "",
        totalTonEarned: roundTon(u.totalTonEarned ?? u.tonBalance ?? 0),
        referCount: Number(u.referCount || 0),
        totalSpins: Number(u.totalSpins || 0)
      });
    }
  });
  return users;
}

function loadLeaderboardData() {
  const listEl = document.getElementById("leaderboardList");
  if (!listEl) return;

  // Prefer lightweight public `leaderboard` node if available; fallback safely to `users`
  db.ref("leaderboard").once("value", (lbSnap) => {
    if (lbSnap.exists()) {
      db.ref("leaderboard").on("value", (snap) => {
        cachedLeaderboardUsers = normalizeLeaderboardEntries(snap);
        renderLeaderboardUI();
      });
      return;
    }

    db.ref("users").on("value", (snap) => {
      cachedLeaderboardUsers = normalizeLeaderboardEntries(snap);
      renderLeaderboardUI();
    }, (err) => {
      console.error("Leaderboard Error:", err);
      listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">Failed to load leaderboard.</p>`;
    });
  }, () => {
    db.ref("users").on("value", (snap) => {
      cachedLeaderboardUsers = normalizeLeaderboardEntries(snap);
      renderLeaderboardUI();
    }, (err) => {
      console.error("Leaderboard Error:", err);
      listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">Failed to load leaderboard.</p>`;
    });
  });
}

function switchLeaderboardTab(tab) {
  haptic();
  activeLeaderboardTab = tab;
  document.getElementById("tabLbTon")?.classList.toggle("active", tab === "ton");
  document.getElementById("tabLbRefer")?.classList.toggle("active", tab === "refer");
  renderLeaderboardUI();
}

function renderLeaderboardUI() {
  const podiumEl = document.getElementById("lbPodium");
  const listEl = document.getElementById("leaderboardList");
  if (!podiumEl || !listEl) return;

  if (cachedLeaderboardUsers.length === 0) {
    podiumEl.innerHTML = "";
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:16px 0;">Loading rankings...</p>`;
    return;
  }

  const isTon = activeLeaderboardTab === "ton";

  const sorted = [...cachedLeaderboardUsers].sort((a, b) => {
    if (isTon) {
      if (b.totalTonEarned !== a.totalTonEarned) return b.totalTonEarned - a.totalTonEarned;
      return b.totalSpins - a.totalSpins;
    } else {
      if (b.referCount !== a.referCount) return b.referCount - a.referCount;
      return b.totalTonEarned - a.totalTonEarned;
    }
  });

  const myIdx = sorted.findIndex(u => u.id === USER_ID);
  const myRankText = document.getElementById("myRankText");
  const myScoreLabel = document.getElementById("myScoreLabel");
  const myScoreValue = document.getElementById("myScoreValue");

  if (myRankText && myScoreLabel && myScoreValue) {
    myRankText.innerText = myIdx >= 0 ? `Rank: #${myIdx + 1}` : "Rank: #--";
    myScoreLabel.innerText = isTon ? "Total TON Earned" : "Total Referrals";
    const myTon = roundTon(userData.totalTonEarned ?? userData.tonBalance ?? 0).toFixed(4);
    myScoreValue.innerText = isTon ? `${myTon} TON` : `${userData.referCount || 0} Friends`;
  }

  const top3 = [
    { user: sorted[1], rank: 2, cls: "rank-2", badge: "#2" },
    { user: sorted[0], rank: 1, cls: "rank-1", badge: "#1" },
    { user: sorted[2], rank: 3, cls: "rank-3", badge: "#3" }
  ];

  podiumEl.innerHTML = top3.map(slot => {
    if (!slot.user) {
      return `
        <div class="podium-card ${slot.cls}">
          <div class="podium-crown" style="font-size:12px;font-weight:800;color:var(--text-muted);">${slot.badge}</div>
          <div class="podium-avatar">?</div>
          <div class="podium-name">Open Slot</div>
          <div class="podium-score">--</div>
        </div>
      `;
    }
    const u = slot.user;
    const score = isTon ? `${u.totalTonEarned.toFixed(4)} TON` : `${u.referCount} Refs`;
    const sub = isTon ? `${u.totalSpins} Spins` : `${u.totalTonEarned.toFixed(3)} TON`;
    return `
      <div class="podium-card ${slot.cls}">
        <div class="podium-crown" style="font-size:12px;font-weight:800;color:${slot.rank === 1 ? "#fbbf24" : "#cbd5e1"};">${slot.badge}</div>
        <div class="podium-avatar">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
        <div class="podium-name">${escapeHtml(u.name)}</div>
        <div class="podium-score">${escapeHtml(score)}</div>
        <div class="podium-sub">${escapeHtml(sub)}</div>
      </div>
    `;
  }).join("");

  const rest = sorted.slice(3, 50);
  if (rest.length === 0) {
    listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 0;">More players will appear here as they join.</p>`;
    return;
  }

  listEl.innerHTML = rest.map((u, idx) => {
    const rank = idx + 4;
    const isMe = u.id === USER_ID;
    const score = isTon ? `${u.totalTonEarned.toFixed(4)} TON` : `${u.referCount} Refs`;
    const sub = u.username ? `@${u.username}` : `ID: ${u.id}`;

    return `
      <div class="lb-row ${isMe ? "is-me" : ""}">
        <div class="lb-left">
          <div class="lb-rank-num">#${rank}</div>
          <div class="lb-avatar-sm">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
          <div class="lb-user-meta">
            <div class="lb-user-name">${escapeHtml(u.name)} ${isMe ? "(You)" : ""}</div>
            <div class="lb-user-sub">${escapeHtml(sub)} • ${u.totalSpins} Spins</div>
          </div>
        </div>
        <div class="lb-right">
          <div class="lb-score-val">${escapeHtml(score)}</div>
        </div>
      </div>
    `;
  }).join("");
}

// =========================================================
// 16. Referral Functions
// =========================================================
function copyReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("Bot username is not configured yet.");
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link)
      .then(() => showToast("Referral link copied to clipboard."))
      .catch(() => fallbackCopy(link));
  } else {
    fallbackCopy(link);
  }
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    showToast("Referral link copied to clipboard.");
  } catch (e) {
    showToast("Could not copy link.");
  }
  document.body.removeChild(ta);
}

function shareReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("Bot username is not configured yet.");
  }
  const text = encodeURIComponent(`Spin the Lucky Wheel on ${APP_NAME}, win TON rewards, and claim free daily spins. Join me now:`);
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${text}`;

  if (tg && tg.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
  } else {
    window.open(shareUrl, "_blank");
  }
}

// =========================================================
// 17. TON Connect + Manual Address + Secure TON Withdraw
// =========================================================
function isValidTonAddress(addr) {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(String(addr || "").trim());
}

async function syncTonConnectWalletToServer(wallet) {
  if (!isFirebaseLoaded) {
    pendingTonWallet = wallet;
    return;
  }
  if (isSyncingTonWallet) return;

  isSyncingTonWallet = true;
  try {
    if (wallet && wallet.account && wallet.account.address) {
      hadConnectedTonWallet = true;
      const friendlyAddress = window.TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address);
      if (userData.tonAddress !== friendlyAddress || userData.walletType !== "tonconnect") {
        await callApi("/api/wallet", { tonAddress: friendlyAddress, walletType: "tonconnect" });
        showToast("TON Wallet connected successfully.");
      }
    } else if (hadConnectedTonWallet && userData.walletType === "tonconnect" && userData.tonAddress) {
      hadConnectedTonWallet = false;
      await callApi("/api/wallet", { tonAddress: "", walletType: "" });
      showToast("TON Wallet disconnected.");
    }
  } catch (err) {
    showToast(err.message || "Failed to sync TON wallet.");
  } finally {
    isSyncingTonWallet = false;
  }
}

function initTonConnect() {
  const btnRoot = document.getElementById("ton-connect-btn");
  if (!btnRoot) return;

  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();

  if (tonConnectInitialized && tonConnectUI) {
    if (botUsername) {
      try {
        tonConnectUI.uiOptions = {
          actionsConfiguration: {
            twaReturnUrl: `https://t.me/${botUsername}?startapp=withdraw`
          }
        };
      } catch (e) {}
    }
    return;
  }

  if (!window.TON_CONNECT_UI) {
    if (tonConnectRetryCount < 15) {
      tonConnectRetryCount += 1;
      setTimeout(initTonConnect, 400);
    }
    return;
  }

  tonConnectInitialized = true;
  const manifestUrl = (CONFIG.tonConnectManifestUrl || "").trim()
    ? CONFIG.tonConnectManifestUrl.trim()
    : new URL("tonconnect-manifest.json", window.location.href).href;

  const tcOptions = {
    manifestUrl: manifestUrl,
    buttonRootId: "ton-connect-btn"
  };

  if (botUsername) {
    tcOptions.actionsConfiguration = {
      twaReturnUrl: `https://t.me/${botUsername}?startapp=withdraw`
    };
  }

  tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI(tcOptions);

  tonConnectUI.onStatusChange((wallet) => {
    syncTonConnectWalletToServer(wallet);
  });
}

async function saveManualTonAddress() {
  haptic();
  if (!isFirebaseLoaded) return showToast("Please wait...");

  const input = document.getElementById("manualTonAddress");
  const addr = input.value.trim();

  if (!isValidTonAddress(addr)) {
    return showToast("Enter a valid TON address (48 chars starting with EQ or UQ).");
  }

  try {
    await callApi("/api/wallet", { tonAddress: addr, walletType: "manual" });
    showToast("TON wallet address saved.");
  } catch (e) {
    showToast(e.message || "Failed to save address.");
  }
}

function fillMaxWithdraw() {
  haptic();
  const input = document.getElementById("withdrawAmount");
  if (!input) return;
  input.value = roundTon(userData.tonBalance).toFixed(4);
}

async function submitWithdraw(e) {
  e.preventDefault();
  haptic("medium");
  ensureAudioContext();

  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Syncing data, please wait...");
  if (isWithdrawing) return;

  const tonAddr = (userData.tonAddress || "").trim();
  if (!isValidTonAddress(tonAddr)) {
    return showToast("Please connect or save your TON wallet address first.");
  }

  const minWithdraw = Number(CONFIG.minWithdrawTon || 0.05);
  const amountStr = document.getElementById("withdrawAmount").value.trim();
  const tonAmountNum = roundTon(parseFloat(amountStr));

  if (isNaN(tonAmountNum) || tonAmountNum < minWithdraw) {
    return showToast(`Minimum withdrawal is ${minWithdraw.toFixed(4)} TON.`);
  }

  isWithdrawing = true;
  const submitBtn = document.getElementById("withdrawSubmitBtn");
  submitBtn.disabled = true;
  submitBtn.innerText = "Processing...";

  try {
    await callApi("/api/withdraw", { tonAmount: tonAmountNum });
    document.getElementById("withdrawAmount").value = "";
    playWinChime();
    showWinModal(
      "Withdrawal Requested",
      `${tonAmountNum.toFixed(4)} TON`,
      "Your TON payout request has been queued and will be processed within 1–24 hours.",
      getTonSvgIcon(36)
    );
  } catch (err) {
    showToast(err.message || "Failed to submit withdrawal request.");
  } finally {
    isWithdrawing = false;
    submitBtn.disabled = false;
    submitBtn.innerText = "Submit TON Withdrawal";
  }
}

// =========================================================
// 18. App Bootstrap
// =========================================================
document.addEventListener("DOMContentLoaded", async () => {
  injectDynamicStylesAndLoader();

  if (!USER_ID) {
    renderBlockedScreen(
      "Open Inside Telegram",
      "This Mini App is only available inside Telegram. Please launch it from the official Telegram bot."
    );
    return;
  }

  // Return directly to Withdraw page when redirected back from Telegram Wallet (@wallet)
  const startParam = String(tg?.initDataUnsafe?.start_param || "").trim();
  if (startParam === "withdraw" && !window.location.pathname.endsWith("withdraw.html")) {
    markAppEntered();
    window.location.replace("withdraw.html");
    return;
  }

  hydrateUiFromSessionCache();
  rebuildMergedTasks();
  drawSpinWheel();
  renderAll();
  fetchLiveTonPrice();

  initDynamicTasksListener();
  await initFirebaseConfigListener();
  if (!CONFIG.maintenanceMode) {
    await initUserInFirebase();
    loadLeaderboardData();
    loadPublicPayoutsData();
  } else {
    hideSpinLoader(true);
  }
});
