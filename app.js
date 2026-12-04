// =========================================================
// 1. Firebase Initialization (Fast Read-Only Client Mode)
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

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}
const db = firebase.database();

// =========================================================
// 2. Dual Split API Architecture (100% Secure Service Split)
// =========================================================
// Worker 1 (CORE): Auth, Bot-Start, Spin, Wallet, Withdraw, Deposit, Promote Escrow
// Worker 2 (REWARDS): Daily Bonus, Ads, Tasks, Real-Time Join, Proof Submit/Review
const API_NODES = {
  core: "https://security-domen-4cea.mh3755904.workers.dev",
  rewards: "https://icy-unit-1ee7.mh3755904.workers.dev"
};

const CORE_ENDPOINTS = new Set([
  "/api/init-user",
  "/api/verify-start",
  "/api/spin",
  "/api/wallet",
  "/api/withdraw",
  "/api/deposit/verify",
  "/api/promote/create",
  "/api/promote/manage"
]);

const inFlightRequests = new Map();

function normalizeBaseUrl(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(clean) && !clean.includes("YOUR-SECOND-WORKER") ? clean : "";
}

function getSplitApiTargets(endpoint) {
  const cfgNodes = CONFIG?.apiNodes || {};
  const coreUrl = normalizeBaseUrl(cfgNodes.core || API_NODES.core);
  const rewardsUrl = normalizeBaseUrl(cfgNodes.rewards || API_NODES.rewards);
  const extraUrls = Array.isArray(CONFIG?.workerUrls) ? CONFIG.workerUrls.map(normalizeBaseUrl).filter(Boolean) : [];

  const isCoreRoute = CORE_ENDPOINTS.has(endpoint);
  const primaryNode = isCoreRoute ? "core" : "rewards";
  const primaryUrl = isCoreRoute ? coreUrl : rewardsUrl;
  const secondaryUrl = isCoreRoute ? rewardsUrl : coreUrl;

  const ordered = [primaryUrl, secondaryUrl, ...extraUrls].filter(Boolean);
  return {
    node: primaryNode,
    urls: Array.from(new Set(ordered))
  };
}

function generateRequestNonce() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const arr = new Uint8Array(16);
      window.crypto.getRandomValues(arr);
      return Array.from(arr, b => b.toString(16).padStart(2, "0")).join("");
    }
  } catch (e) {}
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function fetchWithTimeout(url, options, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callApi(endpoint, body = {}, options = {}) {
  if (!tg?.initData) {
    throw new Error("Telegram authentication required. Please relaunch from bot.");
  }

  const lockKey = options.lockKey || endpoint;
  if (!options.allowConcurrent && inFlightRequests.has(lockKey)) {
    throw new Error("Please wait, previous request is still processing...");
  }

  const { node, urls } = getSplitApiTargets(endpoint);
  if (urls.length === 0) {
    throw new Error("Backend API URL is not configured.");
  }

  const nonce = generateRequestNonce();
  const reqTs = String(getServerNow());
  const timeoutMs = Number(options.timeoutMs || 9000);

  const runRequest = (async () => {
    let lastError = null;

    for (let i = 0; i < urls.length; i++) {
      const baseUrl = urls[i];
      let res;

      try {
        res = await fetchWithTimeout(`${baseUrl}${endpoint}`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Telegram-Init-Data": tg.initData,
            "X-Request-Id": nonce,
            "X-Request-Ts": reqTs,
            "X-Api-Node": node
          },
          body: JSON.stringify(body)
        }, timeoutMs);
      } catch (err) {
        lastError = new Error(
          err?.name === "AbortError"
            ? "Server response timed out. Please try again."
            : "Network error. Please check your internet connection."
        );
        if (i < urls.length - 1) continue;
        throw lastError;
      }

      const data = await res.json().catch(() => ({}));

      if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 422) {
        throw new Error(data.error || "Security validation failed.");
      }

      if ((res.status === 404 || res.status === 429 || res.status >= 500) && i < urls.length - 1) {
        lastError = new Error(data.error || "Switching API node...");
        continue;
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Server request failed. Please try again.");
      }

      return data;
    }

    throw lastError || new Error("Server request failed. Please try again.");
  })();

  inFlightRequests.set(lockKey, runRequest);
  try {
    return await runRequest;
  } finally {
    inFlightRequests.delete(lockKey);
  }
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

const DEFAULT_PROMOTE_PRICING = {
  minDepositTon: 0.05,
  minClicks: 10,
  maxClicks: 5000,
  costPerClickByReward: {
    "1": 0.002,
    "2": 0.0035,
    "3": 0.005
  },
  joinMultiplier: 1.5
};

const DEFAULT_CONFIG = {
  botUsername: "",
  requireBotStart: true,
  adsgramBlockId: "",
  adsgramTaskBlockId: "",
  monetagZoneId: "",
  adsterraDirectLink: "",
  adsterraBannerKey: "",
  telegramChannelUrl: "",
  payoutChannelUrl: "",
  supportUrl: "",
  tonConnectManifestUrl: "",
  treasuryTonAddress: "",
  noticeText: "Claim free daily check-in spins, play the Lucky Wheel to win TON rewards, and promote your own channels, bots or websites!",
  maintenanceMode: false,
  maintenanceMessage: "Scheduled maintenance is currently in progress. Please check back shortly.",
  welcomeSpins: 3,
  minWithdrawTon: 0.05,
  promotePricing: DEFAULT_PROMOTE_PRICING,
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
    if (typeof tg.disableVerticalSwipes === "function") {
      tg.disableVerticalSwipes();
    }
    tg.setHeaderColor("#060a14");
    tg.setBackgroundColor("#060a14");
  } catch (e) {}
}

const tgUser = (tg && tg.initData && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id)
  ? tg.initDataUnsafe.user
  : null;

const USER_ID = tgUser ? String(tgUser.id) : null;
const userRef = USER_ID ? db.ref(`users/${USER_ID}`) : null;
const INITIAL_START_PARAM = String(tg?.initDataUnsafe?.start_param || "").trim();
const PENDING_REF_CODE = INITIAL_START_PARAM.startsWith("ref_") ? INITIAL_START_PARAM : "";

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
  adBalance: 0,
  totalTonEarned: 0,
  totalSpins: 0,
  totalTasks: 0,
  referCount: 0,
  referredBy: null,
  botStarted: undefined,
  isBanned: false,
  lastDailyClaim: 0,
  lastResetDate: "",
  dailyCounts: { adsgram: 0, monetag: 0, adsterra: 0 },
  completedSocial: {},
  submittedProofs: {},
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
let isAdsgramRunning = false;
let isMonetagRunning = false;
let isTgTaskRunning = false;
let runningDynamicTasks = {};
let openedJoinTasks = {};
let currentWheelDeg = 0;
let activeLeaderboardTab = "ton";
let cachedLeaderboardUsers = [];
let cachedPublicPayouts = [];
let cachedAllPaidPayouts = [];
let cachedPaymentLeaderboard = [];
let totalCommunityPaidTon = 0;
let totalCommunityPaidCount = 0;
let firebaseRootTasks = [];
let cachedMergedTasks = [];
let adsgramController = null;
let loadedMonetagZone = "";
let loadedBannerKey = "";
let tonUsdPrice = 0;
let renderRafId = null;

// Promote & Proof Modal States
let activePromoteSubTab = "create";
let selectedPromoteCategory = "tg_join";
let selectedPayWallet = "adBalance";
let currentProofTaskId = "";
let currentProofScreenshotData = "";
let currentCodeTaskId = "";
let currentReviewTaskId = "";
let reviewProofsListenerRef = null;
let cachedReviewProofs = [];

let isConfigListening = false;
let isTasksListening = false;
let isLeaderboardListening = false;
let isPayoutsListening = false;
let isUserListening = false;

let tonConnectInitialized = false;
let tonConnectUI = null;
let tonConnectRetryCount = 0;
let pendingTonWallet = undefined;
let hadConnectedTonWallet = false;
let isSyncingTonWallet = false;

// =========================================================
// 5. Realistic Audio Engine (Zero External Files)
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
    osc.frequency.setValueAtTime(780, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.03);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.034);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.038);
  } catch (e) {}
}

function playWinChime() {
  const ctx = ensureAudioContext();
  if (!ctx) return;
  try {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.09, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.28);
    });
  } catch (e) {}
}

function toggleSoundMute() {
  haptic("light");
  isSoundMuted = !isSoundMuted;
  try { localStorage.setItem("lw_sound_muted", isSoundMuted ? "1" : "0"); } catch (e) {}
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
// 6. Lightweight Confetti Explosion (Zero Lag)
// =========================================================
function launchConfetti() {
  let canvas = document.getElementById("confettiCanvas");
  if (!canvas && document.body) {
    canvas = document.createElement("canvas");
    canvas.id = "confettiCanvas";
    canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:10000;";
    document.body.appendChild(canvas);
  }
  if (!canvas) return;

  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#38bdf8", "#fbbf24", "#34d399", "#a78bfa", "#f472b6", "#ffffff"];
  const particles = Array.from({ length: 64 }, () => ({
    x: window.innerWidth / 2 + (Math.random() - 0.5) * 60,
    y: window.innerHeight * 0.42,
    vx: (Math.random() - 0.5) * 13,
    vy: (Math.random() * -12) - 4,
    size: Math.random() * 6 + 4,
    rot: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.25,
    color: colors[Math.floor(Math.random() * colors.length)],
    life: 1
  }));

  function frame() {
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    let alive = false;

    for (const p of particles) {
      if (p.life <= 0) continue;
      alive = true;
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.34;
      p.vx *= 0.985;
      p.rot += p.vRot;
      p.life -= 0.015;

      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    }

    if (alive) {
      requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }
  requestAnimationFrame(frame);
}

// =========================================================
// 7. Live TON / USD Price Fetcher (Cached 5 Mins, Non-Blocking)
// =========================================================
async function fetchLiveTonPrice() {
  try {
    const cachedRaw = localStorage.getItem("lw_ton_usd");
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
    const res = await fetchWithTimeout("https://tonapi.io/v2/rates?tokens=ton&currencies=usd", {}, 3500);
    if (res.ok) {
      const json = await res.json();
      fetchedPrice = Number(json?.rates?.TON?.prices?.USD || 0);
    }
  } catch (e) {}

  if (!fetchedPrice) {
    try {
      const res = await fetchWithTimeout("https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd", {}, 3500);
      if (res.ok) {
        const json = await res.json();
        fetchedPrice = Number(json?.["the-open-network"]?.usd || 0);
      }
    } catch (e) {}
  }

  if (fetchedPrice > 0) {
    tonUsdPrice = fetchedPrice;
    try {
      localStorage.setItem("lw_ton_usd", JSON.stringify({ price: fetchedPrice, ts: Date.now() }));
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

  const ratePill = document.getElementById("liveTonRatePill");
  if (ratePill) ratePill.innerText = `1 TON ≈ $${tonUsdPrice.toFixed(2)}`;
}

// =========================================================
// 8. Instant Cache, Super Styles, Promote & Proof Modals
// =========================================================
const loaderStartTime = Date.now();
let loaderHideScheduled = false;
let hasHydratedCache = false;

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
  try { sessionStorage.setItem("spinton_entered", "1"); } catch (e) {}
}

function saveUiCache() {
  try {
    if (USER_ID) {
      localStorage.setItem(`lw_cache_user_${USER_ID}`, JSON.stringify(userData));
    }
    localStorage.setItem("lw_cache_config", JSON.stringify(CONFIG));
    localStorage.setItem("lw_cache_segments", JSON.stringify(SPIN_SEGMENTS));
    localStorage.setItem("lw_cache_tasks", JSON.stringify(firebaseRootTasks));
  } catch (e) {}
}

function hydrateUiFromCache() {
  try {
    const cachedCfg = localStorage.getItem("lw_cache_config");
    const cachedSegs = localStorage.getItem("lw_cache_segments");
    const cachedTasks = localStorage.getItem("lw_cache_tasks");
    const cachedUsr = USER_ID ? localStorage.getItem(`lw_cache_user_${USER_ID}`) : null;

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
      if (String(parsedUsr.id) === USER_ID) {
        userData = { ...userData, ...parsedUsr };
        hasHydratedCache = true;
      }
    }
  } catch (e) {}
}

const SHOW_ENTRY_LOADER = !isInternalNavigation();

function injectDynamicStylesAndOverlays() {
  if (!document.getElementById("dynamicEnhancementStyles")) {
    const style = document.createElement("style");
    style.id = "dynamicEnhancementStyles";
    style.textContent = `
      #appSpinLoader {
        position: fixed; inset: 0; width: 100vw; height: 100dvh;
        background: radial-gradient(circle at 20% 15%, rgba(56, 189, 248, 0.22), transparent 45%),
          radial-gradient(circle at 80% 80%, rgba(139, 92, 246, 0.22), transparent 45%), #070b16;
        z-index: 99999; display: flex; flex-direction: column; align-items: center; justify-content: center;
        padding: 24px; gap: 20px; transition: opacity 0.28s ease, visibility 0.28s ease;
      }
      #appSpinLoader.hidden { opacity: 0; visibility: hidden; pointer-events: none; }
      #loaderSpinWheelCanvas { width: 100%; height: 100%; display: block; animation: appLoaderRotate 1.2s linear infinite; will-change: transform; }
      .spin-loader-glow {
        position: absolute; inset: -20px; border-radius: 50%;
        background: radial-gradient(circle, rgba(56, 189, 248, 0.36), rgba(139, 92, 246, 0.2) 55%, transparent 72%);
        filter: blur(16px); pointer-events: none;
      }
      .spin-loader-title {
        font-size: 21px; font-weight: 800;
        background: linear-gradient(90deg, #38bdf8, #a78bfa, #fbbf24);
        -webkit-background-clip: text; -webkit-text-fill-color: transparent; text-align: center;
      }
      .spin-loader-sub { font-size: 13px; color: #cbd5e1; text-align: center; margin-top: 6px; }
      @keyframes appLoaderRotate { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }

      /* ===== PROMOTE & SELF-SERVE CAMPAIGN HUB ===== */
      .promote-cta-card {
        background: linear-gradient(135deg, rgba(14, 165, 233, 0.16), rgba(139, 92, 246, 0.18));
        border: 1px solid rgba(56, 189, 248, 0.36);
        border-top: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 18px;
        padding: 14px;
        margin-bottom: 13px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        box-shadow: 0 10px 26px rgba(14, 165, 233, 0.14);
      }
      .promote-cta-left { display: flex; align-items: center; gap: 11px; min-width: 0; flex: 1; }
      .promote-cta-icon {
        width: 44px; height: 44px; border-radius: 13px; flex-shrink: 0;
        background: linear-gradient(135deg, #38bdf8, #6366f1);
        color: #fff; display: flex; align-items: center; justify-content: center;
        box-shadow: 0 6px 16px rgba(56, 189, 248, 0.35);
      }
      .promote-cta-title { font-size: 13.5px; font-weight: 800; color: #f8fafc; }
      .promote-cta-sub { font-size: 11.5px; color: #cbd5e1; margin-top: 2px; line-height: 1.35; }

      .sheet-overlay {
        position: fixed; inset: 0; background: rgba(4, 7, 16, 0.84);
        backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px);
        z-index: 9500; display: none; align-items: flex-end; justify-content: center;
        padding: 0;
      }
      .sheet-overlay.show { display: flex; }
      .sheet-panel {
        width: 100%; max-width: 480px; max-height: 92dvh;
        background: linear-gradient(180deg, #0f172a 0%, #070b16 100%);
        border: 1px solid rgba(56, 189, 248, 0.3);
        border-bottom: none; border-radius: 24px 24px 0 0;
        padding: 16px 15px calc(22px + env(safe-area-inset-bottom));
        overflow-y: auto; -webkit-overflow-scrolling: touch;
        box-shadow: 0 -12px 40px rgba(0, 0, 0, 0.65);
        animation: sheetSlideUp 0.22s ease-out;
      }
      @keyframes sheetSlideUp {
        from { transform: translateY(30px); opacity: 0; }
        to { transform: translateY(0); opacity: 1; }
      }
      .sheet-header {
        display: flex; align-items: center; justify-content: space-between;
        padding-bottom: 12px; margin-bottom: 12px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
        position: sticky; top: -16px; background: #0f172a; z-index: 5; padding-top: 4px;
      }
      .sheet-title { font-size: 16px; font-weight: 800; color: #f8fafc; display: flex; align-items: center; gap: 8px; }
      .sheet-close-btn {
        width: 32px; height: 32px; border-radius: 50%; border: 1px solid rgba(148, 163, 184, 0.25);
        background: rgba(30, 41, 59, 0.8); color: #cbd5e1; font-size: 16px; font-weight: 700;
        cursor: pointer; display: flex; align-items: center; justify-content: center;
      }

      .sub-tabs-bar {
        display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px;
        background: rgba(6, 10, 20, 0.88); border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 13px; padding: 4px; margin-bottom: 14px;
      }
      .sub-tab-btn {
        border: none; border-radius: 9px; padding: 9px 6px; font-size: 11.5px; font-weight: 700;
        background: transparent; color: #94a3b8; cursor: pointer; transition: all 0.15s;
      }
      .sub-tab-btn.active {
        background: linear-gradient(135deg, #38bdf8, #2563eb); color: #fff;
      }

      .cat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-bottom: 12px; }
      .cat-chip {
        text-align: left; padding: 9px 10px; border-radius: 12px;
        background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(148, 163, 184, 0.2);
        color: #cbd5e1; cursor: pointer; transition: all 0.15s;
      }
      .cat-chip.active {
        background: rgba(56, 189, 248, 0.16); border-color: #38bdf8; color: #f8fafc;
        box-shadow: 0 0 0 1px rgba(56, 189, 248, 0.35);
      }
      .cat-chip-name { font-size: 11.5px; font-weight: 800; display: block; }
      .cat-chip-tag { font-size: 10px; color: #34d399; font-weight: 600; margin-top: 2px; display: block; }

      .wallet-choice-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
      .wallet-choice-card {
        padding: 10px; border-radius: 12px; text-align: left; cursor: pointer;
        background: rgba(6, 10, 20, 0.78); border: 1px solid rgba(148, 163, 184, 0.2);
        color: #cbd5e1;
      }
      .wallet-choice-card.active {
        background: rgba(16, 185, 129, 0.14); border-color: #34d399; color: #f8fafc;
      }
      .wallet-choice-lbl { font-size: 10.5px; color: #94a3b8; font-weight: 600; }
      .wallet-choice-val { font-size: 13px; font-weight: 800; color: #7dd3fc; margin-top: 3px; }

      .cost-summary-box {
        background: linear-gradient(135deg, rgba(16, 185, 129, 0.12), rgba(56, 189, 248, 0.12));
        border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 13px;
        padding: 11px 13px; margin-bottom: 12px; font-size: 12px;
      }
      .cost-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px; color: #cbd5e1; }
      .cost-row:last-child { margin-bottom: 0; padding-top: 6px; border-top: 1px solid rgba(148, 163, 184, 0.16); font-weight: 800; color: #f8fafc; font-size: 13.5px; }

      .verify-badge {
        display: inline-flex; align-items: center; gap: 4px; font-size: 10px; font-weight: 700;
        padding: 2px 7px; border-radius: 999px; margin-top: 4px; margin-left: 4px;
      }
      .vb-auto { background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.35); color: #7dd3fc; }
      .vb-proof { background: rgba(251, 191, 36, 0.14); border: 1px solid rgba(251, 191, 36, 0.35); color: #fde047; }
      .vb-pending { background: rgba(245, 158, 11, 0.18); border: 1px solid rgba(245, 158, 11, 0.45); color: #fbbf24; }
      .vb-rejected { background: rgba(239, 68, 68, 0.16); border: 1px solid rgba(239, 68, 68, 0.45); color: #f87171; }

      .proof-upload-box {
        border: 1.5px dashed rgba(56, 189, 248, 0.45); border-radius: 14px;
        background: rgba(6, 10, 20, 0.72); padding: 14px; text-align: center;
        cursor: pointer; margin-bottom: 12px;
      }
      .proof-preview-img {
        max-width: 100%; max-height: 220px; border-radius: 10px;
        margin-top: 8px; border: 1px solid rgba(148, 163, 184, 0.25); object-fit: contain;
      }

      .campaign-card {
        background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148, 163, 184, 0.18);
        border-radius: 15px; padding: 12px; margin-bottom: 10px;
      }
      .campaign-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
      .proof-review-item {
        background: rgba(6, 10, 20, 0.85); border: 1px solid rgba(148, 163, 184, 0.2);
        border-radius: 14px; padding: 12px; margin-bottom: 10px;
      }
      .info-alert-box {
        background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.3);
        border-radius: 11px; padding: 9px 11px; font-size: 11.5px; color: #bae6fd;
        line-height: 1.45; margin-bottom: 11px;
      }

      /* ===== SPIN SUPER GETUP & CORE OVERLAYS ===== */
      .spin-hero-card.super-getup {
        background:
          radial-gradient(circle at 50% 0%, rgba(251, 191, 36, 0.16), transparent 45%),
          radial-gradient(circle at 15% 40%, rgba(56, 189, 248, 0.18), transparent 52%),
          radial-gradient(circle at 85% 40%, rgba(139, 92, 246, 0.16), transparent 52%),
          rgba(12, 20, 38, 0.9);
        border: 1px solid rgba(56, 189, 248, 0.28);
        border-top: 1px solid rgba(251, 191, 36, 0.42);
        box-shadow: 0 20px 44px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.14);
        position: relative; overflow: hidden;
      }
      .spin-pro-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
      .spin-pro-badge {
        display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
        font-size: 10.5px; font-weight: 800; letter-spacing: 0.6px; text-transform: uppercase;
        color: #fde047; background: linear-gradient(90deg, rgba(251, 191, 36, 0.18), rgba(245, 158, 11, 0.1));
        border: 1px solid rgba(251, 191, 36, 0.42);
      }
      .spin-live-dot { width: 7px; height: 7px; border-radius: 50%; background: #34d399; box-shadow: 0 0 8px #34d399; animation: pulseLiveDot 1.4s ease-in-out infinite; }
      @keyframes pulseLiveDot { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(1.35); opacity: 0.65; } }
      .spin-quick-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 7px; margin-bottom: 16px; }
      .spin-qstat-box { background: rgba(6, 10, 20, 0.72); border: 1px solid rgba(148, 163, 184, 0.16); border-radius: 12px; padding: 8px 6px; text-align: center; }
      .spin-qstat-val { font-size: 13px; font-weight: 800; color: #f8fafc; font-variant-numeric: tabular-nums; }
      .spin-qstat-lbl { font-size: 10px; color: #94a3b8; margin-top: 2px; font-weight: 600; }
      .wheel-pointer.tick-wobble { animation: pointerWobble 0.11s ease-out; transform-origin: top center; }
      @keyframes pointerWobble { 0% { transform: translateX(-50%) rotate(0deg); } 45% { transform: translateX(-50%) rotate(-16deg); } 100% { transform: translateX(-50%) rotate(0deg); } }

      .lb-tabs.three-tabs { grid-template-columns: repeat(3, 1fr); }
      .lb-tabs.three-tabs .lb-tab-btn { font-size: 11px; padding: 9px 6px; }
      .payout-summary-banner { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px; }
      .payout-sum-card {
        background: linear-gradient(135deg, rgba(16, 185, 129, 0.15), rgba(14, 165, 233, 0.12));
        border: 1px solid rgba(52, 211, 153, 0.35); border-radius: 14px; padding: 10px 12px; text-align: center;
      }
      .payout-sum-val { font-size: 15px; font-weight: 800; color: #34d399; font-variant-numeric: tabular-nums; }
      .payout-sum-lbl { font-size: 10.5px; color: #cbd5e1; margin-top: 2px; font-weight: 600; }

      #botStartGateOverlay {
        position: fixed; inset: 0;
        background: radial-gradient(circle at 20% 15%, rgba(56, 189, 248, 0.2), transparent 45%),
          radial-gradient(circle at 80% 80%, rgba(16, 185, 129, 0.16), transparent 45%), rgba(6, 10, 20, 0.96);
        backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); z-index: 9998;
        display: flex; align-items: center; justify-content: center; padding: 20px;
      }
      .bot-gate-card {
        width: 100%; max-width: 370px;
        background: linear-gradient(180deg, rgba(20, 31, 56, 0.96), rgba(11, 18, 34, 0.98));
        border: 1px solid rgba(56, 189, 248, 0.35); border-top: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 24px; padding: 26px 20px; text-align: center; box-shadow: 0 24px 54px rgba(0, 0, 0, 0.65);
      }
      .bot-gate-icon {
        width: 68px; height: 68px; margin: 0 auto 14px; border-radius: 22px;
        background: linear-gradient(135deg, rgba(56, 189, 248, 0.22), rgba(16, 185, 129, 0.22));
        border: 1px solid rgba(56, 189, 248, 0.45); color: #38bdf8;
        display: flex; align-items: center; justify-content: center;
      }
      .bot-gate-steps {
        text-align: left; background: rgba(6, 10, 20, 0.72); border: 1px solid rgba(148, 163, 184, 0.16);
        border-radius: 14px; padding: 12px 14px; margin: 14px 0 18px; font-size: 12px; color: #cbd5e1; line-height: 1.65;
      }

      #winModalOverlay {
        position: fixed; inset: 0; background: rgba(5, 8, 17, 0.78); backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px); z-index: 9999; display: flex; align-items: center;
        justify-content: center; padding: 20px; opacity: 0; visibility: hidden;
        transition: opacity 0.22s ease, visibility 0.22s ease;
      }
      #winModalOverlay.show { opacity: 1; visibility: visible; }
      .win-modal-card {
        width: 100%; max-width: 340px;
        background: linear-gradient(180deg, rgba(30, 41, 68, 0.96), rgba(15, 23, 42, 0.98));
        border: 1px solid rgba(56, 189, 248, 0.35); border-top: 1px solid rgba(255, 255, 255, 0.24);
        border-radius: 22px; padding: 26px 20px 20px; text-align: center;
        box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6), 0 0 35px rgba(56, 189, 248, 0.2);
        transform: scale(0.92) translateY(10px); transition: transform 0.24s cubic-bezier(0.2, 0.9, 0.3, 1.15);
        position: relative; overflow: hidden;
      }
      #winModalOverlay.show .win-modal-card { transform: scale(1) translateY(0); }
      .win-modal-glow {
        position: absolute; top: -40px; left: 50%; transform: translateX(-50%); width: 180px; height: 120px;
        background: radial-gradient(circle, rgba(251, 191, 36, 0.38), rgba(56, 189, 248, 0.15) 60%, transparent 80%);
        filter: blur(18px); pointer-events: none;
      }
      .win-modal-icon {
        width: 66px; height: 66px; margin: 0 auto 14px; border-radius: 20px;
        background: linear-gradient(135deg, rgba(56, 189, 248, 0.22), rgba(139, 92, 246, 0.24));
        border: 1px solid rgba(125, 211, 252, 0.4); display: flex; align-items: center;
        justify-content: center; font-size: 32px; position: relative;
      }
      .win-modal-title { font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 1px; color: #38bdf8; margin-bottom: 6px; }
      .win-modal-prize {
        font-size: 28px; font-weight: 800;
        background: linear-gradient(90deg, #ffffff, #7dd3fc, #fbbf24);
        -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin-bottom: 8px;
      }
      .win-modal-desc { font-size: 12.5px; color: #cbd5e1; margin-bottom: 18px; line-height: 1.5; }
    `;
    document.head.appendChild(style);
  }

  if (SHOW_ENTRY_LOADER && !hasHydratedCache && !document.getElementById("appSpinLoader") && document.body) {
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

  injectPromoteAndProofModals();
}

function injectPromoteAndProofModals() {
  if (!document.body) return;

  // 1. Self-Serve Promote & TON Deposit Sheet Modal
  if (!document.getElementById("promoteHubOverlay")) {
    const hub = document.createElement("div");
    hub.id = "promoteHubOverlay";
    hub.className = "sheet-overlay";
    hub.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-header">
          <div class="sheet-title">${getUiIcon("megaphone", 18)} <span>Promote & Deposit Hub</span></div>
          <button type="button" class="sheet-close-btn" onclick="closePromoteHub()">✕</button>
        </div>

        <div class="sub-tabs-bar">
          <button type="button" id="promTabCreate" class="sub-tab-btn active" onclick="switchPromoteSubTab('create')">Create Task</button>
          <button type="button" id="promTabDeposit" class="sub-tab-btn" onclick="switchPromoteSubTab('deposit')">Deposit TON</button>
          <button type="button" id="promTabMine" class="sub-tab-btn" onclick="switchPromoteSubTab('mine')">My Campaigns</button>
        </div>

        <!-- SUB-TAB 1: CREATE CAMPAIGN -->
        <div id="promoteSubCreate">
          <form onsubmit="submitPromoteCampaign(event)">
            <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:6px; font-weight:700;">1. Select Task & Verification Type</div>
            <div class="cat-grid">
              <button type="button" class="cat-chip active" data-cat="tg_join" onclick="selectPromoteCategory('tg_join')">
                <span class="cat-chip-name">TG Channel / Group</span>
                <span class="cat-chip-tag">Real-Time Join Check</span>
              </button>
              <button type="button" class="cat-chip" data-cat="tg_view_code" onclick="selectPromoteCategory('tg_view_code')">
                <span class="cat-chip-name">TG Post View (Code)</span>
                <span class="cat-chip-tag">Instant Code Verify</span>
              </button>
              <button type="button" class="cat-chip" data-cat="website" onclick="selectPromoteCategory('website')">
                <span class="cat-chip-name">Website / Direct Link</span>
                <span class="cat-chip-tag">Timer Visit</span>
              </button>
              <button type="button" class="cat-chip" data-cat="proof_custom" onclick="selectPromoteCategory('proof_custom')">
                <span class="cat-chip-name">YouTube / X / Bot / View</span>
                <span class="cat-chip-tag">Screenshot Proof</span>
              </button>
            </div>

            <div id="promoteCategoryNotice" class="info-alert-box"></div>

            <div class="form-group">
              <label>Task Title</label>
              <input type="text" id="promTitle" class="form-control" maxlength="48" placeholder="e.g., Join Official TON News Channel" required />
            </div>

            <div class="form-group">
              <label id="promUrlLabel">Target Channel Link or @Username</label>
              <input type="text" id="promUrl" class="form-control" maxlength="220" placeholder="https://t.me/yourchannel or @yourchannel" required />
            </div>

            <div class="form-group">
              <label>Short Instructions for Users</label>
              <input type="text" id="promDesc" class="form-control" maxlength="90" placeholder="e.g., Join channel & stay subscribed" required />
            </div>

            <div class="form-group" id="promSecretCodeGroup" style="display:none;">
              <label>Secret Word / Code Inside Your Post</label>
              <input type="text" id="promSecretCode" class="form-control" maxlength="24" placeholder="e.g., TON778" />
            </div>

            <div class="form-group" id="promProofInstrGroup" style="display:none;">
              <label>Required Proof Instructions</label>
              <input type="text" id="promProofInstr" class="form-control" maxlength="120" placeholder="e.g., Upload screenshot showing you subscribed or viewed post" />
            </div>

            <div class="form-group" id="promWaitGroup" style="display:none;">
              <label>Required Stay Time (Seconds)</label>
              <select id="promWaitSeconds" class="form-control">
                <option value="5">5 Seconds</option>
                <option value="10">10 Seconds</option>
                <option value="15" selected>15 Seconds</option>
                <option value="30">30 Seconds</option>
              </select>
            </div>

            <div class="grid-2" style="margin-bottom:10px;">
              <div class="form-group" style="margin-bottom:0;">
                <label>User Reward</label>
                <select id="promRewardSpins" class="form-control" onchange="updatePromoteCostPreview()">
                  <option value="1">+1 Spin</option>
                  <option value="2">+2 Spins</option>
                  <option value="3">+3 Spins</option>
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label>Total Completions</label>
                <input type="number" id="promMaxClicks" class="form-control" value="50" min="10" max="5000" oninput="updatePromoteCostPreview()" required />
              </div>
            </div>

            <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:6px; font-weight:700;">2. Choose Payment Wallet</div>
            <div class="wallet-choice-grid">
              <button type="button" id="payWithAdBalBtn" class="wallet-choice-card active" onclick="selectPayWallet('adBalance')">
                <div class="wallet-choice-lbl">Ad Deposit Balance</div>
                <div class="wallet-choice-val" id="promAdBalVal">0.0000 TON</div>
              </button>
              <button type="button" id="payWithTonBalBtn" class="wallet-choice-card" onclick="selectPayWallet('tonBalance')">
                <div class="wallet-choice-lbl">Earned TON Balance</div>
                <div class="wallet-choice-val" id="promTonBalVal">0.0000 TON</div>
              </button>
            </div>

            <div class="cost-summary-box" id="promCostBox"></div>

            <div id="promLowBalanceAction" style="display:none; margin-bottom:10px;">
              <button type="button" id="promQuickDepositBtn" class="btn btn-warning" onclick="goToDepositWithNeeded()">
                Low Balance — Deposit TON Now
              </button>
            </div>

            <button type="submit" id="promSubmitBtn" class="btn btn-primary">Launch Campaign Now</button>
          </form>
        </div>

        <!-- SUB-TAB 2: DEPOSIT TON -->
        <div id="promoteSubDeposit" style="display:none;">
          <div class="wallet-choice-grid">
            <div class="wallet-choice-card">
              <div class="wallet-choice-lbl">Ad Deposit Balance</div>
              <div class="wallet-choice-val" id="depAdBalVal">0.0000 TON</div>
            </div>
            <div class="wallet-choice-card">
              <div class="wallet-choice-lbl">Earned TON Balance</div>
              <div class="wallet-choice-val" id="depTonBalVal">0.0000 TON</div>
            </div>
          </div>

          <div class="card" style="padding:13px; margin-bottom:12px;">
            <div class="section-title" style="margin-bottom:8px;">
              <span>Instant Deposit via TON Connect</span>
              <span class="wallet-badge" id="depWalletStatusBadge">Wallet</span>
            </div>
            <div class="form-group" style="margin-bottom:8px;">
              <label>Deposit Amount (TON)</label>
              <input type="number" id="depositTonAmount" class="form-control" step="0.01" min="0.05" value="0.25" />
              <div class="preset-chips">
                <button type="button" class="preset-chip" onclick="setDepositAmount(0.1)">0.10 TON</button>
                <button type="button" class="preset-chip" onclick="setDepositAmount(0.25)">0.25 TON</button>
                <button type="button" class="preset-chip" onclick="setDepositAmount(0.5)">0.50 TON</button>
                <button type="button" class="preset-chip" onclick="setDepositAmount(1)">1.00 TON</button>
              </div>
            </div>
            <button type="button" id="btnTonConnectDeposit" class="btn btn-primary" onclick="depositViaTonConnect()">
              Pay & Deposit via TON Connect
            </button>
          </div>

          <div class="card" style="padding:13px; margin-bottom:0;">
            <div class="section-title" style="margin-bottom:6px;">
              <span>Manual TON Transfer Verification</span>
            </div>
            <p style="font-size:11.5px; color:var(--text-muted); line-height:1.45; margin-bottom:8px;">
              Or send TON directly to the Treasury address below with comment <strong style="color:#fde047;" id="depMemoCode">DEP-0</strong>, then paste your transaction hash to verify:
            </p>
            <div class="wallet-status-box" style="margin-bottom:10px;">
              <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
                <span style="font-size:10.5px; color:var(--text-muted);">Treasury TON Address:</span>
                <button type="button" class="copy-mini-btn" onclick="copyTreasuryAddress()">Copy</button>
              </div>
              <div id="depTreasuryDisplay" style="font-size:11.5px; font-weight:700; color:#7dd3fc; word-break:break-all;">Loading...</div>
            </div>
            <div style="display:flex; gap:8px;">
              <input type="text" id="manualDepositTxHash" class="form-control" placeholder="Paste TON TX Hash or Tonviewer link" />
              <button type="button" id="btnVerifyManualDeposit" class="btn btn-accent btn-sm" onclick="verifyManualDeposit()">Verify</button>
            </div>
          </div>
        </div>

        <!-- SUB-TAB 3: MY CAMPAIGNS -->
        <div id="promoteSubMine" style="display:none;">
          <div id="myCampaignsList"></div>
        </div>
      </div>
    `;
    hub.addEventListener("click", (e) => { if (e.target === hub) closePromoteHub(); });
    document.body.appendChild(hub);
  }

  // 2. Submit Screenshot / Text Proof Modal
  if (!document.getElementById("proofSubmitOverlay")) {
    const pm = document.createElement("div");
    pm.id = "proofSubmitOverlay";
    pm.className = "sheet-overlay";
    pm.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-header">
          <div class="sheet-title">Submit Task Proof</div>
          <button type="button" class="sheet-close-btn" onclick="closeProofSubmitModal()">✕</button>
        </div>
        <div id="proofTaskSummary" class="info-alert-box"></div>
        <button type="button" id="proofOpenUrlBtn" class="btn btn-outline" style="margin-bottom:12px;">
          1. Open Link & Complete Task ${getUiIcon("external", 14)}
        </button>
        <form onsubmit="submitTaskProofForm(event)">
          <div class="form-group">
            <label>2. Upload Screenshot Proof (Required)</label>
            <label class="proof-upload-box" for="proofScreenshotInput">
              <div id="proofUploadLabel" style="font-size:12.5px; font-weight:700; color:#7dd3fc;">
                Tap to select Screenshot Image
              </div>
              <div style="font-size:11px; color:var(--text-muted); margin-top:3px;">Auto-compressed for fast upload</div>
              <img id="proofPreviewImg" class="proof-preview-img" style="display:none;" alt="Proof preview" />
            </label>
            <input type="file" id="proofScreenshotInput" accept="image/*" style="display:none;" onchange="handleProofFileSelect(this)" />
          </div>
          <div class="form-group">
            <label>3. Your Username / Proof Note</label>
            <input type="text" id="proofNoteInput" class="form-control" maxlength="120" placeholder="e.g., Done from @username" required />
          </div>
          <button type="submit" id="btnSubmitProofForm" class="btn btn-accent">Submit Proof for Review</button>
        </form>
      </div>
    `;
    pm.addEventListener("click", (e) => { if (e.target === pm) closeProofSubmitModal(); });
    document.body.appendChild(pm);
  }

  // 3. Secret Code (Channel Post View) Verification Modal
  if (!document.getElementById("codeVerifyOverlay")) {
    const cm = document.createElement("div");
    cm.id = "codeVerifyOverlay";
    cm.className = "sheet-overlay";
    cm.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-header">
          <div class="sheet-title">Verify Channel Post View</div>
          <button type="button" class="sheet-close-btn" onclick="closeCodeVerifyModal()">✕</button>
        </div>
        <div id="codeTaskSummary" class="info-alert-box"></div>
        <button type="button" id="codeOpenUrlBtn" class="btn btn-outline" style="margin-bottom:12px;">
          1. Open Channel Post & Find Code ${getUiIcon("external", 14)}
        </button>
        <form onsubmit="submitSecretCodeForm(event)">
          <div class="form-group">
            <label>2. Enter Secret Code from the Post</label>
            <input type="text" id="secretCodeInput" class="form-control" maxlength="32" autocomplete="off" placeholder="Enter code here..." required />
          </div>
          <button type="submit" id="btnVerifySecretCode" class="btn btn-primary">Verify Code & Claim Spins</button>
        </form>
      </div>
    `;
    cm.addEventListener("click", (e) => { if (e.target === cm) closeCodeVerifyModal(); });
    document.body.appendChild(cm);
  }

  // 4. Advertiser Proof Review Dashboard Modal
  if (!document.getElementById("proofReviewerOverlay")) {
    const rv = document.createElement("div");
    rv.id = "proofReviewerOverlay";
    rv.className = "sheet-overlay";
    rv.innerHTML = `
      <div class="sheet-panel">
        <div class="sheet-header">
          <div class="sheet-title">Review User Proofs</div>
          <button type="button" class="sheet-close-btn" onclick="closeCampaignProofReviewer()">✕</button>
        </div>
        <div id="reviewerCampaignSummary" class="info-alert-box"></div>
        <div id="reviewerProofsList"></div>
      </div>
    `;
    rv.addEventListener("click", (e) => { if (e.target === rv) closeCampaignProofReviewer(); });
    document.body.appendChild(rv);
  }
}

function showWinModal(title, prize, desc, iconHtml = getTonSvgIcon(34), withConfetti = true) {
  injectDynamicStylesAndOverlays();
  const overlay = document.getElementById("winModalOverlay");
  if (!overlay) return;
  document.getElementById("winModalTitle").innerText = title;
  document.getElementById("winModalPrize").innerText = prize;
  document.getElementById("winModalDesc").innerText = desc;
  document.getElementById("winModalIcon").innerHTML = iconHtml;
  overlay.classList.add("show");
  if (withConfetti) launchConfetti();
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

  const minDisplayMs = immediate || hasHydratedCache ? 0 : 250;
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
    }, 320);
  }, waitMs);
}

if (document.body) {
  injectDynamicStylesAndOverlays();
} else {
  document.addEventListener("DOMContentLoaded", injectDynamicStylesAndOverlays);
}

if (SHOW_ENTRY_LOADER) {
  setTimeout(() => hideSpinLoader(true), 2200);
} else {
  markAppEntered();
}

// =========================================================
// 9. Bot Start Gate (Required Before Working on Referral Join)
// =========================================================
function isBotStartGateRequired() {
  if (!USER_ID || !isFirebaseLoaded) return false;
  if (userData.isBanned || CONFIG.maintenanceMode) return false;

  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();
  if (!botUsername) return false;

  if (userData.botStarted === false) return true;
  if (PENDING_REF_CODE && userData.botStarted !== true) return true;
  if (CONFIG.requireBotStart && userData.botStarted !== true && Number(userData.totalSpins || 0) === 0 && !userData.lastDailyClaim) {
    return true;
  }

  return false;
}

function syncBotStartGateOverlay() {
  const existing = document.getElementById("botStartGateOverlay");
  const shouldGate = isBotStartGateRequired();

  if (!shouldGate) {
    if (existing) existing.remove();
    return;
  }

  if (existing || !document.body) return;

  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();
  const refArg = PENDING_REF_CODE || (userData.referredBy ? `ref_${userData.referredBy}` : "start");

  const gate = document.createElement("div");
  gate.id = "botStartGateOverlay";
  gate.innerHTML = `
    <div class="bot-gate-card">
      <div class="bot-gate-icon">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>
      </div>
      <h2 style="font-size:18px; font-weight:800; color:#f8fafc; margin-bottom:6px;">Start Bot to Activate</h2>
      <p style="font-size:12.5px; color:#94a3b8; line-height:1.5;">
        Before you can spin or earn rewards, please start <strong style="color:#38bdf8;">@${escapeHtml(botUsername)}</strong> in Telegram first.
      </p>
      <div class="bot-gate-steps">
        <div><strong>Step 1:</strong> Tap <strong>"Open Bot & Press Start"</strong> below.</div>
        <div><strong>Step 2:</strong> Press the <strong>START</strong> button inside the bot chat.</div>
        <div><strong>Step 3:</strong> Come back and tap <strong>"Verify & Unlock"</strong>.</div>
      </div>
      <button type="button" class="btn btn-primary" style="margin-bottom:10px;" onclick="openBotForStart('${escapeHtml(refArg)}')">
        1. Open Bot & Press Start
      </button>
      <button type="button" id="btnVerifyBotStart" class="btn btn-accent" onclick="verifyBotStartStatus()">
        2. Verify & Unlock App
      </button>
    </div>
  `;
  document.body.appendChild(gate);
}

function openBotForStart(startArg = "start") {
  haptic("medium");
  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();
  if (!botUsername) return showToast("Bot username is not configured.");
  const url = `https://t.me/${botUsername}?start=${encodeURIComponent(startArg)}`;
  if (tg && tg.openTelegramLink) tg.openTelegramLink(url);
  else window.open(url, "_blank");
}

async function verifyBotStartStatus() {
  haptic("medium");
  const btn = document.getElementById("btnVerifyBotStart");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Checking...";
  }

  try {
    let verified = false;
    try {
      const res = await callApi("/api/verify-start", { startParam: PENDING_REF_CODE });
      if (res && res.botStarted) verified = true;
    } catch (apiErr) {
      if (userRef) {
        const snap = await userRef.child("botStarted").once("value");
        if (snap.val() === true) verified = true;
      }
      if (!verified && !/not found/i.test(apiErr.message || "")) {
        throw apiErr;
      }
    }

    if (verified) {
      userData.botStarted = true;
      saveUiCache();
      syncBotStartGateOverlay();
      playWinChime();
      showToast("Account activated! Welcome to LuckyWheel TON.");
      renderAll();
    } else {
      showToast("Bot not started yet! Please press START in the bot chat first.");
    }
  } catch (err) {
    showToast(err.message || "Could not verify bot start status.");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = "2. Verify & Unlock App";
    }
  }
}

// =========================================================
// 10. SPA + MPA Hybrid Tab Navigation
// =========================================================
function switchTab(tabId) {
  if (tabId === "promote") {
    openPromoteHub("create");
    return true;
  }

  const targetSection = document.getElementById(`view-${tabId}`);
  if (!targetSection) return false;

  haptic("light");
  document.querySelectorAll(".tab-view").forEach(el => {
    el.classList.toggle("active", el.id === `view-${tabId}`);
  });
  document.querySelectorAll(".bottom-nav .nav-item").forEach(nav => {
    nav.classList.toggle("active", nav.getAttribute("data-tab") === tabId);
  });

  window.scrollTo({ top: 0, behavior: "instant" });

  if (tabId === "spin") drawSpinWheel();
  if (tabId === "withdraw") initTonConnect();
  if (tabId === "ranks") renderLeaderboardUI();
  return true;
}

// =========================================================
// 11. Helpers & Clean Vector SVG Icons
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
  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

function askConfirm(message) {
  return new Promise((resolve) => {
    if (tg && typeof tg.showConfirm === "function") {
      try {
        tg.showConfirm(message, (ok) => resolve(Boolean(ok)));
        return;
      } catch (e) {}
    }
    resolve(window.confirm(message));
  });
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
    volumeOn: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    volumeOff: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
    lock: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    external: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`
  };
  return icons[name] || "";
}

function getDynamicTaskIconMeta(iconKey, taskUrl = "", taskType = "") {
  const key = String(iconKey || "").trim().toLowerCase();
  const type = String(taskType || "").trim().toLowerCase();
  const urlLower = String(taskUrl || "").toLowerCase();

  if (key === "bot" || type === "bot" || (urlLower.includes("t.me/") && urlLower.includes("bot"))) {
    return {
      cls: "bg-bot",
      tag: "Telegram Bot",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="10" rx="2"/><circle cx="12" cy="5" r="2"/><path d="M12 7v4"/><line x1="8" y1="16" x2="8" y2="16"/><line x1="16" y1="16" x2="16" y2="16"/></svg>`
    };
  }
  if (key === "telegram" || key === "tg" || key === "channel" || type === "channel" || type === "tg_join" || urlLower.includes("t.me/")) {
    return {
      cls: "bg-tg",
      tag: type === "tg_view_code" ? "TG Post View" : "Telegram",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z"/></svg>`
    };
  }
  if (key === "youtube" || key === "yt") {
    return {
      cls: "bg-youtube",
      tag: "Video Task",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.93 4.78 12 4.78 12 4.78s-5.93 0-7.64.46A2.75 2.75 0 0 0 2.42 7.2 28.8 28.8 0 0 0 2 12a28.8 28.8 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.71.46 7.64.46 7.64.46s5.93 0 7.64-.46a2.75 2.75 0 0 0 1.94-1.95A28.8 28.8 0 0 0 22 12a28.8 28.8 0 0 0-.42-4.81zM10 15V9l5.2 3L10 15z"/></svg>`
    };
  }
  if (key === "twitter" || key === "x") {
    return {
      cls: "bg-twitter",
      tag: "Social",
      svg: `<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`
    };
  }
  if (key === "gift" || key === "bonus") {
    return {
      cls: "bg-gift",
      tag: "Bonus",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M20 7h-2.18A2.99 2.99 0 0 0 15 3c-1.28 0-2.37.81-2.8 1.95A2.99 2.99 0 0 0 9 3a2.99 2.99 0 0 0-2.82 4H4c-1.1 0-2 .9-2 2v2c0 .55.45 1 1 1h1v7c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2v-7h1c.55 0 1-.45 1-1V9c0-1.1-.9-2-2-2zm-5-2a1 1 0 1 1 0 2h-2V6a1 1 0 0 1 1-1h1zM9 5h1a1 1 0 0 1 1 1v1H9a1 1 0 1 1 0-2zm-3 7h5v7H6v-7zm12 7h-5v-7h5v7z"/></svg>`
    };
  }
  if (key === "star" || key === "partner") {
    return {
      cls: "bg-star",
      tag: "Partner",
      svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.92 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.08-1.01L12 2z"/></svg>`
    };
  }
  return {
    cls: "bg-web",
    tag: "Website",
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm6.93 6h-2.95a15.65 15.65 0 0 0-1.38-3.56A8.03 8.03 0 0 1 18.93 8zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14A8.26 8.26 0 0 1 4 12c0-.69.09-1.36.26-2h3.38a16.5 16.5 0 0 0 0 4zm.81 2h2.95a15.65 15.65 0 0 0 1.38 3.56A8.03 8.03 0 0 1 5.07 16zm2.95-8H5.07a8.03 8.03 0 0 1 4.33-3.56A15.65 15.65 0 0 0 8.02 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66a14.4 14.4 0 0 1 0-4h4.68a14.4 14.4 0 0 1 0 4zm.26 5.56A15.65 15.65 0 0 0 15.98 16h2.95a8.03 8.03 0 0 1-4.33 3.56zM16.36 14a16.5 16.5 0 0 0 0-4h3.38c.17.64.26 1.31.26 2s-.09 1.36-.26 2z"/></svg>`
  };
}

function renderBlockedScreen(title, message) {
  hideSpinLoader(true);
  const gate = document.getElementById("botStartGateOverlay");
  if (gate) gate.remove();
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
// 12. Firebase Config & Promote Telegram Channel / Bot Tasks
// =========================================================
function normalizeTaskUrl(rawUrl) {
  let u = String(rawUrl || "").trim();
  if (!u) return "";
  if (u.startsWith("@")) u = `https://t.me/${u.slice(1)}`;
  else if (/^t\.me\//i.test(u)) u = `https://${u}`;
  return /^https?:\/\//i.test(u) ? u : "";
}

function normalizeTaskList(raw, sourcePrefix = "task") {
  if (!raw) return [];
  const items = [];
  const pushEntry = (t, keyId) => {
    if (!t || typeof t !== "object") return;
    const finalUrl = normalizeTaskUrl(t.url || t.link || t.botUrl || t.channelUrl);
    if (!finalUrl || !t.title) return;
    items.push({
      ...t,
      id: String(t.id || keyId),
      url: finalUrl,
      reward: Number(t.reward ?? t.rewardSpins ?? 1),
      verifyMode: t.verifyMode || (t.type === "tg_join" ? "realtime_join" : (t.type === "tg_view_code" ? "secret_code" : (t.requiresProof ? "screenshot_proof" : "timer"))),
      maxCompletions: Number(t.maxCompletions || 0),
      completedCount: Number(t.completedCount || 0),
      pendingCount: Number(t.pendingCount || 0),
      status: t.status || (t.active === false ? "paused" : "active")
    });
  };

  if (Array.isArray(raw)) {
    raw.forEach((t, idx) => pushEntry(t, `${sourcePrefix}_${idx}`));
  } else if (typeof raw === "object") {
    Object.entries(raw).forEach(([key, t]) => pushEntry(t, key));
  }
  return items;
}

function rebuildMergedTasks() {
  const map = new Map();
  normalizeTaskList(CONFIG.customTasks, "cfg").forEach(t => map.set(t.id, t));
  firebaseRootTasks.forEach(t => map.set(t.id, t));

  cachedMergedTasks = Array.from(map.values())
    .filter(t => {
      if (!t || t.active === false || t.status === "paused" || t.status === "cancelled" || t.status === "completed") return false;
      if (t.maxCompletions > 0 && t.completedCount >= t.maxCompletions) return false;
      return true;
    })
    .sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
}

function getAllUserOwnedTasks() {
  const map = new Map();
  normalizeTaskList(CONFIG.customTasks, "cfg").forEach(t => map.set(t.id, t));
  firebaseRootTasks.forEach(t => map.set(t.id, t));
  return Array.from(map.values())
    .filter(t => String(t.ownerId || "") === String(USER_ID || ""))
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}

function applyFirebaseConfig(remote) {
  if (!remote || typeof remote !== "object") return;

  CONFIG = {
    ...DEFAULT_CONFIG,
    ...remote,
    noticeText: sanitizeEnglishText(remote.noticeText, DEFAULT_CONFIG.noticeText),
    maintenanceMessage: sanitizeEnglishText(remote.maintenanceMessage, DEFAULT_CONFIG.maintenanceMessage),
    promotePricing: {
      ...DEFAULT_PROMOTE_PRICING,
      ...(remote.promotePricing || {}),
      costPerClickByReward: {
        ...DEFAULT_PROMOTE_PRICING.costPerClickByReward,
        ...(remote.promotePricing?.costPerClickByReward || {})
      }
    },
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
  saveUiCache();

  if (CONFIG.maintenanceMode) {
    renderBlockedScreen("Under Maintenance", CONFIG.maintenanceMessage);
    return;
  }

  syncBotStartGateOverlay();
  initAdsgramSdk();
  initAdsgramTaskWidget();
  initMonetagSdk();
  renderBannerSlot();
  initTonConnect();
  drawSpinWheel();
  if (!isSpinning) scheduleRenderAll();
}

function initFirebaseConfigListener() {
  if (isConfigListening) return;
  isConfigListening = true;

  db.ref("config").on("value", (snap) => {
    applyFirebaseConfig(snap.exists() ? snap.val() : DEFAULT_CONFIG);
    hideSpinLoader();
  }, (err) => {
    console.error("Config Load Error:", err);
    applyFirebaseConfig(DEFAULT_CONFIG);
    hideSpinLoader(true);
  });
}

function initDynamicTasksListener() {
  if (isTasksListening) return;
  isTasksListening = true;

  db.ref("tasks").on("value", (snap) => {
    firebaseRootTasks = snap.exists() ? normalizeTaskList(snap.val(), "fb") : [];
    rebuildMergedTasks();
    saveUiCache();
    if (!CONFIG.maintenanceMode && !isSpinning) {
      renderHomePage();
      renderPromoteHubDynamicData();
    }
  }, (err) => {
    console.warn("Dynamic tasks listener:", err?.message || err);
  });
}

// =========================================================
// 13. Secure User Init & Live Sync (Core API Node)
// =========================================================
function subscribeUserLiveUpdates() {
  if (!userRef || isUserListening) return;
  isUserListening = true;

  userRef.on("value", (snap) => {
    if (!snap.exists()) {
      callApi("/api/init-user", { startParam: INITIAL_START_PARAM }).catch(() => {});
      return;
    }

    const val = snap.val();
    userData = {
      ...userData,
      ...val,
      spins: Number(val.spins || 0),
      tonBalance: roundTon(val.tonBalance || 0),
      adBalance: roundTon(val.adBalance || 0),
      totalTonEarned: roundTon(val.totalTonEarned || 0),
      totalSpins: Number(val.totalSpins || 0),
      referCount: Number(val.referCount || 0),
      botStarted: val.botStarted,
      isBanned: Boolean(val.isBanned),
      dailyCounts: {
        adsgram: Number(val.dailyCounts?.adsgram || 0),
        monetag: Number(val.dailyCounts?.monetag || 0),
        adsterra: Number(val.dailyCounts?.adsterra || 0)
      },
      completedSocial: val.completedSocial || {},
      submittedProofs: val.submittedProofs || {},
      spinHistory: val.spinHistory || {},
      withdrawHistory: val.withdrawHistory || {},
      referrals: val.referrals || {}
    };

    const wasLoaded = isFirebaseLoaded;
    isFirebaseLoaded = true;
    saveUiCache();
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
        "Your account has been suspended due to a violation of our terms. Please contact support."
      );
      return;
    }

    syncBotStartGateOverlay();

    if (!CONFIG.maintenanceMode && !isSpinning) {
      scheduleRenderAll();
    }
  });
}

async function initUserInFirebase() {
  if (!USER_ID || !userRef) return;

  subscribeUserLiveUpdates();

  const todayUtc = getTodayUtcStr();
  let alreadyInitedToday = false;
  try {
    alreadyInitedToday =
      sessionStorage.getItem("spinton_inited_uid") === USER_ID &&
      sessionStorage.getItem("spinton_inited_date") === todayUtc &&
      userData.lastResetDate === todayUtc &&
      !PENDING_REF_CODE &&
      userData.botStarted === true;
  } catch (e) {}

  if (!alreadyInitedToday) {
    try {
      await callApi("/api/init-user", {
        startParam: INITIAL_START_PARAM,
        referredBy: PENDING_REF_CODE ? PENDING_REF_CODE.replace(/^ref_/, "") : ""
      });
      try {
        sessionStorage.setItem("spinton_inited_uid", USER_ID);
        sessionStorage.setItem("spinton_inited_date", todayUtc);
      } catch (e) {}
    } catch (err) {
      console.error("Init API Error:", err);
      hideSpinLoader(true);
    }
  }
}

// =========================================================
// 14. Smooth Throttled Renderers
// =========================================================
function scheduleRenderAll() {
  if (renderRafId) return;
  renderRafId = requestAnimationFrame(() => {
    renderRafId = null;
    renderAll();
  });
}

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
    const imgUrl = tgUser?.photo_url || userData.photoUrl;
    if (imgUrl && !avatarEl.dataset.loaded) {
      avatarEl.dataset.loaded = "1";
      avatarEl.innerHTML = `<img src="${escapeHtml(imgUrl)}" alt="Avatar" loading="lazy">`;
    } else if (!imgUrl) {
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

function renderPromoteCtaBanner() {
  const homeRoot = document.getElementById("view-home") || document.querySelector("main.container");
  if (!homeRoot) return;

  let cta = document.getElementById("promoteCtaBanner");
  if (!cta) {
    cta = document.createElement("div");
    cta.id = "promoteCtaBanner";
    cta.className = "promote-cta-card";
    const dynList = document.getElementById("dynamicTasksList");
    if (dynList) homeRoot.insertBefore(cta, dynList);
    else homeRoot.appendChild(cta);
  }

  const myOwnedCount = getAllUserOwnedTasks().filter(t => t.status === "active").length;
  cta.innerHTML = `
    <div class="promote-cta-left">
      <div class="promote-cta-icon">${getUiIcon("megaphone", 20)}</div>
      <div style="min-width:0;">
        <div class="promote-cta-title">Promote Your Channel or Website</div>
        <div class="promote-cta-sub">
          Use your balance or deposit TON • ${myOwnedCount > 0 ? `${myOwnedCount} Active Campaign` : "Real-time & Proof Verified"}
        </div>
      </div>
    </div>
    <button type="button" class="btn btn-primary btn-sm" onclick="openPromoteHub('create')">
      Promote
    </button>
  `;
}

function getVerifyBadgeHtml(task, proofRecord) {
  if (proofRecord?.status === "pending") {
    return `<span class="verify-badge vb-pending">Pending Review</span>`;
  }
  if (proofRecord?.status === "rejected") {
    return `<span class="verify-badge vb-rejected">Rejected • Retry</span>`;
  }
  if (task.verifyMode === "realtime_join") {
    return `<span class="verify-badge vb-auto">Real-Time Join</span>`;
  }
  if (task.verifyMode === "secret_code") {
    return `<span class="verify-badge vb-auto">Code Verify</span>`;
  }
  if (task.verifyMode === "screenshot_proof") {
    return `<span class="verify-badge vb-proof">Proof Required</span>`;
  }
  return `<span class="verify-badge vb-auto">${Math.max(3, Number(task.waitSeconds || 5))}s Timer</span>`;
}

function renderDynamicTasksUI() {
  const homeRoot = document.getElementById("view-home") || document.querySelector("main.container");
  if (!homeRoot) return;

  renderPromoteCtaBanner();

  let listEl = document.getElementById("dynamicTasksList");
  if (!listEl) {
    listEl = document.createElement("div");
    listEl.id = "dynamicTasksList";
    const bannerSlot = homeRoot.querySelector(".banner-slot");
    if (bannerSlot) homeRoot.insertBefore(listEl, bannerSlot);
    else homeRoot.appendChild(listEl);
  }

  if (cachedMergedTasks.length === 0) {
    listEl.innerHTML = "";
    return;
  }

  const tasksHtml = cachedMergedTasks.map((task) => {
    const taskId = String(task.id);
    const isCompleted = Boolean(userData.completedSocial[taskId]);
    const proofRec = userData.submittedProofs?.[taskId] || null;
    const isPendingProof = !isCompleted && proofRec?.status === "pending";
    const isRejectedProof = !isCompleted && proofRec?.status === "rejected";
    const isRunning = Boolean(runningDynamicTasks[taskId]);
    const isJoinOpened = Boolean(openedJoinTasks[taskId]);
    const reward = Number(task.reward || 1);
    const iconMeta = getDynamicTaskIconMeta(task.icon, task.url, task.type);

    let btnClass = "btn-accent";
    let btnLabel = task.buttonText || "Start";

    if (isCompleted) {
      btnClass = "btn-outline";
      btnLabel = "Done";
    } else if (isPendingProof) {
      btnClass = "btn-outline";
      btnLabel = "Pending";
    } else if (isRunning) {
      btnClass = "btn-outline";
      btnLabel = "Checking...";
    } else if (isRejectedProof) {
      btnClass = "btn-warning";
      btnLabel = "Resubmit";
    } else if (task.verifyMode === "realtime_join") {
      btnClass = isJoinOpened ? "btn-primary" : "btn-accent";
      btnLabel = isJoinOpened ? "Verify Join" : "Join";
    } else if (task.verifyMode === "secret_code") {
      btnClass = "btn-primary";
      btnLabel = "View & Code";
    } else if (task.verifyMode === "screenshot_proof") {
      btnClass = "btn-warning";
      btnLabel = "Submit Proof";
    }

    const slotsText = task.maxCompletions > 0
      ? ` • ${Math.max(0, task.maxCompletions - task.completedCount)}/${task.maxCompletions} left`
      : "";

    const rejectNote = isRejectedProof && proofRec?.reason
      ? `<div style="font-size:10.5px; color:#f87171; margin-top:3px;">Reason: ${escapeHtml(proofRec.reason)}</div>`
      : "";

    return `
      <div class="task-item" data-task-id="${escapeHtml(taskId)}">
        <div class="task-left">
          <div class="task-icon ${iconMeta.cls}">${iconMeta.svg}</div>
          <div>
            <div class="task-title">${escapeHtml(task.title)}</div>
            <div class="task-desc">${escapeHtml(task.description || `${iconMeta.tag} • Earn instant spins`)}${escapeHtml(slotsText)}</div>
            <div>
              <span class="task-badge">+${reward} Spin${reward !== 1 ? "s" : ""}</span>
              ${getVerifyBadgeHtml(task, proofRec)}
            </div>
            ${rejectNote}
          </div>
        </div>
        <button
          id="dynTaskBtn_${escapeHtml(taskId)}"
          class="btn ${btnClass} btn-sm"
          style="min-width:86px;"
          ${isCompleted || isPendingProof || isRunning ? "disabled" : ""}
          onclick="completeDynamicTask('${escapeHtml(taskId)}')"
        >${escapeHtml(btnLabel)}</button>
      </div>
    `;
  }).join("");

  listEl.innerHTML = `
    <div class="section-title" style="margin-top:8px;">
      <span class="title-with-icon">
        ${getUiIcon("bolt", 16)}
        <span>Promote Channels, Bots & Partners</span>
      </span>
      <span style="font-size:11px; color:var(--text-muted);">${cachedMergedTasks.length} Active</span>
    </div>
    ${tasksHtml}
  `;
}

function renderHomePage() {
  const homeTon = document.getElementById("homeTon");
  if (!homeTon) return;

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

  const balCard = homeTon.closest(".balance-card");
  if (balCard && !document.getElementById("homeTonUsd")) {
    const balAmountDiv = balCard.querySelector(".balance-amount");
    if (balAmountDiv) {
      const usdEl = document.createElement("div");
      usdEl.id = "homeTonUsd";
      usdEl.className = "usd-sub-pill";
      balAmountDiv.insertAdjacentElement("afterend", usdEl);
    }
  }
  renderUsdEstimates();

  const homeSpinsEl = document.getElementById("homeSpins");
  if (homeSpinsEl) homeSpinsEl.innerText = userData.spins || 0;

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
      taskWidget.parentElement.style.display = CONFIG.adsgramTaskBlockId ? "block" : "none";
    }

    const btnAdsgram = document.getElementById("btnAdsgram");
    if (btnAdsgram && !isAdsgramRunning) {
      btnAdsgram.disabled = userData.dailyCounts.adsgram >= CONFIG.limits.adsgram;
      btnAdsgram.innerText = userData.dailyCounts.adsgram >= CONFIG.limits.adsgram ? "Limit" : "Watch Ad";
    }

    const btnMonetag = document.getElementById("btnMonetag");
    if (btnMonetag && !isMonetagRunning) {
      btnMonetag.disabled = userData.dailyCounts.monetag >= CONFIG.limits.monetag;
      btnMonetag.innerText = userData.dailyCounts.monetag >= CONFIG.limits.monetag ? "Limit" : "Watch Ad";
    }

    const btnAdsterra = document.getElementById("btnAdsterra");
    if (btnAdsterra && !isAdsterraRunning) {
      btnAdsterra.disabled = userData.dailyCounts.adsterra >= CONFIG.limits.adsterra;
      btnAdsterra.innerText = userData.dailyCounts.adsterra >= CONFIG.limits.adsterra ? "Limit" : "Visit";
    }

    const btnTg = document.getElementById("btnTgJoin");
    if (btnTg) {
      const tgRow = btnTg.closest(".task-item");
      if (tgRow) tgRow.style.display = (CONFIG.telegramChannelUrl || "").trim() ? "flex" : "none";
      if (userData.completedSocial["tg_channel"]) {
        btnTg.disabled = true;
        btnTg.innerText = "Done";
      } else if (!isTgTaskRunning) {
        btnTg.disabled = false;
        btnTg.innerText = "Join";
      }
    }
  }

  renderDynamicTasksUI();
}

function renderPrizeOddsCard() {
  const spinRoot = document.getElementById("view-spin") || document.querySelector("main.container");
  const spinHero = document.querySelector(".spin-hero-card");
  if (!spinRoot || !spinHero || SPIN_SEGMENTS.length === 0) return;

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
      <span style="font-size:11px; color:var(--text-muted);">Fair RNG Rates</span>
    </div>
    <div class="odds-grid">${rowsHtml}</div>
  `;
}

function renderSpinPage() {
  const spinCountEl = document.getElementById("spinPageSpins");
  if (!spinCountEl) return;

  const spinHero = document.querySelector(".spin-hero-card");
  if (spinHero) {
    spinHero.classList.add("super-getup");

    if (!document.getElementById("spinProHeader")) {
      const proHeader = document.createElement("div");
      proHeader.id = "spinProHeader";
      proHeader.className = "spin-pro-header";
      proHeader.innerHTML = `
        <span class="spin-pro-badge"><span class="spin-live-dot"></span> Super TON Wheel</span>
        <button type="button" id="soundToggleBtn" class="sound-toggle-btn" onclick="toggleSoundMute()"></button>
      `;
      spinHero.insertBefore(proHeader, spinHero.firstChild);
      updateSoundToggleBtn();
    }

    if (!document.getElementById("spinQuickStats")) {
      const statsRow = spinHero.querySelector(".spin-stats-row");
      const quickStats = document.createElement("div");
      quickStats.id = "spinQuickStats";
      quickStats.className = "spin-quick-stats";
      quickStats.innerHTML = `
        <div class="spin-qstat-box">
          <div class="spin-qstat-val" style="color:#fde047;" id="qStatSpins">0</div>
          <div class="spin-qstat-lbl">Spins Left</div>
        </div>
        <div class="spin-qstat-box">
          <div class="spin-qstat-val" style="color:#7dd3fc;" id="qStatWonTon">0.0000</div>
          <div class="spin-qstat-lbl">Total Won TON</div>
        </div>
        <div class="spin-qstat-box">
          <div class="spin-qstat-val" style="color:#34d399;" id="qStatTotalSpins">0</div>
          <div class="spin-qstat-lbl">Total Spins</div>
        </div>
      `;
      if (statsRow) statsRow.insertAdjacentElement("afterend", quickStats);
    }
  }

  spinCountEl.innerText = userData.spins || 0;
  document.getElementById("spinPageTon").innerText = roundTon(userData.tonBalance).toFixed(4);

  const qSpins = document.getElementById("qStatSpins");
  const qWon = document.getElementById("qStatWonTon");
  const qTotal = document.getElementById("qStatTotalSpins");
  if (qSpins) qSpins.innerText = userData.spins || 0;
  if (qWon) qWon.innerText = roundTon(userData.totalTonEarned ?? userData.tonBalance).toFixed(4);
  if (qTotal) qTotal.innerText = userData.totalSpins || 0;

  const btnSpin = document.getElementById("btnSpinNow");
  const btnNeed = document.getElementById("btnNeedSpins");
  if (!isSpinning && btnSpin) {
    if ((userData.spins || 0) <= 0) {
      btnSpin.disabled = true;
      btnSpin.classList.remove("btn-spin-ready");
      btnSpin.innerText = "No Spins Left — Earn Free Spins";
      if (btnNeed) btnNeed.style.display = "flex";
    } else {
      btnSpin.disabled = false;
      btnSpin.classList.add("btn-spin-ready");
      btnSpin.innerText = "SPIN & WIN TON (1 Spin)";
      if (btnNeed) btnNeed.style.display = "none";
    }
  }

  renderPrizeOddsCard();

  const listEl = document.getElementById("recentSpinsList");
  if (!listEl) return;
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
    referLinkBox.innerText = `https://t.me/${botUsername}?start=ref_${USER_ID}`;
  } else {
    referLinkBox.innerText = "Referral link unavailable. Bot username not set.";
  }

  const referRoot = document.getElementById("view-refer") || document.querySelector("main.container");
  if (referRoot) {
    let refListCard = document.getElementById("invitedFriendsCard");
    if (!refListCard) {
      refListCard = document.createElement("div");
      refListCard.id = "invitedFriendsCard";
      refListCard.className = "card";
      referRoot.appendChild(refListCard);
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
            : "No friends invited yet. Friends must press Start in the bot via your link."}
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

function setWithdrawAmount(val) {
  haptic("light");
  const input = document.getElementById("withdrawAmount");
  if (!input) return;
  if (val === "MAX") {
    input.value = roundTon(userData.tonBalance).toFixed(4);
  } else {
    input.value = Number(val).toFixed(4);
  }
}

function copyWalletAddress() {
  haptic("light");
  const addr = (userData.tonAddress || "").trim();
  if (!addr) return showToast("No wallet address saved yet.");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(addr).then(() => showToast("Wallet address copied."));
  } else {
    fallbackCopy(addr);
  }
}

function renderWithdrawPage() {
  const histEl = document.getElementById("withdrawHistoryList");
  if (!histEl) return;

  const minWithdraw = Number(CONFIG.minWithdrawTon || 0.05);
  const ton = roundTon(userData.tonBalance);

  document.getElementById("withdrawTon").innerText = ton.toFixed(4);
  document.getElementById("minWithdrawText").innerText = `Minimum Withdrawal: ${minWithdraw.toFixed(4)} TON`;
  document.getElementById("minWithdrawInputLabel").innerText = minWithdraw;

  const wdCard = document.getElementById("withdrawTon")?.closest(".card");
  if (wdCard && !document.getElementById("withdrawTonUsd")) {
    const usdRow = document.createElement("div");
    usdRow.id = "withdrawTonUsd";
    usdRow.style.cssText = "font-size:11.5px; color:#94a3b8; text-align:right; margin-top:-6px; margin-bottom:6px;";
    const titleEl = wdCard.querySelector(".section-title");
    if (titleEl) titleEl.insertAdjacentElement("afterend", usdRow);
  }
  renderUsdEstimates();

  const withdrawInput = document.getElementById("withdrawAmount");
  if (withdrawInput) {
    withdrawInput.min = minWithdraw;
    const formGroup = withdrawInput.closest(".form-group");
    if (formGroup && !document.getElementById("withdrawPresetChips")) {
      const chips = document.createElement("div");
      chips.id = "withdrawPresetChips";
      chips.className = "preset-chips";
      chips.innerHTML = `
        <button type="button" class="preset-chip" onclick="setWithdrawAmount(${minWithdraw})">${minWithdraw} TON</button>
        <button type="button" class="preset-chip" onclick="setWithdrawAmount(0.1)">0.10 TON</button>
        <button type="button" class="preset-chip" onclick="setWithdrawAmount(0.5)">0.50 TON</button>
        <button type="button" class="preset-chip" onclick="setWithdrawAmount('MAX')">MAX</button>
      `;
      formGroup.appendChild(chips);
    }
  }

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
  renderPromoteHubDynamicData();
  if (document.getElementById("leaderboardList")) {
    renderLeaderboardUI();
  }
}

// =========================================================
// 15. Self-Serve Promote, TON Deposit & Proof System
// =========================================================
function openPromoteHub(initialTab = "create", prefillTon = 0) {
  haptic("medium");
  injectDynamicStylesAndOverlays();
  initTonConnect();

  const hub = document.getElementById("promoteHubOverlay");
  if (!hub) return;

  hub.classList.add("show");
  switchPromoteSubTab(initialTab);
  selectPromoteCategory(selectedPromoteCategory);

  if (prefillTon > 0) {
    const depInput = document.getElementById("depositTonAmount");
    if (depInput) depInput.value = Number(prefillTon).toFixed(4);
  }
  renderPromoteHubDynamicData();
}

function closePromoteHub() {
  haptic("light");
  const hub = document.getElementById("promoteHubOverlay");
  if (hub) hub.classList.remove("show");
}

function switchPromoteSubTab(subTab) {
  activePromoteSubTab = subTab;
  document.getElementById("promTabCreate")?.classList.toggle("active", subTab === "create");
  document.getElementById("promTabDeposit")?.classList.toggle("active", subTab === "deposit");
  document.getElementById("promTabMine")?.classList.toggle("active", subTab === "mine");

  const cEl = document.getElementById("promoteSubCreate");
  const dEl = document.getElementById("promoteSubDeposit");
  const mEl = document.getElementById("promoteSubMine");
  if (cEl) cEl.style.display = subTab === "create" ? "block" : "none";
  if (dEl) dEl.style.display = subTab === "deposit" ? "block" : "none";
  if (mEl) mEl.style.display = subTab === "mine" ? "block" : "none";

  renderPromoteHubDynamicData();
}

function selectPromoteCategory(cat) {
  selectedPromoteCategory = cat;
  document.querySelectorAll(".cat-chip").forEach(btn => {
    btn.classList.toggle("active", btn.getAttribute("data-cat") === cat);
  });

  const noticeEl = document.getElementById("promoteCategoryNotice");
  const urlLabel = document.getElementById("promUrlLabel");
  const urlInput = document.getElementById("promUrl");
  const secretGrp = document.getElementById("promSecretCodeGroup");
  const proofGrp = document.getElementById("promProofInstrGroup");
  const waitGrp = document.getElementById("promWaitGroup");

  const botUsername = (CONFIG.botUsername || "YourBot").replace(/^@/, "").trim();

  if (secretGrp) secretGrp.style.display = cat === "tg_view_code" ? "block" : "none";
  if (proofGrp) proofGrp.style.display = cat === "proof_custom" ? "block" : "none";
  if (waitGrp) waitGrp.style.display = cat === "website" ? "block" : "none";

  if (cat === "tg_join") {
    if (urlLabel) urlLabel.innerText = "Public Channel/Group Link or @Username";
    if (urlInput) urlInput.placeholder = "https://t.me/yourchannel or @yourchannel";
    if (noticeEl) {
      noticeEl.innerHTML = `<strong>Real-Time Join Check:</strong> Add <strong>@${escapeHtml(botUsername)}</strong> as an <strong>Admin</strong> in your Telegram channel/group first. Users are verified instantly via Telegram API before receiving rewards.`;
    }
  } else if (cat === "tg_view_code") {
    if (urlLabel) urlLabel.innerText = "Telegram Post Link (https://t.me/channel/123)";
    if (urlInput) urlInput.placeholder = "https://t.me/yourchannel/45";
    if (noticeEl) {
      noticeEl.innerHTML = `<strong>Post View + Secret Code:</strong> Put a secret word/code inside your Telegram post. Users must open your post, read it, and enter the code to claim.`;
    }
  } else if (cat === "website") {
    if (urlLabel) urlLabel.innerText = "Website / Direct URL";
    if (urlInput) urlInput.placeholder = "https://yourwebsite.com";
    if (noticeEl) {
      noticeEl.innerHTML = `<strong>Timer Website Visit:</strong> Users must visit your link and stay for the selected duration (5s–30s) before claiming.`;
    }
  } else {
    if (urlLabel) urlLabel.innerText = "Target URL (YouTube, X, Bot, Channel Post, Site)";
    if (urlInput) urlInput.placeholder = "https://youtube.com/... or https://t.me/...";
    if (noticeEl) {
      noticeEl.innerHTML = `<strong>Screenshot Proof System:</strong> Users submit a screenshot + note. You review and Approve/Reject from "My Campaigns". Unused or rejected slots return to queue!`;
    }
  }

  updatePromoteCostPreview();
}

function selectPayWallet(walletKey) {
  selectedPayWallet = walletKey;
  document.getElementById("payWithAdBalBtn")?.classList.toggle("active", walletKey === "adBalance");
  document.getElementById("payWithTonBalBtn")?.classList.toggle("active", walletKey === "tonBalance");
  updatePromoteCostPreview();
}

function calculatePromoteCampaignCost() {
  const pricing = CONFIG.promotePricing || DEFAULT_PROMOTE_PRICING;
  const rewardSpins = Math.max(1, Math.min(3, Number(document.getElementById("promRewardSpins")?.value || 1)));
  const maxClicks = Math.max(1, Number(document.getElementById("promMaxClicks")?.value || 50));

  const perRewardMap = pricing.costPerClickByReward || DEFAULT_PROMOTE_PRICING.costPerClickByReward;
  let costPerClick = Number(perRewardMap[String(rewardSpins)] || (0.002 * rewardSpins));

  if (selectedPromoteCategory === "tg_join") {
    costPerClick = costPerClick * Number(pricing.joinMultiplier || 1.5);
  }

  costPerClick = roundTon(costPerClick);
  const totalCost = roundTon(costPerClick * maxClicks);
  return { costPerClick, totalCost, rewardSpins, maxClicks };
}

function updatePromoteCostPreview() {
  const costBox = document.getElementById("promCostBox");
  if (!costBox) return;

  const { costPerClick, totalCost, maxClicks } = calculatePromoteCampaignCost();
  const available = selectedPayWallet === "adBalance"
    ? roundTon(userData.adBalance)
    : roundTon(userData.tonBalance);
  const shortage = roundTon(Math.max(0, totalCost - available));

  const usdStr = tonUsdPrice > 0 ? ` (${formatUsdEquivalent(totalCost)})` : "";

  costBox.innerHTML = `
    <div class="cost-row"><span>Cost per Verified Task:</span><span>${costPerClick.toFixed(4)} TON</span></div>
    <div class="cost-row"><span>Total Completions:</span><span>${maxClicks} Users</span></div>
    <div class="cost-row"><span>Selected Wallet Balance:</span><span style="color:#7dd3fc;">${available.toFixed(4)} TON</span></div>
    <div class="cost-row"><span>Total Campaign Cost:</span><span style="color:#34d399;">${totalCost.toFixed(4)} TON${escapeHtml(usdStr)}</span></div>
  `;

  const lowBalWrap = document.getElementById("promLowBalanceAction");
  const quickDepBtn = document.getElementById("promQuickDepositBtn");
  const submitBtn = document.getElementById("promSubmitBtn");

  if (shortage > 0) {
    if (lowBalWrap) lowBalWrap.style.display = "block";
    if (quickDepBtn) {
      const minDep = Math.max(Number(CONFIG.promotePricing?.minDepositTon || 0.05), shortage);
      quickDepBtn.innerText = `Need ${shortage.toFixed(4)} More TON — Deposit Now`;
      quickDepBtn.dataset.needed = minDep.toFixed(4);
    }
    if (submitBtn) submitBtn.disabled = true;
  } else {
    if (lowBalWrap) lowBalWrap.style.display = "none";
    if (submitBtn) submitBtn.disabled = false;
  }
}

function goToDepositWithNeeded() {
  const btn = document.getElementById("promQuickDepositBtn");
  const needed = Number(btn?.dataset.needed || 0.1);
  switchPromoteSubTab("deposit");
  setDepositAmount(needed);
}

function setDepositAmount(val) {
  haptic("light");
  const inp = document.getElementById("depositTonAmount");
  if (inp) inp.value = Number(val).toFixed(2);
}

function copyTreasuryAddress() {
  haptic("light");
  const addr = (CONFIG.treasuryTonAddress || "").trim();
  if (!addr) return showToast("Treasury wallet is not configured yet.");
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(addr).then(() => showToast("Treasury address copied."));
  } else {
    fallbackCopy(addr);
  }
}

function renderPromoteHubDynamicData() {
  const adBal = roundTon(userData.adBalance).toFixed(4);
  const tonBal = roundTon(userData.tonBalance).toFixed(4);

  ["promAdBalVal", "depAdBalVal"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = `${adBal} TON`;
  });
  ["promTonBalVal", "depTonBalVal"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerText = `${tonBal} TON`;
  });

  const memoEl = document.getElementById("depMemoCode");
  if (memoEl) memoEl.innerText = `DEP-${USER_ID || "0"}`;

  const treasEl = document.getElementById("depTreasuryDisplay");
  if (treasEl) {
    treasEl.innerText = (CONFIG.treasuryTonAddress || "").trim() || "Not configured in Firebase config/treasuryTonAddress";
  }

  const depWalletBadge = document.getElementById("depWalletStatusBadge");
  if (depWalletBadge) {
    const connected = Boolean(tonConnectUI && tonConnectUI.wallet);
    depWalletBadge.classList.toggle("connected", connected);
    depWalletBadge.innerText = connected ? "Connected" : "Connect Wallet";
  }

  updatePromoteCostPreview();
  renderMyCampaignsList();
}

function renderMyCampaignsList() {
  const listEl = document.getElementById("myCampaignsList");
  if (!listEl) return;

  const myTasks = getAllUserOwnedTasks();
  if (myTasks.length === 0) {
    listEl.innerHTML = `
      <div class="card" style="text-align:center; padding:22px 14px;">
        <p style="font-size:12.5px; color:var(--text-muted); margin-bottom:12px;">
          You haven't created any promotion campaigns yet.
        </p>
        <button type="button" class="btn btn-primary btn-sm" onclick="switchPromoteSubTab('create')">
          Create Your First Campaign
        </button>
      </div>
    `;
    return;
  }

  listEl.innerHTML = myTasks.map(t => {
    const maxC = Math.max(1, Number(t.maxCompletions || 1));
    const doneC = Number(t.completedCount || 0);
    const pendC = Number(t.pendingCount || 0);
    const pct = Math.min(100, Math.round((doneC / maxC) * 100));
    const statusLower = String(t.status || "active").toLowerCase();
    const statusCls = statusLower === "active" ? "status-paid" : (statusLower === "paused" ? "status-pending" : "status-rejected");
    const isCancelledOrDone = statusLower === "cancelled" || statusLower === "completed";

    return `
      <div class="campaign-card">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
          <div style="min-width:0;">
            <div style="font-size:13.5px; font-weight:800; color:#f8fafc;">${escapeHtml(t.title)}</div>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px; word-break:break-all;">${escapeHtml(t.url)}</div>
          </div>
          <span class="${statusCls}" style="text-transform:capitalize; flex-shrink:0;">${escapeHtml(statusLower)}</span>
        </div>

        <div style="display:flex; justify-content:space-between; font-size:11.5px; margin-top:10px; color:#cbd5e1;">
          <span>Progress: <strong>${doneC}/${maxC}</strong> (${pct}%)</span>
          ${pendC > 0 ? `<span style="color:#fbbf24; font-weight:700;">${pendC} Pending Proof${pendC > 1 ? "s" : ""}</span>` : ""}
        </div>
        <div class="progress-wrap" style="margin:6px 0 8px;">
          <div class="progress-bar" style="width:${pct}%;"></div>
        </div>

        <div class="campaign-actions">
          ${t.verifyMode === "screenshot_proof" || pendC > 0 ? `
            <button type="button" class="btn btn-primary btn-sm" onclick="openCampaignProofReviewer('${escapeHtml(t.id)}')">
              Review Proofs ${pendC > 0 ? `(${pendC})` : ""}
            </button>
          ` : ""}
          ${!isCancelledOrDone ? `
            <button type="button" class="btn btn-outline btn-sm" onclick="manageMyCampaign('${escapeHtml(t.id)}', '${statusLower === "paused" ? "resume" : "pause"}')">
              ${statusLower === "paused" ? "Resume" : "Pause"}
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="color:#f87171; border-color:rgba(239,68,68,0.4);" onclick="manageMyCampaign('${escapeHtml(t.id)}', 'cancel')">
              Cancel & Refund
            </button>
          ` : ""}
        </div>
      </div>
    `;
  }).join("");
}

async function submitPromoteCampaign(e) {
  e.preventDefault();
  haptic("medium");
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait, syncing...");

  const title = document.getElementById("promTitle")?.value.trim();
  const rawUrl = document.getElementById("promUrl")?.value.trim();
  const url = normalizeTaskUrl(rawUrl);
  const description = document.getElementById("promDesc")?.value.trim();
  const secretCode = document.getElementById("promSecretCode")?.value.trim() || "";
  const proofInstruction = document.getElementById("promProofInstr")?.value.trim() || "";
  const waitSeconds = Number(document.getElementById("promWaitSeconds")?.value || 15);
  const { totalCost, rewardSpins, maxClicks } = calculatePromoteCampaignCost();

  const minClicks = Number(CONFIG.promotePricing?.minClicks || 10);
  const maxAllowed = Number(CONFIG.promotePricing?.maxClicks || 5000);

  if (!title || title.length < 3) return showToast("Please enter a valid task title.");
  if (!url) return showToast("Please enter a valid link (https://... or @username).");
  if (maxClicks < minClicks || maxClicks > maxAllowed) {
    return showToast(`Completions must be between ${minClicks} and ${maxAllowed}.`);
  }
  if (selectedPromoteCategory === "tg_view_code" && !secretCode) {
    return showToast("Please enter the Secret Code placed inside your post.");
  }
  if (selectedPromoteCategory === "proof_custom" && !proofInstruction) {
    return showToast("Please specify what proof screenshot users must upload.");
  }

  let verifyMode = "timer";
  let icon = "web";
  if (selectedPromoteCategory === "tg_join") {
    verifyMode = "realtime_join";
    icon = "telegram";
  } else if (selectedPromoteCategory === "tg_view_code") {
    verifyMode = "secret_code";
    icon = "telegram";
  } else if (selectedPromoteCategory === "website") {
    verifyMode = "timer";
    icon = "web";
  } else {
    verifyMode = "screenshot_proof";
    const uLow = url.toLowerCase();
    if (uLow.includes("youtube.com") || uLow.includes("youtu.be")) icon = "youtube";
    else if (uLow.includes("x.com") || uLow.includes("twitter.com")) icon = "twitter";
    else if (uLow.includes("t.me/") && uLow.includes("bot")) icon = "bot";
    else if (uLow.includes("t.me/")) icon = "telegram";
    else icon = "star";
  }

  const submitBtn = document.getElementById("promSubmitBtn");
  submitBtn.disabled = true;
  submitBtn.innerText = "Creating Campaign...";

  try {
    await callApi("/api/promote/create", {
      category: selectedPromoteCategory,
      verifyMode,
      icon,
      title,
      description,
      url,
      secretCode,
      proofInstruction,
      waitSeconds,
      rewardSpins,
      maxClicks,
      payFrom: selectedPayWallet
    }, { timeoutMs: 12000 });

    playWinChime();
    e.target.reset();
    switchPromoteSubTab("mine");
    showWinModal(
      "Campaign Published!",
      `${maxClicks} Completions`,
      `Your promotion "${title}" is now live (${totalCost.toFixed(4)} TON).`,
      getUiIcon("megaphone", 30)
    );
  } catch (err) {
    showToast(err.message || "Could not create campaign.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerText = "Launch Campaign Now";
  }
}

async function depositViaTonConnect() {
  haptic("medium");
  if (!isFirebaseLoaded) return showToast("Please wait...");

  const treasury = (CONFIG.treasuryTonAddress || "").trim();
  if (!isValidTonAddress(treasury)) {
    return showToast("Treasury TON wallet is not configured by admin yet.");
  }

  const minDep = Number(CONFIG.promotePricing?.minDepositTon || 0.05);
  const amount = roundTon(parseFloat(document.getElementById("depositTonAmount")?.value || "0"));
  if (isNaN(amount) || amount < minDep) {
    return showToast(`Minimum deposit is ${minDep.toFixed(2)} TON.`);
  }

  initTonConnect();
  if (!tonConnectUI) {
    return showToast("TON Connect SDK is loading, try again in a second.");
  }

  if (!tonConnectUI.wallet) {
    try {
      await tonConnectUI.openModal();
      showToast("Connect your wallet, then tap Pay & Deposit again.");
    } catch (e) {}
    return;
  }

  const btn = document.getElementById("btnTonConnectDeposit");
  btn.disabled = true;
  btn.innerText = "Confirm in Wallet...";

  try {
    const nanoTon = String(Math.round(amount * 1e9));
    const txResult = await tonConnectUI.sendTransaction({
      validUntil: Math.floor(Date.now() / 1000) + 300,
      messages: [
        {
          address: treasury,
          amount: nanoTon
        }
      ]
    });

    btn.innerText = "Verifying on TON...";
    showToast("Transaction sent! Verifying on TON blockchain...");

    const res = await callApi("/api/deposit/verify", {
      boc: txResult?.boc || "",
      expectedTon: amount,
      senderAddress: tonConnectUI.wallet?.account?.address || ""
    }, { timeoutMs: 20000 });

    playWinChime();
    showWinModal(
      "Deposit Credited!",
      `+${Number(res.creditedTon || amount).toFixed(4)} TON`,
      "Your Ad Deposit Balance has been credited. You can now launch campaigns!",
      getTonSvgIcon(36)
    );
    switchPromoteSubTab("create");
  } catch (err) {
    showToast(err.message || "Deposit cancelled or pending confirmation.");
  } finally {
    btn.disabled = false;
    btn.innerText = "Pay & Deposit via TON Connect";
  }
}

async function verifyManualDeposit() {
  haptic("medium");
  const raw = document.getElementById("manualDepositTxHash")?.value.trim();
  if (!raw || raw.length < 16) {
    return showToast("Paste a valid TON transaction hash or Tonviewer URL.");
  }

  // Extract hash if Tonviewer URL was pasted
  let txHash = raw;
  const m = raw.match(/transaction\/([A-Za-z0-9_-]+)/i);
  if (m && m[1]) txHash = m[1];

  const btn = document.getElementById("btnVerifyManualDeposit");
  btn.disabled = true;
  btn.innerText = "...";

  try {
    const res = await callApi("/api/deposit/verify", { txHash }, { timeoutMs: 15000 });
    document.getElementById("manualDepositTxHash").value = "";
    playWinChime();
    showWinModal(
      "Deposit Verified!",
      `+${Number(res.creditedTon || 0).toFixed(4)} TON`,
      "Added to your Ad Deposit Balance.",
      getTonSvgIcon(36)
    );
    switchPromoteSubTab("create");
  } catch (err) {
    showToast(err.message || "Could not verify transaction yet. Wait 15s and retry.");
  } finally {
    btn.disabled = false;
    btn.innerText = "Verify";
  }
}

async function manageMyCampaign(taskId, action) {
  haptic("medium");
  if (action === "cancel") {
    const ok = await askConfirm("Cancel this campaign and refund remaining unused TON budget?");
    if (!ok) return;
  }

  try {
    const res = await callApi("/api/promote/manage", { taskId, action });
    if (action === "cancel" && res.refundedTon > 0) {
      showToast(`Campaign cancelled. ${Number(res.refundedTon).toFixed(4)} TON refunded.`);
    } else {
      showToast(`Campaign ${action}d successfully.`);
    }
  } catch (err) {
    showToast(err.message || "Action failed.");
  }
}

// =========================================================
// 16. Task Execution & 3-Tier Proof Submission + Owner Review
// =========================================================
function completeDynamicTask(taskId) {
  haptic();
  ensureAudioContext();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (userData.completedSocial[taskId] || runningDynamicTasks[taskId]) return;

  const task = cachedMergedTasks.find(t => String(t.id) === String(taskId));
  if (!task || !task.url) return showToast("Task is no longer available.");

  const proofStatus = userData.submittedProofs?.[taskId]?.status;
  if (proofStatus === "pending") {
    return showToast("Your proof is already pending review.");
  }

  // Tier 1: Real-Time Telegram Join Check
  if (task.verifyMode === "realtime_join") {
    if (!openedJoinTasks[taskId]) {
      openedJoinTasks[taskId] = true;
      openExternalSmartUrl(task.url);
      renderHomePage();
      showToast("Join the channel/group, then tap 'Verify Join'!");
    } else {
      verifyRealtimeJoinTask(taskId);
    }
    return;
  }

  // Tier 2: Telegram Channel Post View (Secret Code)
  if (task.verifyMode === "secret_code") {
    openCodeVerifyModal(taskId);
    return;
  }

  // Tier 3: Screenshot & Note Proof
  if (task.verifyMode === "screenshot_proof") {
    openProofSubmitModal(taskId);
    return;
  }

  // Default: Timed Visit / Partner Link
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
    const liveBtn = document.getElementById(`dynTaskBtn_${taskId}`);
    if (liveBtn && remaining > 0) liveBtn.innerText = `${remaining}s...`;

    if (remaining <= 0) {
      clearInterval(timer);
      if (liveBtn) liveBtn.innerText = "Claiming...";

      try {
        const res = await callApi("/api/task/social-claim", { taskId }, { lockKey: `social_${taskId}` });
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

async function verifyRealtimeJoinTask(taskId) {
  const task = cachedMergedTasks.find(t => String(t.id) === String(taskId));
  if (!task) return;

  runningDynamicTasks[taskId] = true;
  renderHomePage();

  try {
    const res = await callApi("/api/task/verify-join", { taskId }, { lockKey: `join_${taskId}` });
    const rewardAmt = Number(res.reward || task.reward || 1);
    delete openedJoinTasks[taskId];
    playWinChime();
    showWinModal(
      "Membership Verified!",
      `+${rewardAmt} Spin${rewardAmt !== 1 ? "s" : ""}`,
      `Real-time Telegram join check passed for "${task.title}".`,
      getUiIcon("bolt", 30)
    );
  } catch (err) {
    showToast(err.message || "Not joined yet! Please join the channel first.");
  } finally {
    delete runningDynamicTasks[taskId];
    renderHomePage();
  }
}

function openCodeVerifyModal(taskId) {
  const task = cachedMergedTasks.find(t => String(t.id) === String(taskId));
  if (!task) return;
  injectDynamicStylesAndOverlays();

  currentCodeTaskId = taskId;
  document.getElementById("codeTaskSummary").innerHTML = `
    <strong>${escapeHtml(task.title)}</strong><br>
    ${escapeHtml(task.description || "Open the Telegram post and enter the secret code shown inside.")}
  `;
  const openBtn = document.getElementById("codeOpenUrlBtn");
  if (openBtn) openBtn.onclick = () => openExternalSmartUrl(task.url);
  const inp = document.getElementById("secretCodeInput");
  if (inp) inp.value = "";
  document.getElementById("codeVerifyOverlay")?.classList.add("show");
}

function closeCodeVerifyModal() {
  document.getElementById("codeVerifyOverlay")?.classList.remove("show");
}

async function submitSecretCodeForm(e) {
  e.preventDefault();
  haptic("medium");
  if (!currentCodeTaskId) return;
  const code = document.getElementById("secretCodeInput")?.value.trim();
  if (!code) return showToast("Please enter the code from the post.");

  const btn = document.getElementById("btnVerifySecretCode");
  btn.disabled = true;
  btn.innerText = "Verifying...";

  try {
    const task = cachedMergedTasks.find(t => String(t.id) === String(currentCodeTaskId));
    const res = await callApi("/api/task/verify-code", { taskId: currentCodeTaskId, code });
    const rewardAmt = Number(res.reward || task?.reward || 1);
    closeCodeVerifyModal();
    playWinChime();
    showWinModal(
      "Post View Verified!",
      `+${rewardAmt} Spin${rewardAmt !== 1 ? "s" : ""}`,
      "Secret code matched! Reward credited to your balance.",
      getUiIcon("bolt", 30)
    );
  } catch (err) {
    showToast(err.message || "Incorrect code. Check the post and try again.");
  } finally {
    btn.disabled = false;
    btn.innerText = "Verify Code & Claim Spins";
  }
}

function openProofSubmitModal(taskId) {
  const task = cachedMergedTasks.find(t => String(t.id) === String(taskId));
  if (!task) return;
  injectDynamicStylesAndOverlays();

  currentProofTaskId = taskId;
  currentProofScreenshotData = "";

  document.getElementById("proofTaskSummary").innerHTML = `
    <strong>${escapeHtml(task.title)}</strong><br>
    <span>${escapeHtml(task.proofInstruction || task.description || "Complete the task and upload a clear screenshot proof.")}</span>
  `;
  const openBtn = document.getElementById("proofOpenUrlBtn");
  if (openBtn) openBtn.onclick = () => openExternalSmartUrl(task.url);

  const fileInput = document.getElementById("proofScreenshotInput");
  if (fileInput) fileInput.value = "";
  const previewImg = document.getElementById("proofPreviewImg");
  if (previewImg) {
    previewImg.style.display = "none";
    previewImg.src = "";
  }
  const uploadLbl = document.getElementById("proofUploadLabel");
  if (uploadLbl) uploadLbl.innerText = "Tap to select Screenshot Image";

  const noteInput = document.getElementById("proofNoteInput");
  if (noteInput) noteInput.value = userData.username ? `@${userData.username}` : "";

  document.getElementById("proofSubmitOverlay")?.classList.add("show");
}

function closeProofSubmitModal() {
  document.getElementById("proofSubmitOverlay")?.classList.remove("show");
}

function handleProofFileSelect(input) {
  const file = input?.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    return showToast("Please select a valid image screenshot.");
  }
  if (file.size > 15 * 1024 * 1024) {
    return showToast("Image is too large (max 15MB).");
  }

  const uploadLbl = document.getElementById("proofUploadLabel");
  if (uploadLbl) uploadLbl.innerText = "Compressing screenshot...";

  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 720;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w >= h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);

      let dataUrl = canvas.toDataURL("image/jpeg", 0.65);
      if (dataUrl.length > 260000) {
        dataUrl = canvas.toDataURL("image/jpeg", 0.45);
      }

      currentProofScreenshotData = dataUrl;
      const previewImg = document.getElementById("proofPreviewImg");
      if (previewImg) {
        previewImg.src = dataUrl;
        previewImg.style.display = "inline-block";
      }
      if (uploadLbl) uploadLbl.innerText = "Screenshot ready! Tap to change";
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

async function submitTaskProofForm(e) {
  e.preventDefault();
  haptic("medium");
  if (!currentProofTaskId) return;

  if (!currentProofScreenshotData) {
    return showToast("Please select a screenshot image first.");
  }
  const proofText = document.getElementById("proofNoteInput")?.value.trim();
  if (!proofText) {
    return showToast("Please enter your username or confirmation note.");
  }

  const btn = document.getElementById("btnSubmitProofForm");
  btn.disabled = true;
  btn.innerText = "Uploading Proof...";

  try {
    await callApi("/api/task/submit-proof", {
      taskId: currentProofTaskId,
      proofText,
      screenshotDataUrl: currentProofScreenshotData
    }, { timeoutMs: 16000 });

    closeProofSubmitModal();
    playWinChime();
    showWinModal(
      "Proof Submitted!",
      "Pending Review",
      "Once the campaign owner or auto-verifier approves your proof, your spins will be credited.",
      getUiIcon("bolt", 30),
      false
    );
  } catch (err) {
    showToast(err.message || "Failed to submit proof.");
  } finally {
    btn.disabled = false;
    btn.innerText = "Submit Proof for Review";
  }
}

function openCampaignProofReviewer(taskId) {
  haptic("light");
  injectDynamicStylesAndOverlays();
  currentReviewTaskId = taskId;

  const task = getAllUserOwnedTasks().find(t => String(t.id) === String(taskId));
  const summaryEl = document.getElementById("reviewerCampaignSummary");
  if (summaryEl && task) {
    summaryEl.innerHTML = `
      <strong>${escapeHtml(task.title)}</strong><br>
      Verified: <strong>${task.completedCount}/${task.maxCompletions}</strong> • Pending: <strong>${task.pendingCount || 0}</strong>
    `;
  }

  const listEl = document.getElementById("reviewerProofsList");
  if (listEl) listEl.innerHTML = `<div class="skeleton-list"><div class="skeleton-row"></div><div class="skeleton-row"></div></div>`;

  document.getElementById("proofReviewerOverlay")?.classList.add("show");

  if (reviewProofsListenerRef) {
    reviewProofsListenerRef.off();
  }
  reviewProofsListenerRef = db.ref(`campaignProofs/${taskId}`);
  reviewProofsListenerRef.on("value", (snap) => {
    const items = [];
    snap.forEach(child => {
      const p = child.val();
      if (p) items.push({ ...p, proofId: child.key });
    });
    items.sort((a, b) => {
      if (a.status === "pending" && b.status !== "pending") return -1;
      if (a.status !== "pending" && b.status === "pending") return 1;
      return Number(b.createdAt || 0) - Number(a.createdAt || 0);
    });
    cachedReviewProofs = items;
    renderReviewerProofsList();
  }, () => {
    if (listEl) listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center;">Unable to load proofs.</p>`;
  });
}

function closeCampaignProofReviewer() {
  document.getElementById("proofReviewerOverlay")?.classList.remove("show");
  if (reviewProofsListenerRef) {
    reviewProofsListenerRef.off();
    reviewProofsListenerRef = null;
  }
}

function renderReviewerProofsList() {
  const listEl = document.getElementById("reviewerProofsList");
  if (!listEl) return;

  if (cachedReviewProofs.length === 0) {
    listEl.innerHTML = `<p style="font-size:12.5px; color:var(--text-muted); text-align:center; padding:20px 0;">No proofs submitted for this campaign yet.</p>`;
    return;
  }

  listEl.innerHTML = cachedReviewProofs.map(p => {
    const statusLower = String(p.status || "pending").toLowerCase();
    const statusCls = statusLower === "approved" ? "status-paid" : (statusLower === "rejected" ? "status-rejected" : "status-pending");
    const imgSrc = p.screenshotUrl || p.screenshotDataUrl || "";

    return `
      <div class="proof-review-item">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <strong style="font-size:12.5px;">${escapeHtml(p.userName || maskUserId(p.userId))}</strong>
          <span class="${statusCls}" style="text-transform:capitalize;">${escapeHtml(statusLower)}</span>
        </div>
        <div style="font-size:12px; color:#cbd5e1; margin-bottom:6px;">Note: ${escapeHtml(p.proofText || "--")}</div>
        ${imgSrc ? `<img src="${escapeHtml(imgSrc)}" class="proof-preview-img" style="display:block; margin-bottom:8px;" alt="Submitted proof" loading="lazy" />` : ""}
        ${statusLower === "pending" ? `
          <div class="grid-2" style="margin-bottom:0; margin-top:8px;">
            <button type="button" class="btn btn-accent btn-sm" onclick="reviewSubmittedProof('${escapeHtml(currentReviewTaskId)}', '${escapeHtml(p.proofId)}', 'approve')">
              Approve & Pay
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="color:#f87171; border-color:rgba(239,68,68,0.4);" onclick="reviewSubmittedProof('${escapeHtml(currentReviewTaskId)}', '${escapeHtml(p.proofId)}', 'reject')">
              Reject Proof
            </button>
          </div>
        ` : ""}
      </div>
    `;
  }).join("");
}

async function reviewSubmittedProof(taskId, proofId, decision) {
  haptic("medium");
  let reason = "";
  if (decision === "reject") {
    reason = "Screenshot did not match task requirements.";
  }

  try {
    await callApi("/api/promote/review-proof", { taskId, proofId, decision, reason });
    showToast(decision === "approve" ? "Proof approved & user rewarded!" : "Proof rejected & slot reopened.");
  } catch (err) {
    showToast(err.message || "Could not review proof.");
  }
}

// =========================================================
// 17. Verified Payouts & Payment Leaderboard Aggregation
// =========================================================
function rebuildPaymentLeaderboard() {
  const userNameMap = new Map();
  cachedLeaderboardUsers.forEach(u => userNameMap.set(String(u.id), u));

  const aggMap = new Map();
  let totalTon = 0;

  cachedAllPaidPayouts.forEach(w => {
    const uid = String(w.userId || "");
    const amt = roundTon(w.tonAmount || 0);
    if (!uid || amt <= 0) return;

    totalTon = roundTon(totalTon + amt);
    const lbMatch = userNameMap.get(uid);
    const displayName = w.userName || w.name || lbMatch?.name || maskUserId(uid);
    const username = w.username || lbMatch?.username || "";

    if (!aggMap.has(uid)) {
      aggMap.set(uid, {
        id: uid,
        name: displayName,
        username: username,
        totalPaidTon: 0,
        payoutCount: 0,
        lastPaidAt: 0,
        lastAddress: w.tonAddress || ""
      });
    }

    const entry = aggMap.get(uid);
    entry.totalPaidTon = roundTon(entry.totalPaidTon + amt);
    entry.payoutCount += 1;
    if ((w.createdAt || 0) > entry.lastPaidAt) {
      entry.lastPaidAt = w.createdAt || 0;
      entry.lastAddress = w.tonAddress || entry.lastAddress;
    }
  });

  totalCommunityPaidTon = totalTon;
  totalCommunityPaidCount = cachedAllPaidPayouts.length;
  cachedPaymentLeaderboard = Array.from(aggMap.values()).sort((a, b) => {
    if (b.totalPaidTon !== a.totalPaidTon) return b.totalPaidTon - a.totalPaidTon;
    return b.payoutCount - a.payoutCount;
  });
}

function loadPublicPayoutsData() {
  const hasWithdrawEl = Boolean(document.getElementById("publicPayoutsList") || document.getElementById("withdrawHistoryList"));
  const hasLeaderboardEl = Boolean(document.getElementById("leaderboardList"));
  if (!hasWithdrawEl && !hasLeaderboardEl) return;
  if (isPayoutsListening) return;
  isPayoutsListening = true;

  db.ref("withdraws").limitToLast(200).on("value", (snap) => {
    const payouts = [];
    snap.forEach(child => {
      const w = child.val();
      if (w && String(w.status || "").toLowerCase() === "paid") {
        payouts.push(w);
      }
    });
    payouts.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    cachedAllPaidPayouts = payouts;
    cachedPublicPayouts = payouts.slice(0, 15);
    rebuildPaymentLeaderboard();
    renderPublicPayoutsUI();
    if (document.getElementById("leaderboardList") && activeLeaderboardTab === "payouts") {
      renderLeaderboardUI();
    }
  }, (err) => {
    console.error("Public Payouts Load Error:", err);
  });
}

function renderPublicPayoutsUI() {
  let listEl = document.getElementById("publicPayoutsList");
  const container = document.getElementById("view-withdraw") || document.querySelector("main.container");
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
// 18. Daily Bonus, Ads & Legacy Social Tasks (Rewards API)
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
    try { adsgramController = window.Adsgram.init({ blockId }); } catch (e) { adsgramController = null; }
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
  if (isAdsgramRunning) return;
  if (userData.dailyCounts.adsgram >= CONFIG.limits.adsgram) {
    return showToast("Today's Adsgram ad limit reached.");
  }
  if (!adsgramController) {
    return showToast("No video ads available right now. Try again later.");
  }

  isAdsgramRunning = true;
  const btn = document.getElementById("btnAdsgram");
  btn.disabled = true;
  btn.innerText = "Loading...";

  adsgramController.show()
    .then(() => showToast("Ad completed. Crediting your bonus spin..."))
    .catch(() => showToast("Please watch the full video ad to earn spins."))
    .finally(() => {
      isAdsgramRunning = false;
      renderHomePage();
    });
}

function watchMonetagAd() {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Please wait...");
  if (isMonetagRunning) return;
  if (userData.dailyCounts.monetag >= CONFIG.limits.monetag) {
    return showToast("Today's Monetag limit reached.");
  }

  const zoneId = String(CONFIG.monetagZoneId || "").trim();
  const monetagFn = zoneId ? window[`show_${zoneId}`] : null;
  if (!zoneId || typeof monetagFn !== "function") {
    return showToast("Ad is currently unavailable. Please try again shortly.");
  }

  isMonetagRunning = true;
  const btn = document.getElementById("btnMonetag");
  btn.disabled = true;
  btn.innerText = "Loading...";

  monetagFn()
    .then(async () => {
      try {
        const res = await callApi("/api/task/monetag-claim");
        playWinChime();
        showToast(`+${res.reward} bonus spin${res.reward !== 1 ? "s" : ""} added!`);
      } catch (apiErr) {
        showToast(apiErr.message || "Could not verify reward.");
      }
    })
    .catch(() => showToast("Could not load ad. Please try again."))
    .finally(() => {
      isMonetagRunning = false;
      renderHomePage();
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
    renderHomePage();
    return showToast(err.message);
  }

  if (tg && tg.openLink) tg.openLink(directLink);
  else window.open(directLink, "_blank");

  const waitMs = 15000;
  const startTime = Date.now();
  btn.innerText = "15s...";
  showToast("Please stay on the page for 15 seconds...");

  const timer = setInterval(async () => {
    const elapsed = Date.now() - startTime;
    const remain = Math.max(0, Math.ceil((waitMs - elapsed) / 1000));
    if (btn) btn.innerText = `${remain}s...`;

    if (elapsed >= waitMs) {
      clearInterval(timer);
      try {
        const res = await callApi("/api/task/adsterra-claim");
        playWinChime();
        showToast(`Visit completed. +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
      } catch (err) {
        showToast(err.message);
      } finally {
        isAdsterraRunning = false;
        renderHomePage();
      }
    }
  }, 1000);
}

function openExternalSmartUrl(url) {
  const cleanUrl = normalizeTaskUrl(url);
  if (!cleanUrl) return;
  if (tg && tg.openTelegramLink && /^https?:\/\/(t\.me|telegram\.me)\//i.test(cleanUrl)) {
    tg.openTelegramLink(cleanUrl);
  } else if (tg && tg.openLink) {
    tg.openLink(cleanUrl);
  } else {
    window.open(cleanUrl, "_blank");
  }
}

function completeSocialTask(taskId) {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded || userData.completedSocial[taskId] || isTgTaskRunning) return;

  const channelUrl = normalizeTaskUrl(CONFIG.telegramChannelUrl);
  if (!channelUrl) {
    return showToast("Official channel task is currently unavailable.");
  }

  isTgTaskRunning = true;
  openExternalSmartUrl(channelUrl);

  const btn = document.getElementById("btnTgJoin");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Verifying...";
  }

  setTimeout(async () => {
    try {
      const res = await callApi("/api/task/social-claim", { taskId });
      playWinChime();
      showToast(`Channel task completed! +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
    } catch (err) {
      showToast(err.message);
    } finally {
      isTgTaskRunning = false;
      renderHomePage();
    }
  }, 5000);
}

let adsgramTaskListenerAttached = false;
function initAdsgramTaskWidget() {
  const widget = document.getElementById("adsgramTaskWidget");
  if (!widget) return;

  const taskBlockId = String(CONFIG.adsgramTaskBlockId || "").trim();
  if (taskBlockId) widget.setAttribute("data-block-id", taskBlockId);

  if (!adsgramTaskListenerAttached) {
    adsgramTaskListenerAttached = true;
    widget.addEventListener("reward", () => {
      showToast("Sponsor task completed. Crediting your spin...");
    });
  }
}

// =========================================================
// 19. Lucky Spin Wheel (Super Getup Canvas + 60fps Synced Ticks)
// =========================================================
function drawWheelOnCanvas(canvas, force = false) {
  if (!canvas || SPIN_SEGMENTS.length === 0) return;
  const sig = JSON.stringify(SPIN_SEGMENTS.map(s => [s.label, s.color]));
  if (!force && canvas.dataset.drawnSig === sig) return;
  canvas.dataset.drawnSig = sig;

  const ctx = canvas.getContext("2d");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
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

    const grad = ctx.createRadialGradient(cx, cy, 16, cx, cy, radius);
    grad.addColorStop(0, "#0b1222");
    grad.addColorStop(0.24, baseColor);
    grad.addColorStop(1, baseColor);

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius - 3, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    if (i % 2 === 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius - 3, startAngle, endAngle);
      ctx.closePath();
      ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
      ctx.fill();
      ctx.restore();
    }

    ctx.lineWidth = 1.6;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "800 11.5px 'Plus Jakarta Sans', 'Segoe UI', sans-serif";
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = 4;
    ctx.fillText(seg.label, radius - 18, 4);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius - 12, 0, 2 * Math.PI);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(253, 224, 71, 0.35)";
  ctx.stroke();

  const bulbCount = count * 2;
  for (let j = 0; j < bulbCount; j++) {
    const angle = (j * 2 * Math.PI) / bulbCount;
    const bx = cx + Math.cos(angle) * (radius - 6.5);
    const by = cy + Math.sin(angle) * (radius - 6.5);

    ctx.beginPath();
    ctx.arc(bx, by, 2.4, 0, 2 * Math.PI);
    ctx.fillStyle = j % 2 === 0 ? "#fde047" : "#7dd3fc";
    ctx.shadowColor = j % 2 === 0 ? "#fbbf24" : "#38bdf8";
    ctx.shadowBlur = 7;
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

function getElementRotationDeg(el) {
  const tr = getComputedStyle(el).transform;
  if (!tr || tr === "none") return 0;
  const vals = tr.split("(")[1]?.split(")")[0]?.split(",");
  if (!vals || vals.length < 2) return 0;
  let deg = Math.atan2(Number(vals[1]), Number(vals[0])) * (180 / Math.PI);
  if (deg < 0) deg += 360;
  return deg;
}

async function spinWheel() {
  haptic("medium");
  ensureAudioContext();
  if (!isFirebaseLoaded || !userRef) return showToast("Syncing, please wait...");
  if (isSpinning) return;

  if ((userData.spins || 0) <= 0) {
    return showToast("No spins left! Claim daily bonus or complete tasks.");
  }

  const btnSpin = document.getElementById("btnSpinNow");
  const resultBox = document.getElementById("spinResultBox");
  const canvas = document.getElementById("spinWheelCanvas");
  if (!canvas || !btnSpin) return;

  isSpinning = true;
  btnSpin.disabled = true;
  btnSpin.classList.remove("btn-spin-ready");
  btnSpin.innerText = "Spinning...";
  if (resultBox) resultBox.classList.remove("show");

  let winIndex, winSeg;
  try {
    const res = await callApi("/api/spin");
    winSeg = res.winSeg;
    if (res.winIndex >= 0 && res.winIndex < SPIN_SEGMENTS.length) {
      winIndex = res.winIndex;
    } else {
      const matched = SPIN_SEGMENTS.findIndex(s => s.label === winSeg?.label && Number(s.value) === Number(winSeg?.value));
      winIndex = matched >= 0 ? matched : 0;
    }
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
  currentWheelDeg += (6 * 360) + delta + jitter;
  canvas.style.transform = `rotate(${currentWheelDeg}deg)`;

  let lastSector = -1;
  let lastTickAt = 0;
  function trackWheelTicks() {
    if (!isSpinning) return;
    const angle = getElementRotationDeg(canvas);
    const sector = Math.floor(((angle + sliceDeg / 2) % 360) / sliceDeg);
    const now = performance.now();
    if (sector !== lastSector && now - lastTickAt > 42) {
      lastSector = sector;
      lastTickAt = now;
      hapticTick();
      playWheelTickSound();
      triggerPointerWobble();
    }
    requestAnimationFrame(trackWheelTicks);
  }
  requestAnimationFrame(trackWheelTicks);

  setTimeout(() => {
    try {
      haptic("heavy");
      playWinChime();
      const isTonWin = winSeg?.type === "ton";

      if (resultBox) {
        resultBox.innerText = isTonWin
          ? `Congratulations! You won ${winSeg.label}.`
          : `Awesome! You received ${winSeg.label}.`;
        resultBox.classList.add("show");
      }

      showWinModal(
        isTonWin ? "TON Reward Won" : "Bonus Spins Won",
        winSeg?.label || "Reward",
        isTonWin
          ? "Credited directly to your withdrawable TON balance."
          : "Extra spins have been added to your spin balance.",
        isTonWin ? getTonSvgIcon(36) : getUiIcon("wheel", 32),
        true
      );
    } finally {
      isSpinning = false;
      renderAll();
    }
  }, 4300);
}

// =========================================================
// 20. Leaderboard & Payment Leaderboard (3 Tabs)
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
  if (!listEl || isLeaderboardListening) return;
  isLeaderboardListening = true;

  const handleLbUpdate = (snap) => {
    cachedLeaderboardUsers = normalizeLeaderboardEntries(snap);
    rebuildPaymentLeaderboard();
    renderLeaderboardUI();
  };

  db.ref("leaderboard").limitToLast(100).once("value", (lbSnap) => {
    if (lbSnap.exists()) {
      db.ref("leaderboard").limitToLast(100).on("value", handleLbUpdate);
      return;
    }

    db.ref("users").limitToLast(100).on("value", handleLbUpdate, () => {
      listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">Failed to load leaderboard.</p>`;
    });
  }, () => {
    db.ref("users").limitToLast(100).on("value", handleLbUpdate, () => {
      listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">Failed to load leaderboard.</p>`;
    });
  });
}

function ensurePaymentLeaderboardTabButton() {
  const tabsWrap = document.querySelector(".lb-tabs");
  if (!tabsWrap) return;

  tabsWrap.classList.add("three-tabs");

  if (!document.getElementById("tabLbPayouts")) {
    const tonBtn = document.getElementById("tabLbTon");
    const referBtn = document.getElementById("tabLbRefer");
    if (tonBtn) tonBtn.innerText = "Top TON";
    if (referBtn) referBtn.innerText = "Top Invites";

    const payBtn = document.createElement("button");
    payBtn.type = "button";
    payBtn.id = "tabLbPayouts";
    payBtn.className = "lb-tab-btn";
    payBtn.innerText = "Top Payouts";
    payBtn.onclick = () => switchLeaderboardTab("payouts");

    if (referBtn) {
      tabsWrap.insertBefore(payBtn, referBtn);
    } else {
      tabsWrap.appendChild(payBtn);
    }
  }
}

function switchLeaderboardTab(tab) {
  haptic();
  activeLeaderboardTab = tab;
  document.getElementById("tabLbTon")?.classList.toggle("active", tab === "ton");
  document.getElementById("tabLbPayouts")?.classList.toggle("active", tab === "payouts");
  document.getElementById("tabLbRefer")?.classList.toggle("active", tab === "refer");
  renderLeaderboardUI();
}

function getMyTotalPaidStats() {
  const hist = Object.values(userData.withdrawHistory || {});
  let paidTon = 0;
  let paidCount = 0;
  hist.forEach(item => {
    if (String(item?.status || "").toLowerCase() === "paid") {
      paidTon = roundTon(paidTon + Number(item.tonAmount || 0));
      paidCount += 1;
    }
  });
  return { paidTon, paidCount };
}

function renderLeaderboardUI() {
  ensurePaymentLeaderboardTabButton();

  const podiumEl = document.getElementById("lbPodium");
  const listEl = document.getElementById("leaderboardList");
  if (!podiumEl || !listEl) return;

  const myRankText = document.getElementById("myRankText");
  const myScoreLabel = document.getElementById("myScoreLabel");
  const myScoreValue = document.getElementById("myScoreValue");

  let payoutSummary = document.getElementById("payoutLeaderboardSummary");
  if (activeLeaderboardTab === "payouts") {
    if (!payoutSummary) {
      payoutSummary = document.createElement("div");
      payoutSummary.id = "payoutLeaderboardSummary";
      payoutSummary.className = "payout-summary-banner";
      podiumEl.insertAdjacentElement("beforebegin", payoutSummary);
    }
    payoutSummary.innerHTML = `
      <div class="payout-sum-card">
        <div class="payout-sum-val">${totalCommunityPaidTon.toFixed(4)} TON</div>
        <div class="payout-sum-lbl">Total Paid Out</div>
      </div>
      <div class="payout-sum-card">
        <div class="payout-sum-val" style="color:#7dd3fc;">${totalCommunityPaidCount}</div>
        <div class="payout-sum-lbl">Verified Payouts</div>
      </div>
    `;
  } else if (payoutSummary) {
    payoutSummary.remove();
  }

  if (activeLeaderboardTab === "payouts") {
    const sortedPaid = cachedPaymentLeaderboard;
    const myIdx = sortedPaid.findIndex(u => u.id === USER_ID);
    const myPaidStats = getMyTotalPaidStats();

    if (myRankText && myScoreLabel && myScoreValue) {
      myRankText.innerText = myIdx >= 0 ? `Rank: #${myIdx + 1}` : "Rank: #--";
      myScoreLabel.innerText = "Your Paid Withdrawals";
      myScoreValue.innerText = `${myPaidStats.paidTon.toFixed(4)} TON (${myPaidStats.paidCount})`;
    }

    if (sortedPaid.length === 0) {
      podiumEl.innerHTML = "";
      listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:16px 0;">No verified payouts recorded yet.</p>`;
      return;
    }

    const top3Paid = [
      { user: sortedPaid[1], rank: 2, cls: "rank-2", badge: "#2" },
      { user: sortedPaid[0], rank: 1, cls: "rank-1", badge: "#1" },
      { user: sortedPaid[2], rank: 3, cls: "rank-3", badge: "#3" }
    ];

    podiumEl.innerHTML = top3Paid.map(slot => {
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
      return `
        <div class="podium-card ${slot.cls}">
          <div class="podium-crown" style="font-size:12px;font-weight:800;color:${slot.rank === 1 ? "#fbbf24" : "#cbd5e1"};">${slot.badge}</div>
          <div class="podium-avatar">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
          <div class="podium-name">${escapeHtml(u.name)}</div>
          <div class="podium-score" style="color:#34d399;">${u.totalPaidTon.toFixed(4)} TON</div>
          <div class="podium-sub">${u.payoutCount} Payout${u.payoutCount !== 1 ? "s" : ""}</div>
        </div>
      `;
    }).join("");

    const restPaid = sortedPaid.slice(3, 50);
    if (restPaid.length === 0) {
      listEl.innerHTML = `<p style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 0;">More verified earners will appear here as payouts complete.</p>`;
      return;
    }

    listEl.innerHTML = restPaid.map((u, idx) => {
      const rank = idx + 4;
      const isMe = u.id === USER_ID;
      const sub = u.lastAddress ? shortenAddress(u.lastAddress) : maskUserId(u.id);

      return `
        <div class="lb-row ${isMe ? "is-me" : ""}">
          <div class="lb-left">
            <div class="lb-rank-num">#${rank}</div>
            <div class="lb-avatar-sm">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
            <div class="lb-user-meta">
              <div class="lb-user-name">${escapeHtml(u.name)} ${isMe ? "(You)" : ""}</div>
              <div class="lb-user-sub">${escapeHtml(sub)} • ${u.payoutCount} Payout${u.payoutCount !== 1 ? "s" : ""}</div>
            </div>
          </div>
          <div class="lb-right">
            <div class="lb-score-val" style="color:#34d399;">${u.totalPaidTon.toFixed(4)} TON</div>
          </div>
        </div>
      `;
    }).join("");
    return;
  }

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
// 21. Referral Functions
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
    showToast("Copied to clipboard.");
  } catch (e) {
    showToast("Could not copy.");
  }
  document.body.removeChild(ta);
}

function shareReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("Bot username is not configured yet.");
  }
  const text = encodeURIComponent(`Spin the Lucky Wheel on ${APP_NAME}, win TON rewards, and claim free daily spins. Start the bot to join:`);
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${text}`;

  if (tg && tg.openTelegramLink) tg.openTelegramLink(shareUrl);
  else window.open(shareUrl, "_blank");
}

// =========================================================
// 22. TON Connect (Dark Theme) + Manual Address + Withdraw
// =========================================================
function isValidTonAddress(addr) {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(String(addr || "").trim());
}

function toFriendlyTonAddress(rawAddr) {
  try {
    const fn = window.TON_CONNECT_UI?.toUserFriendlyAddress || window.TonConnectUI?.toUserFriendlyAddress;
    if (typeof fn === "function") return fn(rawAddr);
  } catch (e) {}
  return rawAddr;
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
      const friendlyAddress = toFriendlyTonAddress(wallet.account.address);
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
    renderPromoteHubDynamicData();
  }
}

function initTonConnect() {
  const btnRoot = document.getElementById("ton-connect-btn");
  const botUsername = (CONFIG.botUsername || "").replace(/^@/, "").trim();

  if (tonConnectInitialized && tonConnectUI) {
    if (botUsername) {
      try {
        tonConnectUI.uiOptions = {
          uiPreferences: { theme: "DARK", borderRadius: "m" },
          actionsConfiguration: { twaReturnUrl: `https://t.me/${botUsername}?startapp=withdraw` }
        };
      } catch (e) {}
    }
    return;
  }

  if (!window.TON_CONNECT_UI) {
    if (tonConnectRetryCount < 12) {
      tonConnectRetryCount += 1;
      setTimeout(initTonConnect, 350);
    }
    return;
  }

  tonConnectInitialized = true;
  const manifestUrl = (CONFIG.tonConnectManifestUrl || "").trim()
    ? CONFIG.tonConnectManifestUrl.trim()
    : new URL("tonconnect-manifest.json", window.location.href).href;

  const tcOptions = {
    manifestUrl: manifestUrl,
    uiPreferences: {
      theme: "DARK",
      borderRadius: "m"
    }
  };

  if (btnRoot) {
    tcOptions.buttonRootId = "ton-connect-btn";
  }

  if (botUsername) {
    tcOptions.actionsConfiguration = {
      twaReturnUrl: `https://t.me/${botUsername}?startapp=withdraw`
    };
  }

  tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI(tcOptions);
  tonConnectUI.onStatusChange((wallet) => syncTonConnectWalletToServer(wallet));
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
  setWithdrawAmount("MAX");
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

  if (tonAmountNum > roundTon(userData.tonBalance)) {
    return showToast("Insufficient TON balance for this withdrawal.");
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
      getTonSvgIcon(36),
      true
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
// 23. Ultra-Fast Parallel App Bootstrap
// =========================================================
document.addEventListener("DOMContentLoaded", () => {
  injectDynamicStylesAndOverlays();

  if (!USER_ID) {
    renderBlockedScreen(
      "Open Inside Telegram",
      "This Mini App is only available inside Telegram. Please launch it from the official Telegram bot."
    );
    return;
  }

  const deepTabs = new Set(["home", "spin", "ranks", "refer", "withdraw", "promote"]);
  if (deepTabs.has(INITIAL_START_PARAM)) {
    if (!switchTab(INITIAL_START_PARAM)) {
      const pageMap = {
        home: "index.html",
        spin: "spin.html",
        ranks: "leaderboard.html",
        refer: "refer.html",
        withdraw: "withdraw.html"
      };
      const targetPage = pageMap[INITIAL_START_PARAM];
      if (targetPage && !window.location.pathname.endsWith(targetPage)) {
        markAppEntered();
        window.location.replace(targetPage);
        return;
      }
    }
  }

  hydrateUiFromCache();
  rebuildMergedTasks();
  drawSpinWheel();
  renderAll();

  if (hasHydratedCache) {
    hideSpinLoader(true);
  }

  initFirebaseConfigListener();
  initDynamicTasksListener();
  initUserInFirebase();
  loadLeaderboardData();
  loadPublicPayoutsData();
  fetchLiveTonPrice();
});
