// app.js — CashOrbit User Mini App Entry & Orchestrator
import {
  auth,
  db,
  ref,
  get,
  set,
  update,
  push,
  onValue,
  runTransaction,
  serverTimestamp,
  signOut,
  isFirebaseConfigured,
  ensureAnonymousAuth
} from "./firebase.js";
import { initTelegramApp, setTelegramBackButton, triggerHaptic } from "./telegram.js";
import { initNotificationsModule, createUserNotification } from "./notifications.js";
import { updateAdUiState, startDemoAdWatch } from "./ads.js";
import { initWalletModule, renderWalletSummary, calculateDemoBdt } from "./wallet.js";
import { initLeaderboardModule, syncUserLeaderboard } from "./leaderboard.js";
import {
  initReferralModule,
  renderReferralSummary,
  generateDemoReferralCode,
  ensureReferralCodeRegistered,
  applyReferralCode
} from "./referral.js";

const DEFAULT_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#102045"/><circle cx="40" cy="31" r="14" fill="#00e5ff" opacity="0.8"/><path d="M16 68c4-14 44-14 48 0" fill="#2979ff" opacity="0.85"/></svg>`
  );

const DAILY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

const state = {
  uid: null,
  tgInfo: null,
  profile: null,
  wallet: null,
  stats: null,
  referral: null,
  generalSettings: {
    conversionRateBdtPer1000: 10,
    minWithdrawalCoins: 1000,
    maintenanceMode: false,
    maintenanceMessage: "CashOrbit Demo is undergoing maintenance.",
    specialTasks: []
  },
  rewardsSettings: {
    dailyBonusCoins: 50,
    referralRewardCoins: 100,
    adWatchDemoCoins: 20,
    adCooldownSeconds: 30
  },
  adsSettings: {
    adsEnabled: true,
    monetagZoneId: "",
    demoSimulationEnabled: true
  },
  leaderboardSettings: {
    enabled: true,
    defaultCategory: "coinsEarned",
    displayLimit: 20
  },
  displayedBalance: 0,
  activeView: "home",
  previousView: "home"
};

let dailyTimerInterval = null;
let dailyClaimBusy = false;
let specialTaskBusy = false;
let leaderboardController = null;

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setLoadingProgress(percent, text) {
  const bar = document.getElementById("loading-progress-bar");
  const status = document.getElementById("loading-status");
  if (bar) bar.style.width = `${percent}%`;
  if (status && text) status.textContent = text;
}

export function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

async function copyText(text, successMsg = "Copied to clipboard!") {
  try {
    await navigator.clipboard.writeText(String(text || ""));
    triggerHaptic("light");
    showToast(successMsg, "success");
  } catch {
    showToast("Copy failed on this browser.", "error");
  }
}

function animateCoinCounter(targetValue) {
  const el = document.getElementById("home-coin-balance");
  const start = state.displayedBalance;
  const end = Number(targetValue || 0);
  if (start === end) {
    el.textContent = end.toLocaleString();
    return;
  }

  const duration = 550;
  const startTime = performance.now();

  const step = (now) => {
    const progress = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = Math.round(start + (end - start) * eased);
    el.textContent = current.toLocaleString();
    if (progress < 1) {
      requestAnimationFrame(step);
    } else {
      state.displayedBalance = end;
    }
  };
  requestAnimationFrame(step);
}

function switchView(viewName) {
  if (viewName !== "referral") {
    state.previousView = state.activeView === "referral" ? state.previousView : state.activeView;
  }
  state.activeView = viewName;

  document.querySelectorAll(".app-view").forEach((el) => el.classList.remove("active"));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.add("active");

  document.querySelectorAll("#bottom-nav .nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });

  if (viewName === "referral") {
    setTelegramBackButton(true, () => switchView(state.previousView || "profile"));
  } else {
    setTelegramBackButton(false);
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.remove("hidden");
}

function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (el) el.classList.add("hidden");
}

/**
 * Creates initial user node under /users/{uid} on first anonymous login.
 */
async function ensureUserInitialized(uid, tgInfo) {
  const userRef = ref(db, `users/${uid}`);
  const snap = await get(userRef);
  const code = generateDemoReferralCode(uid);

  if (!snap.exists()) {
    const todayStr = new Date().toISOString().slice(0, 10);
    await set(userRef, {
      profile: {
        uid,
        displayName: tgInfo.displayUser.displayName || "Demo Explorer",
        telegramId: tgInfo.displayUser.telegramId,
        telegramUsername: tgInfo.displayUser.username,
        photoUrl: tgInfo.displayUser.photoUrl || "",
        status: "active",
        createdAt: serverTimestamp(),
        lastActiveAt: serverTimestamp()
      },
      demoWallet: {
        balance: 0,
        todayEarned: 0,
        lastEarnDate: todayStr,
        totalEarned: 0,
        totalWithdrawn: 0
      },
      stats: {
        adsWatched: 0,
        lastAdAt: 0,
        dailyClaims: 0,
        lastDailyClaimAt: 0,
        tasksCompleted: 0,
        completedSpecialTasks: {},
        referralCount: 0,
        successfulReferrals: 0
      },
      referral: {
        code,
        referredBy: null,
        referredAt: null
      }
    });

    await ensureReferralCodeRegistered(uid, code);
    await createUserNotification(uid, {
      type: "welcome",
      title: "Welcome to CashOrbit Demo!",
      message: "Explore demo tasks, simulated ads, and the demo wallet. All coins are illustrative only."
    });
  } else {
    const existing = snap.val();
    const myCode = existing?.referral?.code || code;
    await ensureReferralCodeRegistered(uid, myCode);
    await update(ref(db, `users/${uid}/profile`), {
      lastActiveAt: serverTimestamp()
    });
  }
}

/**
 * Credits demo coins atomically and logs transaction + leaderboard sync.
 */
async function awardDemoCoins({ amount, txType, description, statField = null, extraStatUpdates = {} }) {
  const uid = state.uid;
  const coins = Math.max(0, Math.floor(Number(amount || 0)));
  if (!uid || coins <= 0) return;

  const todayStr = new Date().toISOString().slice(0, 10);
  await runTransaction(ref(db, `users/${uid}/demoWallet`), (w) => {
    if (!w) return w;
    const prevToday = w.lastEarnDate === todayStr ? Number(w.todayEarned || 0) : 0;
    w.balance = Number(w.balance || 0) + coins;
    w.totalEarned = Number(w.totalEarned || 0) + coins;
    w.todayEarned = prevToday + coins;
    w.lastEarnDate = todayStr;
    return w;
  });

  await runTransaction(ref(db, `users/${uid}/stats`), (s) => {
    if (!s) return s;
    if (statField) {
      s[statField] = Number(s[statField] || 0) + 1;
    }
    Object.entries(extraStatUpdates).forEach(([k, v]) => {
      s[k] = v;
    });
    return s;
  });

  const txRef = push(ref(db, `transactions/${uid}`));
  await set(txRef, {
    id: txRef.key,
    type: txType,
    amount: coins,
    description,
    note: "DEMO COINS ONLY",
    status: "demo_completed",
    createdAt: serverTimestamp()
  });
}

function updateDailyBonusUi() {
  const homeStatus = document.getElementById("home-daily-status");
  const homeBtn = document.getElementById("btn-home-daily-claim");
  const earnCountdown = document.getElementById("earn-daily-countdown");
  const earnBtn = document.getElementById("btn-earn-daily-claim");
  const earnBadge = document.getElementById("earn-daily-reward-badge");

  const reward = Number(state.rewardsSettings?.dailyBonusCoins ?? 50);
  earnBadge.textContent = `+${reward} Coins`;

  if (dailyTimerInterval) {
    clearInterval(dailyTimerInterval);
    dailyTimerInterval = null;
  }

  const tick = () => {
    const lastClaim = Number(state.stats?.lastDailyClaimAt || 0);
    const diff = DAILY_COOLDOWN_MS - (Date.now() - lastClaim);

    if (diff > 0) {
      const hrs = Math.floor(diff / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      const label = `Next in ${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
      homeStatus.textContent = label;
      earnCountdown.textContent = label;
      homeBtn.disabled = true;
      earnBtn.disabled = true;
    } else {
      homeStatus.textContent = `+${reward} Demo Coins ready!`;
      earnCountdown.textContent = "Available to claim now";
      homeBtn.disabled = false;
      earnBtn.disabled = false;
    }
  };

  tick();
  dailyTimerInterval = setInterval(tick, 1000);
}

async function handleDailyBonusClaim() {
  if (dailyClaimBusy) return;
  const lastClaim = Number(state.stats?.lastDailyClaimAt || 0);
  if (Date.now() - lastClaim < DAILY_COOLDOWN_MS) {
    showToast("Daily demo bonus already claimed. Wait for the countdown.", "error");
    return;
  }

  dailyClaimBusy = true;
  try {
    const reward = Number(state.rewardsSettings?.dailyBonusCoins ?? 50);
    const now = Date.now();
    await awardDemoCoins({
      amount: reward,
      txType: "daily_bonus",
      description: "Daily Demo Bonus Claim",
      statField: "dailyClaims",
      extraStatUpdates: { lastDailyClaimAt: now }
    });

    await createUserNotification(state.uid, {
      type: "daily",
      title: "Daily Demo Bonus Claimed",
      message: `You received +${reward} Demo Coins. Note: client timers are for demo only.`
    });

    triggerHaptic("success");
    showToast(`+${reward} Demo Coins claimed!`, "success");
  } catch (err) {
    console.error("Daily claim error:", err);
    showToast("Failed to claim daily demo bonus.", "error");
  } finally {
    dailyClaimBusy = false;
  }
}

async function showDailyClaimHistory() {
  const listEl = document.getElementById("daily-history-list");
  listEl.innerHTML = `<p class="empty-hint">Loading history...</p>`;
  openModal("modal-daily-history");

  try {
    const snap = await get(ref(db, `transactions/${state.uid}`));
    const raw = snap.val() || {};
    const dailyItems = Object.values(raw)
      .filter((t) => t && t.type === "daily_bonus")
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .slice(0, 20);

    if (!dailyItems.length) {
      listEl.innerHTML = `<p class="empty-hint">No daily demo claims yet.</p>`;
      return;
    }

    listEl.innerHTML = dailyItems
      .map((item) => `
        <div class="history-item">
          <div>
            <div class="history-title">Daily Demo Check-In</div>
            <div class="history-sub">${escapeHtml(new Date(item.createdAt || Date.now()).toLocaleString())}</div>
          </div>
          <div class="history-amount amount-pos">+${Number(item.amount || 0)}</div>
        </div>
      `)
      .join("");
  } catch {
    listEl.innerHTML = `<p class="empty-hint">Could not load daily history.</p>`;
  }
}

function renderSpecialTasks() {
  const container = document.getElementById("special-tasks-list");
  const rawTasks = state.generalSettings?.specialTasks || [];
  const tasksList = Array.isArray(rawTasks) ? rawTasks : Object.values(rawTasks);
  const activeTasks = tasksList.filter((t) => t && t.active !== false);

  if (!activeTasks.length) {
    container.innerHTML = `<p class="empty-hint">No special demo tasks configured by admin.</p>`;
    return;
  }

  const completedMap = state.stats?.completedSpecialTasks || {};

  container.innerHTML = activeTasks
    .map((task) => {
      const done = Boolean(completedMap[task.id]);
      return `
        <div class="glass-card task-card">
          <div class="task-header">
            <div class="feature-icon-box cyan-box">
              <svg class="icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path stroke-linecap="round" stroke-linejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <div class="task-meta">
              <h3>${escapeHtml(task.title)}</h3>
              <p class="meta-subtext">${escapeHtml(task.description || "Admin-configured demo task")}</p>
            </div>
            <span class="reward-pill">+${Number(task.reward || 0)} Coins</span>
          </div>
          <div class="task-footer">
            <span class="status-text">${done ? "Completed (Demo)" : "Available"}</span>
            <button class="btn btn-sm ${done ? "btn-glass" : "btn-primary"} btn-special-task"
              data-task-id="${escapeHtml(task.id)}"
              data-task-title="${escapeHtml(task.title)}"
              data-task-reward="${Number(task.reward || 0)}"
              ${done ? "disabled" : ""} type="button">
              ${done ? "Claimed" : "Complete Demo"}
            </button>
          </div>
        </div>
      `;
    })
    .join("");

  container.querySelectorAll(".btn-special-task").forEach((btn) => {
    btn.addEventListener("click", () => handleSpecialTask(btn.dataset));
  });
}

async function handleSpecialTask(dataset) {
  if (specialTaskBusy) return;
  const taskId = dataset.taskId;
  const reward = Number(dataset.taskReward || 0);
  const title = dataset.taskTitle || "Special Demo Task";

  if (state.stats?.completedSpecialTasks?.[taskId]) {
    showToast("Task already completed.", "error");
    return;
  }

  specialTaskBusy = true;
  try {
    await update(ref(db, `users/${state.uid}/stats/completedSpecialTasks`), {
      [taskId]: Date.now()
    });
    await awardDemoCoins({
      amount: reward,
      txType: "special_task",
      description: `Special Task: ${title}`,
      statField: "tasksCompleted"
    });
    triggerHaptic("success");
    showToast(`+${reward} Demo Coins for "${title}"!`, "success");
  } catch (err) {
    console.error("Special task error:", err);
    showToast("Could not complete demo task.", "error");
  } finally {
    specialTaskBusy = false;
  }
}

function renderAllUserUi() {
  const { profile, wallet, stats, referral, generalSettings, rewardsSettings, adsSettings } = state;
  if (!profile || !wallet) return;

  // Overlay checks (Maintenance or Suspended)
  const overlay = document.getElementById("status-overlay");
  const overlayTitle = document.getElementById("status-overlay-title");
  const overlayMsg = document.getElementById("status-overlay-message");

  if (profile.status === "suspended") {
    overlayTitle.textContent = "Demo Account Suspended";
    overlayMsg.textContent = "This demo account has been suspended by the administrator.";
    overlay.classList.remove("hidden");
  } else if (generalSettings?.maintenanceMode) {
    overlayTitle.textContent = "Maintenance Mode";
    overlayMsg.textContent = generalSettings.maintenanceMessage || "CashOrbit Demo is temporarily paused.";
    overlay.classList.remove("hidden");
  } else {
    overlay.classList.add("hidden");
  }

  const avatar = profile.photoUrl || DEFAULT_AVATAR;
  const tgLabel = profile.telegramId ? `${profile.telegramId}` : "Browser Demo";
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayEarned = wallet.lastEarnDate === todayStr ? Number(wallet.todayEarned || 0) : 0;

  // Home View
  document.getElementById("home-avatar").src = avatar;
  document.getElementById("home-username").textContent = profile.displayName || "Demo Explorer";
  document.getElementById("home-tg-id").textContent = tgLabel;
  animateCoinCounter(wallet.balance || 0);
  document.getElementById("home-bdt-approx").textContent = `৳${calculateDemoBdt(
    wallet.balance || 0,
    generalSettings?.conversionRateBdtPer1000 ?? 10
  )}`;
  document.getElementById("home-today-earnings").textContent = todayEarned.toLocaleString();
  document.getElementById("home-total-earnings").textContent = Number(wallet.totalEarned || 0).toLocaleString();
  document.getElementById("home-total-referrals").textContent = String(stats?.successfulReferrals || 0);

  // Profile View
  document.getElementById("profile-avatar").src = avatar;
  document.getElementById("profile-username").textContent = profile.displayName || "Demo Explorer";
  const statusBadge = document.getElementById("profile-status-badge");
  statusBadge.textContent = profile.status === "suspended" ? "Suspended" : "Active Demo Account";
  statusBadge.className = `status-pill ${profile.status === "suspended" ? "status-suspended" : "status-active"}`;

  document.getElementById("profile-uid").textContent = state.uid;
  document.getElementById("profile-tg-id").textContent = tgLabel;
  document.getElementById("profile-created-at").textContent = profile.createdAt
    ? new Date(profile.createdAt).toLocaleDateString()
    : "--";
  document.getElementById("profile-total-coins").textContent = Number(wallet.totalEarned || 0).toLocaleString();
  document.getElementById("profile-referral-count").textContent = String(stats?.successfulReferrals || 0);

  // Sub-modules
  updateAdUiState({ adsSettings, rewardsSettings, userStats: stats });
  updateDailyBonusUi();
  renderSpecialTasks();
  renderWalletSummary(wallet, generalSettings);
  renderReferralSummary(referral, stats, rewardsSettings);

  // Keep public leaderboard in sync
  syncUserLeaderboard(state.uid, profile, wallet, stats);
}

function bindStaticUiEvents() {
  // Bottom Nav
  document.querySelectorAll("#bottom-nav .nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      triggerHaptic("light");
      switchView(btn.dataset.view);
    });
  });

  // Home Shortcuts
  document.getElementById("btn-home-wallet").addEventListener("click", () => switchView("wallet"));
  document.getElementById("btn-home-view-leaderboard").addEventListener("click", () => switchView("leaderboard"));
  document.getElementById("btn-home-daily-claim").addEventListener("click", handleDailyBonusClaim);
  document.getElementById("btn-earn-daily-claim").addEventListener("click", handleDailyBonusClaim);
  document.getElementById("btn-daily-history").addEventListener("click", showDailyClaimHistory);

  // Watch Ad Buttons
  const triggerAd = () =>
    startDemoAdWatch({
      adsSettings: state.adsSettings,
      rewardsSettings: state.rewardsSettings,
      userStats: state.stats,
      showToast,
      onCompleteDemoAd: async (rewardCoins) => {
        await awardDemoCoins({
          amount: rewardCoins,
          txType: "ad_demo",
          description: "Watched Demo Ad (Monetag Demo)",
          statField: "adsWatched",
          extraStatUpdates: { lastAdAt: Date.now(), tasksCompleted: Number(state.stats?.tasksCompleted || 0) + 1 }
        });
      }
    });

  document.getElementById("btn-home-watch-ad").addEventListener("click", triggerAd);
  document.getElementById("btn-earn-watch-ad").addEventListener("click", triggerAd);

  // Referral Navigation
  document.getElementById("btn-open-referral-from-earn").addEventListener("click", () => switchView("referral"));
  document.getElementById("btn-open-referral-from-profile").addEventListener("click", () => switchView("referral"));
  document.getElementById("btn-referral-back").addEventListener("click", () => switchView(state.previousView || "profile"));

  // Modals
  document.getElementById("btn-open-notifications").addEventListener("click", () => openModal("modal-notifications"));
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.add("hidden");
    });
  });

  // Profile Actions
  document.getElementById("btn-copy-uid").addEventListener("click", () => copyText(state.uid, "Firebase UID copied!"));

  document.getElementById("btn-edit-display-name").addEventListener("click", () => {
    document.getElementById("input-new-display-name").value = state.profile?.displayName || "";
    openModal("modal-edit-name");
  });

  document.getElementById("form-edit-name").addEventListener("submit", async (e) => {
    e.preventDefault();
    const newName = document.getElementById("input-new-display-name").value.trim();
    if (newName.length < 2) {
      showToast("Name must be at least 2 characters.", "error");
      return;
    }
    try {
      await update(ref(db, `users/${state.uid}/profile`), { displayName: newName.slice(0, 28) });
      closeModal("modal-edit-name");
      showToast("Display name updated!", "success");
    } catch {
      showToast("Failed to update name.", "error");
    }
  });

  document.getElementById("btn-view-terms").addEventListener("click", () => {
    document.getElementById("modal-legal-title").textContent = "Terms of Demo Use";
    document.getElementById("modal-legal-body").innerHTML = `
      <p><strong>Zero-Cost Experimental Demo:</strong> CashOrbit is currently a demonstration platform.</p>
      <p><strong>No Real Money:</strong> All Demo Coins, illustrative ৳ values, and demo withdrawal requests are simulated for interface testing only. No real-money payouts occur.</p>
      <p><strong>Security Limitation:</strong> Because this demo runs without a backend server, client-side actions (Telegram display data, ad views, and timers) are not tamper-proof.</p>
    `;
    openModal("modal-legal");
  });

  document.getElementById("btn-view-privacy").addEventListener("click", () => {
    document.getElementById("modal-legal-title").textContent = "Privacy Policy (Demo)";
    document.getElementById("modal-legal-body").innerHTML = `
      <p><strong>Minimal Data:</strong> CashOrbit stores your Firebase Anonymous UID, chosen display name, optional unverified Telegram display details, and demo activity inside Firebase Realtime Database.</p>
      <p><strong>No Sensitive Financial Data:</strong> Do not submit real banking PINs, passwords, or sensitive identity documents in the demo withdrawal form.</p>
    `;
    openModal("modal-legal");
  });

  document.getElementById("btn-logout-demo").addEventListener("click", async () => {
    try {
      await signOut(auth);
      window.location.reload();
    } catch {
      showToast("Could not reset session.", "error");
    }
  });

  document.getElementById("btn-retry-status").addEventListener("click", () => window.location.reload());
}

async function bootstrap() {
  try {
    setLoadingProgress(20, "Checking Telegram WebApp SDK...");
    state.tgInfo = initTelegramApp();

    if (!isFirebaseConfigured()) {
      setLoadingProgress(100, "Configuration Required: Replace Firebase placeholders in firebase.js.");
      showToast("Replace Firebase config placeholders in firebase.js first.", "error");
      return;
    }

    setLoadingProgress(45, "Signing in anonymously...");
    const user = await ensureAnonymousAuth();
    state.uid = user.uid;

    setLoadingProgress(70, "Loading your demo profile...");
    await ensureUserInitialized(state.uid, state.tgInfo);

    // Subscribe to settings
    onValue(ref(db, "settings/general"), (snap) => {
      if (snap.exists()) state.generalSettings = { ...state.generalSettings, ...snap.val() };
      renderAllUserUi();
    });
    onValue(ref(db, "settings/rewards"), (snap) => {
      if (snap.exists()) state.rewardsSettings = { ...state.rewardsSettings, ...snap.val() };
      renderAllUserUi();
    });
    onValue(ref(db, "settings/ads"), (snap) => {
      if (snap.exists()) state.adsSettings = { ...state.adsSettings, ...snap.val() };
      renderAllUserUi();
    });
    onValue(ref(db, "settings/leaderboard"), (snap) => {
      if (snap.exists()) state.leaderboardSettings = { ...state.leaderboardSettings, ...snap.val() };
      if (leaderboardController) leaderboardController.refreshSettings();
    });

    // Subscribe to current user's node
    onValue(ref(db, `users/${state.uid}`), (snap) => {
      const val = snap.val();
      if (!val) return;
      state.profile = val.profile;
      state.wallet = val.demoWallet;
      state.stats = val.stats;
      state.referral = val.referral;
      renderAllUserUi();

      // Auto-apply ?ref= or Telegram start_param once on first load if not yet referred
      if (state.tgInfo?.startParam && !state.referral?.referredBy) {
        const param = state.tgInfo.startParam;
        state.tgInfo.startParam = null;
        applyReferralCode({
          uid: state.uid,
          displayName: state.profile?.displayName,
          userReferralData: state.referral,
          rawCode: param,
          rewardCoins: Number(state.rewardsSettings?.referralRewardCoins ?? 100),
          showToast
        });
      }
    });

    // Initialize Feature Modules
    bindStaticUiEvents();
    initNotificationsModule(state.uid, showToast);
    initWalletModule({
      uid: state.uid,
      getState: () => state,
      showToast,
      onHaptic: triggerHaptic
    });
    initReferralModule({
      uid: state.uid,
      getState: () => state,
      showToast,
      copyText
    });
    leaderboardController = initLeaderboardModule({
      uid: state.uid,
      getLeaderboardSettings: () => state.leaderboardSettings
    });

    setLoadingProgress(100, "Ready!");
    setTimeout(() => {
      document.getElementById("loading-screen").classList.add("fade-out");
      document.getElementById("app-shell").classList.remove("hidden");
    }, 350);
  } catch (err) {
    console.error("CashOrbit bootstrap error:", err);
    setLoadingProgress(100, "Connection failed. Check Firebase setup & rules.");
    showToast("Initialization failed. Check console & Firebase rules.", "error");
  }
}

bootstrap();
