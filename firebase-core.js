(function () {
  const firebaseConfig = {
    apiKey: "AIzaSyBR9cx11EjwDzoCshY_8_j-pBix_brYA50",
    authDomain: "ads-earning-26019.firebaseapp.com",
    databaseURL: "https://ads-earning-26019-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "ads-earning-26019",
    storageBucket: "ads-earning-26019.firebasestorage.app",
    messagingSenderId: "226920017119",
    appId: "1:226920017119:web:f9e5d2baac8cc86ab30d6a"
  };

  // লাইভ করার আগে এখানে আপনার নিজের টেলিগ্রাম আইডি বসাবেন (@userinfobot থেকে পাবেন)
  const ADMIN_TG_ID = "YOUR_TELEGRAM_ID";

  if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
  }
  const auth = firebase.auth();
  const db = firebase.database();

  const platformMeta = {
    youtube: { icon: "fa-brands fa-youtube text-yt", name: "YouTube" },
    telegram: { icon: "fa-brands fa-telegram text-tg", name: "Telegram" },
    facebook: { icon: "fa-brands fa-facebook text-fb", name: "Facebook" },
    tiktok: { icon: "fa-brands fa-tiktok text-tt", name: "TikTok" },
    twitter: { icon: "fa-brands fa-x-twitter text-x", name: "Twitter/X" },
    website: { icon: "fa-solid fa-globe text-web", name: "Website" }
  };

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg, type) {
    let el = document.getElementById("app-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "app-toast";
      document.body.appendChild(el);
    }
    const colors = { success: "#059669", error: "#dc2626", warning: "#d97706", info: "#2563eb" };
    el.style.backgroundColor = colors[type] || colors.info;
    el.innerText = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function compressImage(file, maxWidth, quality) {
    maxWidth = maxWidth || 640;
    quality = quality || 0.55;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          let w = img.width, h = img.height;
          if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
          canvas.width = w;
          canvas.height = h;
          canvas.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function initAppCore(onReady) {
    const tg = window.Telegram && window.Telegram.WebApp;
    let tgUser = null;
    if (tg) {
      tg.ready();
      tg.expand();
      tgUser = tg.initDataUnsafe && tg.initDataUnsafe.user;
    }

    const fallbackId = localStorage.getItem("demo_tg_id") || String(Math.floor(100000 + Math.random() * 900000));
    localStorage.setItem("demo_tg_id", fallbackId);

    const rawTgId = String((tgUser && tgUser.id) || fallbackId);
    const currentUserId = "tg_" + rawTgId;
    const currentUserName = tgUser ? (tgUser.first_name + " " + (tgUser.last_name || "")).trim() : "DemoUser (" + fallbackId + ")";
    const isAdmin = rawTgId === ADMIN_TG_ID || ADMIN_TG_ID === "YOUR_TELEGRAM_ID";

    const elName = document.getElementById("user-name");
    const elId = document.getElementById("user-id");
    const elAv = document.getElementById("user-avatar");
    if (elName) elName.innerText = currentUserName;
    if (elId) elId.innerText = rawTgId;
    if (elAv) elAv.innerText = currentUserName.charAt(0).toUpperCase();

    let sharedUserData = { earnBalance: 0, adBalance: 0, totalApproved: 0, totalRejected: 0 };
    let sharedSettings = {
      minDeposit: 50, minWithdraw: 100, minTaskRate: 1.0,
      serviceFeePercent: 5, bkashNumber: "01700000000", nagadNumber: "01800000000"
    };

    const finishLoading = () => {
      const loader = document.getElementById("loader");
      if (loader) loader.classList.add("hidden");
    };

    if (window.location.protocol === "file:") {
      const warn = document.getElementById("local-warn");
      if (warn) warn.classList.remove("hidden");
    }

    let initialized = false;

    auth.signInAnonymously().catch((err) => {
      finishLoading();
      showToast("Firebase Auth সমস্যা: Netlify/Vercel-এ আপলোড করুন অথবা Anonymous Auth অন করুন।", "error");
      console.error(err);
    });

    auth.onAuthStateChanged(async (fbUser) => {
      if (!fbUser || initialized) return;
      initialized = true;

      try {
        const userRef = db.ref("users/" + currentUserId);
        const snap = await userRef.once("value");
        if (!snap.exists()) {
          await userRef.set({
            tgId: rawTgId, uid: fbUser.uid, name: currentUserName,
            earnBalance: 0, adBalance: isAdmin ? 500 : 0,
            totalApproved: 0, totalRejected: 0, createdAt: Date.now()
          });
        } else {
          await userRef.update({ uid: fbUser.uid, name: currentUserName });
        }

        const setRef = db.ref("settings");
        const setSnap = await setRef.once("value");
        if (!setSnap.exists()) {
          await setRef.set(sharedSettings);
        }

        userRef.on("value", (uSnap) => {
          if (uSnap.exists()) {
            sharedUserData = uSnap.val();
            const eBal = document.getElementById("earn-balance");
            const aBal = document.getElementById("ad-balance");
            if (eBal) eBal.innerText = Number(sharedUserData.earnBalance || 0).toFixed(2);
            if (aBal) aBal.innerText = Number(sharedUserData.adBalance || 0).toFixed(2);
            if (window.onUserDataUpdate) window.onUserDataUpdate(sharedUserData);
          }
        });

        setRef.on("value", (sSnap) => {
          if (sSnap.exists()) {
            sharedSettings = sSnap.val();
            if (window.onSettingsUpdate) window.onSettingsUpdate(sharedSettings);
          }
        });

        finishLoading();
        onReady({
          currentUserId, rawTgId, currentUserName, isAdmin,
          isDefaultAdmin: ADMIN_TG_ID === "YOUR_TELEGRAM_ID",
          fbUser,
          getUserData: () => sharedUserData,
          getSettings: () => sharedSettings
        });
      } catch (err) {
        finishLoading();
        showToast("ডাটাবেস এরর: " + err.message, "error");
      }
    });
  }

  window.AppCore = { db, auth, platformMeta, esc, showToast, compressImage, initAppCore };
})();