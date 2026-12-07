// referral.js — Demo Referral System
// SECURITY NOTE: Without a trusted backend, referral identities cannot be
// cryptographically verified. Duplicate/self-referral checks are demo UI safeguards.
import {
  db,
  ref,
  get,
  set,
  update,
  push,
  onValue,
  runTransaction,
  serverTimestamp
} from "./firebase.js";
import { createUserNotification } from "./notifications.js";

/**
 * Optional: Replace with your Telegram Bot username (without @) to generate t.me links.
 * Leave as placeholder to fall back to the web URL with ?ref=CODE.
 */
const TELEGRAM_BOT_USERNAME = "YOUR_TELEGRAM_BOT_USERNAME";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function generateDemoReferralCode(uid) {
  return `CO-${String(uid).replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase()}`;
}

export function buildReferralLink(code) {
  if (TELEGRAM_BOT_USERNAME && TELEGRAM_BOT_USERNAME !== "YOUR_TELEGRAM_BOT_USERNAME") {
    return `https://t.me/${TELEGRAM_BOT_USERNAME}?startapp=${encodeURIComponent(code)}`;
  }
  const baseUrl = `${window.location.origin}${window.location.pathname}`;
  return `${baseUrl}?ref=${encodeURIComponent(code)}`;
}

/**
 * Ensures the user's code exists in /referralCodes/{code} so friends can look up
 * the referrer UID without needing read access to /users.
 */
export async function ensureReferralCodeRegistered(uid, code) {
  const mapRef = ref(db, `referralCodes/${code}`);
  const snap = await get(mapRef);
  if (!snap.exists()) {
    await set(mapRef, {
      uid,
      createdAt: serverTimestamp()
    });
  }
}

/**
 * Collects any pending demo referral credits logged under /referrals/{uid}
 * and credits the user's own demoWallet safely.
 */
async function collectPendingReferrals(uid, items, showToast) {
  const pending = items.filter((item) => item && item.status === "pending_demo_claim" && item.referredUid);
  if (!pending.length) return;

  for (const item of pending) {
    const reward = Math.max(0, Number(item.rewardCoins || 0));
    const entryRef = ref(db, `referrals/${uid}/${item.referredUid}`);

    try {
      // Atomically flip status so it isn't credited twice
      const statusTx = await runTransaction(entryRef, (cur) => {
        if (!cur || cur.status !== "pending_demo_claim") return;
        cur.status = "demo_credited";
        return cur;
      });

      if (!statusTx.committed) continue;

      if (reward > 0) {
        const todayStr = new Date().toISOString().slice(0, 10);
        await runTransaction(ref(db, `users/${uid}/demoWallet`), (w) => {
          if (!w) return w;
          const prevToday = w.lastEarnDate === todayStr ? Number(w.todayEarned || 0) : 0;
          w.balance = Number(w.balance || 0) + reward;
          w.totalEarned = Number(w.totalEarned || 0) + reward;
          w.todayEarned = prevToday + reward;
          w.lastEarnDate = todayStr;
          return w;
        });

        await runTransaction(ref(db, `users/${uid}/stats`), (s) => {
          if (!s) return s;
          s.referralCount = Number(s.referralCount || 0) + 1;
          s.successfulReferrals = Number(s.successfulReferrals || 0) + 1;
          return s;
        });

        const txLogRef = push(ref(db, `transactions/${uid}`));
        await set(txLogRef, {
          id: txLogRef.key,
          type: "referral_demo",
          amount: reward,
          description: `Demo Referral Bonus (${item.referredName || "Friend"})`,
          note: "DEMO COINS ONLY",
          status: "demo_completed",
          createdAt: serverTimestamp()
        });

        await createUserNotification(uid, {
          type: "referral",
          title: "New Demo Referral!",
          message: `${item.referredName || "A friend"} joined using your code (+${reward} Demo Coins).`
        });

        showToast(`+${reward} Demo Coins from referral!`, "success");
      }
    } catch (err) {
      console.warn("Pending referral collection warning:", err);
    }
  }
}

/**
 * Applies a friend's referral code for the current demo user.
 */
export async function applyReferralCode({ uid, displayName, userReferralData, rawCode, rewardCoins, showToast }) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) {
    showToast("Enter a referral code.", "error");
    return false;
  }

  if (userReferralData && userReferralData.referredBy) {
    showToast("You have already applied a demo referral code.", "error");
    return false;
  }

  if (userReferralData && userReferralData.code === code) {
    showToast("Self-referrals are not allowed.", "error");
    return false;
  }

  const lookupSnap = await get(ref(db, `referralCodes/${code}`));
  if (!lookupSnap.exists()) {
    showToast("Referral code not found.", "error");
    return false;
  }

  const referrerUid = lookupSnap.val().uid;
  if (!referrerUid || referrerUid === uid) {
    showToast("Self-referrals are not allowed.", "error");
    return false;
  }

  // Record referral claim under /referrals/{referrerUid}/{uid} (one-time per UID per rules)
  const claimRef = ref(db, `referrals/${referrerUid}/${uid}`);
  const existingClaim = await get(claimRef);
  if (existingClaim.exists()) {
    showToast("Duplicate referral event blocked.", "error");
    return false;
  }

  await set(claimRef, {
    referredUid: uid,
    referredName: String(displayName || "Demo Explorer").slice(0, 28),
    rewardCoins: Number(rewardCoins || 100),
    status: "pending_demo_claim",
    createdAt: serverTimestamp()
  });

  await update(ref(db, `users/${uid}/referral`), {
    referredBy: referrerUid,
    referredAt: serverTimestamp()
  });

  showToast("Demo referral code applied!", "success");
  return true;
}

/**
 * Initializes referral UI bindings and history listener.
 */
export function initReferralModule({ uid, getState, showToast, copyText }) {
  const codeEl = document.getElementById("ref-my-code");
  const linkEl = document.getElementById("ref-my-link");
  const copyCodeBtn = document.getElementById("btn-copy-ref-code");
  const copyLinkBtn = document.getElementById("btn-copy-ref-link");
  const applyForm = document.getElementById("apply-referral-form");
  const applyInput = document.getElementById("input-apply-ref-code");
  const historyList = document.getElementById("referral-history-list");

  copyCodeBtn.addEventListener("click", () => copyText(codeEl.textContent, "Referral code copied!"));
  copyLinkBtn.addEventListener("click", () => copyText(linkEl.value, "Referral link copied!"));

  applyForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const { profile, referral, rewardsSettings } = getState();
    const ok = await applyReferralCode({
      uid,
      displayName: profile?.displayName,
      userReferralData: referral,
      rawCode: applyInput.value,
      rewardCoins: Number(rewardsSettings?.referralRewardCoins ?? 100),
      showToast
    });
    if (ok) {
      applyInput.value = "";
      applyForm.classList.add("hidden");
    }
  });

  const unsub = onValue(ref(db, `referrals/${uid}`), (snap) => {
    const raw = snap.val() || {};
    const items = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    collectPendingReferrals(uid, items, showToast);
    renderReferralHistory(historyList, items);
  });

  return unsub;
}

export function renderReferralSummary(referral, stats, rewardsSettings) {
  const code = referral?.code || "------";
  const reward = Number(rewardsSettings?.referralRewardCoins ?? 100);

  document.getElementById("ref-my-code").textContent = code;
  document.getElementById("ref-my-link").value = buildReferralLink(code);
  document.getElementById("ref-stat-total").textContent = String(stats?.referralCount || 0);
  document.getElementById("ref-stat-success").textContent = String(stats?.successfulReferrals || 0);
  document.getElementById("ref-stat-reward").textContent = String(reward);
  document.getElementById("earn-ref-reward-badge").textContent = `+${reward} Coins`;
  document.getElementById("earn-ref-count-text").textContent = `${Number(stats?.successfulReferrals || 0)} Referrals`;

  const applyForm = document.getElementById("apply-referral-form");
  if (referral?.referredBy) {
    applyForm.classList.add("hidden");
  } else {
    applyForm.classList.remove("hidden");
  }
}

function renderReferralHistory(container, items) {
  if (!items.length) {
    container.innerHTML = `<p class="empty-hint">No demo referrals yet.</p>`;
    return;
  }

  container.innerHTML = items
    .map((item) => `
      <div class="history-item">
        <div>
          <div class="history-title">${escapeHtml(item.referredName || "Demo User")}</div>
          <div class="history-sub">Status: ${escapeHtml(item.status === "demo_credited" ? "Credited (Demo)" : "Pending Collection")}</div>
        </div>
        <div class="history-amount amount-pos">+${Number(item.rewardCoins || 0)}</div>
      </div>
    `)
    .join("");
}
