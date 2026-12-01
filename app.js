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
// এখানে আপনার Cloudflare Worker-এর আসল URL বসান (শেষে "/" দেবেন না)
const WORKER_URL = "https://security-domen-4cea.mh3755904.workers.dev";

async function callApi(endpoint, body = {}) {
  const res = await fetch(`${WORKER_URL}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Init-Data": tg?.initData || ""
    },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "Server request failed. Please try again.");
  }
  return data;
}

// =========================================================
// 3. Dynamic Configuration (Synced from Firebase `config`)
// =========================================================
const DEFAULT_SPIN_SEGMENTS = [
  { label: "0.001 TON",  type: "ton",  value: 0.001,  weight: 30, color: "#1d4ed8" },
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
  spinSegments: DEFAULT_SPIN_SEGMENTS
};

let CONFIG = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
let SPIN_SEGMENTS = [...DEFAULT_SPIN_SEGMENTS];
let isConfigLoaded = false;

// =========================================================
// 4. Telegram WebApp & User Verification
// =========================================================
const tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) {
  tg.ready();
  tg.expand();
  try {
    tg.setHeaderColor("#090e1a");
    tg.setBackgroundColor("#090e1a");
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
  withdrawHistory: {}
};

let isFirebaseLoaded = false;
let isSpinning = false;
let isWithdrawing = false;
let isAdsterraRunning = false;
let currentWheelDeg = 0;
let activeLeaderboardTab = "ton";
let cachedLeaderboardUsers = [];
let cachedPublicPayouts = [];
let adsgramController = null;
let loadedMonetagZone = "";
let loadedBannerKey = "";
let tonConnectInitialized = false;
let tonConnectUI = null;

// =========================================================
// 5. Entry-Only Spin Loader (Same Wheel Design as Spin Page)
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
  } catch (e) {}
}

function hydrateUiFromSessionCache() {
  try {
    const cachedCfg = sessionStorage.getItem("spinton_cache_config");
    const cachedSegs = sessionStorage.getItem("spinton_cache_segments");
    const cachedUsr = sessionStorage.getItem("spinton_cache_user");

    if (cachedCfg) {
      CONFIG = { ...DEFAULT_CONFIG, ...JSON.parse(cachedCfg) };
    }
    if (cachedSegs) {
      const parsedSegs = JSON.parse(cachedSegs);
      if (Array.isArray(parsedSegs) && parsedSegs.length > 0) {
        SPIN_SEGMENTS = parsedSegs;
      }
    }
    if (cachedUsr && USER_ID) {
      const parsedUsr = JSON.parse(cachedUsr);
      if (String(parsedUsr.id) === USER_ID) {
        userData = { ...userData, ...parsedUsr };
      }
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
        background: radial-gradient(circle at top, #1a2744 0%, #090e1a 65%, #050811 100%);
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
        transform: scale(1.04);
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
        inset: -18px;
        border-radius: 50%;
        background: radial-gradient(circle, rgba(56, 189, 248, 0.32), rgba(139, 92, 246, 0.16) 55%, transparent 72%);
        filter: blur(14px);
        animation: loaderPulse 1.5s ease-in-out infinite;
        pointer-events: none;
      }
      .spin-loader-title {
        font-size: 20px;
        font-weight: 800;
        background: linear-gradient(90deg, #38bdf8, #c084fc, #fbbf24, #38bdf8);
        background-size: 200% auto;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        animation: gradientFlow 3s linear infinite;
        letter-spacing: 0.4px;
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
        0%, 100% { opacity: 0.6; }
        50% { opacity: 1; }
      }

      /* Smooth Moving Text for Tasks & Notice */
      .task-left {
        min-width: 0;
        overflow: hidden;
      }
      .task-title {
        background: linear-gradient(90deg, #f8fafc, #7dd3fc, #c4b5fd, #f8fafc);
        background-size: 200% auto;
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        animation: gradientFlow 4s linear infinite, gentleSlideText 5s ease-in-out infinite alternate;
      }
      .task-desc {
        color: #cbd5e1;
        animation: gentleSlideText 6s ease-in-out infinite alternate-reverse;
      }
      .task-badge {
        background: linear-gradient(90deg, #fbbf24, #34d399);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
        font-weight: 700;
      }
      .notice-marquee-wrap {
        overflow: hidden;
        white-space: nowrap;
        width: 100%;
      }
      .notice-marquee-track {
        display: inline-block;
        padding-left: 100%;
        animation: noticeTicker 18s linear infinite;
      }
      .notice-marquee-wrap:hover .notice-marquee-track {
        animation-play-state: paused;
      }
      @keyframes noticeTicker {
        0% { transform: translateX(0); }
        100% { transform: translateX(-100%); }
      }
      @keyframes gentleSlideText {
        0% { transform: translateX(0px); }
        100% { transform: translateX(8px); }
      }
      @keyframes gradientFlow {
        0% { background-position: 0% center; }
        100% { background-position: 200% center; }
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
        <div class="spin-loader-title">SpinTON Mini App</div>
        <div class="spin-loader-sub">Loading Lucky Wheel & Rewards...</div>
      </div>
    `;
    document.body.appendChild(loader);
    drawWheelOnCanvas(document.getElementById("loaderSpinWheelCanvas"));
  }
}

function hideSpinLoader(immediate = false) {
  markAppEntered();
  const loader = document.getElementById("appSpinLoader");
  if (!loader || loader.classList.contains("hidden")) return;

  const minDisplayMs = immediate ? 0 : 950;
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
// 6. Helpers
// =========================================================
function haptic(type = "light") {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch (e) {}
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

function renderBlockedScreen(title, message) {
  hideSpinLoader(true);
  const main = document.querySelector("main.container");
  const nav = document.querySelector("nav.bottom-nav");
  if (nav) nav.style.display = "none";
  if (main) {
    main.innerHTML = `
      <div class="card" style="text-align:center; padding:28px 18px; margin-top:30px;">
        <div style="font-size:38px; margin-bottom:10px;">🔒</div>
        <h3 style="font-size:16px; margin-bottom:8px; color:#f8fafc;">${escapeHtml(title)}</h3>
        <p style="font-size:13px; color:#94a3b8; line-height:1.6;">${escapeHtml(message)}</p>
      </div>
    `;
  }
}

// =========================================================
// 7. Load & Listen to Firebase Config (Read-Only)
// =========================================================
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

// =========================================================
// 8. Secure User Init via Worker & Live Read Sync
// =========================================================
async function initUserInFirebase() {
  if (!USER_ID || !userRef) return;

  try {
    // সার্ভার থেকেই ইউজার তৈরি/আপডেট ও রেফারেল বোনাস প্রসেস হবে
    await callApi("/api/init-user");

    userRef.on("value", (snap) => {
      if (snap.exists()) {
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
          withdrawHistory: val.withdrawHistory || {}
        };
        isFirebaseLoaded = true;
        saveUiSessionCache();
        hideSpinLoader();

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
      }
    });
  } catch (err) {
    console.error("Sync Error:", err);
    hideSpinLoader(true);
    showToast("❌ " + (err.message || "Connection error. Please try again."));
  }
}

// =========================================================
// 9. Render UI Across All Pages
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

function renderHomePage() {
  const homeTon = document.getElementById("homeTon");
  if (!homeTon) return;

  const noticeBox = document.querySelector(".notice-box");
  if (noticeBox && CONFIG.noticeText) {
    noticeBox.innerHTML = `
      <div class="notice-marquee-wrap">
        <div class="notice-marquee-track">
          📢 <strong>Announcement:</strong> ${escapeHtml(CONFIG.noticeText)}
        </div>
      </div>
    `;
  }

  homeTon.innerText = roundTon(userData.tonBalance).toFixed(4);
  document.getElementById("homeSpins").innerText = userData.spins || 0;

  const dailyReward = Number(CONFIG.rewardSpins.dailyBonus || 0);
  document.getElementById("dailyBonusRewardText").innerText = `+${dailyReward} Spin${dailyReward !== 1 ? "s" : ""}`;

  const adsToday = userData.dailyCounts.adsgram + userData.dailyCounts.monetag + userData.dailyCounts.adsterra;
  document.getElementById("statAdsToday").innerText = adsToday;
  document.getElementById("statTotalSpins").innerText = userData.totalSpins || 0;

  const dailyBtn = document.getElementById("dailyBonusBtn");
  const hoursPassed = (getServerNow() - (userData.lastDailyClaim || 0)) / (1000 * 60 * 60);
  if (userData.lastDailyClaim > 0 && hoursPassed < 24) {
    dailyBtn.disabled = true;
    dailyBtn.innerText = "Daily Bonus Claimed Today ✓";
  } else {
    dailyBtn.disabled = false;
    dailyBtn.innerText = "Claim Daily Free Spins";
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
      if (!CONFIG.adsgramTaskBlockId) {
        taskWidget.parentElement.style.display = "none";
      } else {
        taskWidget.parentElement.style.display = "block";
      }
    }

    const btnTg = document.getElementById("btnTgJoin");
    if (btnTg) {
      if (userData.completedSocial["tg_channel"]) {
        btnTg.disabled = true;
        btnTg.innerText = "Completed ✓";
      } else {
        btnTg.disabled = false;
        btnTg.innerText = "Join";
      }
    }
  }
}

function renderSpinPage() {
  const spinCountEl = document.getElementById("spinPageSpins");
  if (!spinCountEl) return;

  spinCountEl.innerText = userData.spins || 0;
  document.getElementById("spinPageTon").innerText = roundTon(userData.tonBalance).toFixed(4);

  const btnSpin = document.getElementById("btnSpinNow");
  const btnNeed = document.getElementById("btnNeedSpins");
  if (!isSpinning) {
    if ((userData.spins || 0) <= 0) {
      btnSpin.disabled = true;
      btnSpin.innerText = "No Spins Left • Earn Free Spins";
      if (btnNeed) btnNeed.style.display = "flex";
    } else {
      btnSpin.disabled = false;
      btnSpin.innerText = "🎡 Spin Wheel (1 Spin)";
      if (btnNeed) btnNeed.style.display = "none";
    }
  }

  const listEl = document.getElementById("recentSpinsList");
  const arr = Object.values(userData.spinHistory || {});
  if (arr.length > 0) {
    arr.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    listEl.innerHTML = arr.slice(0, 10).map(item => `
      <div class="history-item">
        <div>
          <strong>🎡 ${escapeHtml(item.label)}</strong><br>
          <small style="color:var(--text-muted);">${escapeHtml(item.timeStr || "")}</small>
        </div>
        <span class="status-paid">Won</span>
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
    referLinkBox.innerText = "Loading your referral link...";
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
    walletBadge.innerText = userData.walletType === "tonconnect" ? "TON Connect ✓" : "Wallet Saved ✓";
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

      return `
        <div class="history-item">
          <div>
            <strong>TON</strong> (${escapeHtml(shortenAddress(item.tonAddress))})<br>
            <small style="color:var(--text-muted)">${escapeHtml(item.date)} • ${escapeHtml(item.tonAmount)} TON</small>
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
// 10. Public Verified Payouts (Transparency & Proof)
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
        <span>✅ Verified Community Payouts</span>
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
         <a href="${escapeHtml(channelLink)}" target="_blank" style="color:#38bdf8; font-weight:600; text-decoration:none;">Proof Channel ↗</a>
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

  listEl.innerHTML = channelBanner + cachedPublicPayouts.map(item => `
    <div class="history-item">
      <div>
        <strong>💎 ${escapeHtml(item.tonAmount)} TON</strong>
        <span style="font-size:11px; color:var(--text-muted);">→ ${escapeHtml(shortenAddress(item.tonAddress))}</span><br>
        <small style="color:var(--text-muted);">${escapeHtml(maskUserId(item.userId))} • ${escapeHtml(item.date || "")}</small>
      </div>
      <span class="status-paid">Verified Paid</span>
    </div>
  `).join("");
}

// =========================================================
// 11. Daily Bonus & Tasks (100% Server-Verified)
// =========================================================
async function claimDailyBonus() {
  haptic("medium");
  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Syncing, please wait...");

  const btn = document.getElementById("dailyBonusBtn");
  btn.disabled = true;

  try {
    const res = await callApi("/api/daily-bonus");
    showToast(`🎉 +${res.reward} daily free spin${res.reward !== 1 ? "s" : ""} claimed!`);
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
    return showToast("Today's Adsgram ad limit reached!");
  }
  if (!adsgramController) {
    return showToast("No video ads available right now. Please try again later.");
  }

  const btn = document.getElementById("btnAdsgram");
  btn.disabled = true;
  btn.innerText = "Loading...";

  adsgramController.show()
    .then(() => {
      // AdsGram S2S থেকে Cloudflare Worker-এর মাধ্যমে সরাসরি স্পিন ক্রেডিট হবে
      showToast("⏳ Ad completed! Crediting your bonus spin...");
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
    return showToast("Today's Monetag limit reached!");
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
        showToast(`✅ +${res.reward} bonus spin${res.reward !== 1 ? "s" : ""} added!`);
      } catch (apiErr) {
        showToast("❌ " + (apiErr.message || "Could not verify reward."));
      }
    })
    .catch(() => {
      showToast("❌ Could not load ad. Please try again.");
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
    return showToast("Today's website visit limit reached!");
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
    return showToast("❌ " + err.message);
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
        showToast(`✅ Visit completed! +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
      } catch (err) {
        showToast("❌ " + err.message);
      } finally {
        isAdsterraRunning = false;
        btn.disabled = false;
        btn.innerText = "Visit";
      }
    }
  }, 1000);
}

function completeSocialTask(taskId) {
  haptic();
  if (!isFirebaseLoaded || !isConfigLoaded || userData.completedSocial[taskId]) return;

  const channelUrl = (CONFIG.telegramChannelUrl || "").trim();
  if (!channelUrl || !/^https?:\/\//i.test(channelUrl)) {
    return showToast("Official channel task is currently unavailable.");
  }

  if (tg && tg.openTelegramLink && channelUrl.startsWith("https://t.me/")) {
    tg.openTelegramLink(channelUrl);
  } else if (tg && tg.openLink) {
    tg.openLink(channelUrl);
  } else {
    window.open(channelUrl, "_blank");
  }

  const btn = document.getElementById("btnTgJoin");
  btn.disabled = true;
  btn.innerText = "Verifying...";

  setTimeout(async () => {
    try {
      const res = await callApi("/api/task/social-claim", { taskId });
      showToast(`🎉 Channel task completed! +${res.reward} spin${res.reward !== 1 ? "s" : ""} added.`);
    } catch (err) {
      btn.disabled = false;
      btn.innerText = "Join";
      showToast("❌ " + err.message);
    }
  }, 5000);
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
      // AdsGram Task S2S থেকে Cloudflare Worker-এর মাধ্যমে সরাসরি স্পিন ক্রেডিট হবে
      showToast("⏳ Sponsor task completed! Crediting your spin...");
    });
  }
}

// =========================================================
// 12. Lucky Spin Wheel (Canvas + Server-Side Reward Engine)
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

    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.closePath();
    ctx.fillStyle = seg.color || "#1d4ed8";
    ctx.fill();

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#0b1120";
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(startAngle + sliceAngle / 2);
    ctx.textAlign = "right";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11.5px 'Segoe UI', sans-serif";
    ctx.shadowColor = "rgba(0,0,0,0.6)";
    ctx.shadowBlur = 3;
    ctx.fillText(seg.label, radius - 14, 4);
    ctx.restore();
  }
}

function drawSpinWheel() {
  drawWheelOnCanvas(document.getElementById("spinWheelCanvas"));
  drawWheelOnCanvas(document.getElementById("loaderSpinWheelCanvas"));
}

async function spinWheel() {
  haptic("medium");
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
    return showToast("❌ " + (err.message || "Could not start spin!"));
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

  setTimeout(() => {
    haptic("heavy");
    if (resultBox) {
      resultBox.innerText = winSeg.type === "ton"
        ? `🎉 Congratulations! You won ${winSeg.label}!`
        : `🎉 Awesome! You received ${winSeg.label}!`;
      resultBox.classList.add("show");
    }
    showToast(`🎉 You won ${winSeg.label}!`);
    isSpinning = false;
    renderAll();
  }, 4300);
}

// =========================================================
// 13. Live Leaderboard Logic
// =========================================================
function loadLeaderboardData() {
  const listEl = document.getElementById("leaderboardList");
  if (!listEl) return;

  db.ref("users").on("value", (snap) => {
    const users = [];
    snap.forEach(child => {
      const u = child.val();
      if (u && u.id && !u.isBanned) {
        users.push({
          id: String(u.id),
          name: u.name || "Telegram Player",
          username: u.username || "",
          totalTonEarned: roundTon(u.totalTonEarned ?? u.tonBalance ?? 0),
          referCount: Number(u.referCount || 0),
          totalSpins: Number(u.totalSpins || 0)
        });
      }
    });
    cachedLeaderboardUsers = users;
    renderLeaderboardUI();
  }, (err) => {
    console.error("Leaderboard Error:", err);
    listEl.innerHTML = `<p style="font-size:12px; color:var(--danger); text-align:center; padding:16px 0;">Failed to load leaderboard.</p>`;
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
    { user: sorted[1], rank: 2, cls: "rank-2", medal: "🥈" },
    { user: sorted[0], rank: 1, cls: "rank-1", medal: "👑" },
    { user: sorted[2], rank: 3, cls: "rank-3", medal: "🥉" }
  ];

  podiumEl.innerHTML = top3.map(slot => {
    if (!slot.user) {
      return `
        <div class="podium-card ${slot.cls}">
          <div class="podium-crown">${slot.medal}</div>
          <div class="podium-avatar">?</div>
          <div class="podium-name">Empty</div>
          <div class="podium-score">--</div>
        </div>
      `;
    }
    const u = slot.user;
    const score = isTon ? `${u.totalTonEarned.toFixed(4)} TON` : `${u.referCount} Refs`;
    const sub = isTon ? `${u.totalSpins} Spins` : `${u.totalTonEarned.toFixed(3)} TON`;
    return `
      <div class="podium-card ${slot.cls}">
        <div class="podium-crown">${slot.medal}</div>
        <div class="podium-avatar">${escapeHtml(u.name.charAt(0).toUpperCase())}</div>
        <div class="podium-name">${escapeHtml(u.name)}</div>
        <div class="podium-score">${escapeHtml(score)}</div>
        <div class="podium-sub">#${slot.rank} • ${escapeHtml(sub)}</div>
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
// 14. Referral Functions
// =========================================================
function copyReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("Bot username is not configured yet.");
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link)
      .then(() => showToast("📋 Referral link copied!"))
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
    showToast("📋 Referral link copied!");
  } catch (e) {
    showToast("❌ Could not copy link.");
  }
  document.body.removeChild(ta);
}

function shareReferLink() {
  haptic();
  const link = document.getElementById("referLinkBox").innerText;
  if (!link.startsWith("https://t.me/")) {
    return showToast("Bot username is not configured yet.");
  }
  const text = encodeURIComponent("Spin the Lucky Wheel, win TON rewards, and claim free daily spins! Join me now:");
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${text}`;

  if (tg && tg.openTelegramLink) {
    tg.openTelegramLink(shareUrl);
  } else {
    window.open(shareUrl, "_blank");
  }
}

// =========================================================
// 15. TON Connect + Manual Address + Secure TON Withdraw
// =========================================================
function isValidTonAddress(addr) {
  return /^(EQ|UQ|kQ|0Q)[A-Za-z0-9_-]{46}$/.test(String(addr || "").trim());
}

function initTonConnect() {
  if (tonConnectInitialized) return;
  const btnRoot = document.getElementById("ton-connect-btn");
  if (!btnRoot || !window.TON_CONNECT_UI) return;

  tonConnectInitialized = true;
  const manifestUrl = (CONFIG.tonConnectManifestUrl || "").trim()
    ? CONFIG.tonConnectManifestUrl.trim()
    : new URL("tonconnect-manifest.json", window.location.href).href;

  tonConnectUI = new window.TON_CONNECT_UI.TonConnectUI({
    manifestUrl: manifestUrl,
    buttonRootId: "ton-connect-btn"
  });

  tonConnectUI.onStatusChange(async (wallet) => {
    if (!isFirebaseLoaded) return;

    try {
      if (wallet && wallet.account && wallet.account.address) {
        const friendlyAddress = window.TON_CONNECT_UI.toUserFriendlyAddress(wallet.account.address);
        if (userData.tonAddress !== friendlyAddress || userData.walletType !== "tonconnect") {
          await callApi("/api/wallet", { tonAddress: friendlyAddress, walletType: "tonconnect" });
          showToast("✅ TON Wallet connected successfully!");
        }
      } else if (userData.walletType === "tonconnect") {
        await callApi("/api/wallet", { tonAddress: "", walletType: "" });
        showToast("TON Wallet disconnected.");
      }
    } catch (err) {
      showToast("❌ " + err.message);
    }
  });
}

async function saveManualTonAddress() {
  haptic();
  if (!isFirebaseLoaded) return showToast("Please wait...");

  const input = document.getElementById("manualTonAddress");
  const addr = input.value.trim();

  if (!isValidTonAddress(addr)) {
    return showToast("❌ Enter a valid TON address (48 chars starting with EQ or UQ).");
  }

  try {
    await callApi("/api/wallet", { tonAddress: addr, walletType: "manual" });
    showToast("✅ TON wallet address saved!");
  } catch (e) {
    showToast("❌ " + (e.message || "Failed to save address."));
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

  if (!isFirebaseLoaded || !isConfigLoaded) return showToast("Syncing data, please wait...");
  if (isWithdrawing) return;

  const tonAddr = (userData.tonAddress || "").trim();
  if (!isValidTonAddress(tonAddr)) {
    return showToast("❌ Please connect or save your TON wallet address first.");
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
    showToast("✅ TON withdrawal request submitted!");
  } catch (err) {
    showToast("❌ " + (err.message || "Failed to submit withdrawal request."));
  } finally {
    isWithdrawing = false;
    submitBtn.disabled = false;
    submitBtn.innerText = "Submit TON Withdrawal";
  }
}

// =========================================================
// 16. App Bootstrap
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

  hydrateUiFromSessionCache();
  drawSpinWheel();
  renderAll();

  await initFirebaseConfigListener();
  if (!CONFIG.maintenanceMode) {
    await initUserInFirebase();
    loadLeaderboardData();
    loadPublicPayoutsData();
  } else {
    hideSpinLoader(true);
  }
});
