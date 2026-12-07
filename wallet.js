// wallet.js — Demo Wallet, Conversion Preview & Demo Withdrawal Requests
import {
  db,
  ref,
  push,
  set,
  onValue,
  query,
  limitToLast,
  runTransaction,
  serverTimestamp
} from "./firebase.js";
import { createUserNotification } from "./notifications.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatDate(ts) {
  if (!ts) return "Pending timestamp";
  try {
    return new Date(ts).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return "";
  }
}

export function calculateDemoBdt(coins, ratePerThousand = 10) {
  const safeCoins = Math.max(0, Number(coins) || 0);
  const safeRate = Math.max(0, Number(ratePerThousand) || 0);
  return ((safeCoins / 1000) * safeRate).toFixed(2);
}

/**
 * Initializes wallet listeners and withdrawal form handlers.
 */
export function initWalletModule({ uid, getState, showToast, onHaptic }) {
  const form = document.getElementById("withdrawal-form");
  const methodEl = document.getElementById("withdraw-method");
  const accountEl = document.getElementById("withdraw-account");
  const amountEl = document.getElementById("withdraw-amount");
  const calcPreviewEl = document.getElementById("withdraw-calc-preview");
  const submitBtn = document.getElementById("btn-submit-withdrawal");

  const tabWithdrawals = document.getElementById("tab-wallet-withdrawals");
  const tabTransactions = document.getElementById("tab-wallet-transactions");
  const withdrawalsListEl = document.getElementById("wallet-withdrawals-list");
  const transactionsListEl = document.getElementById("wallet-transactions-list");

  let isSubmitting = false;

  // Live BDT conversion preview
  const updatePreview = () => {
    const { generalSettings } = getState();
    const rate = Number(generalSettings?.conversionRateBdtPer1000 ?? 10);
    const val = Number(amountEl.value || 0);
    calcPreviewEl.textContent = `Estimated Illustrative Value: ৳${calculateDemoBdt(val, rate)} (DEMO / NOT REAL MONEY)`;
  };
  amountEl.addEventListener("input", updatePreview);

  // Switch between Demo Withdrawals & Transactions lists
  tabWithdrawals.addEventListener("click", () => {
    tabWithdrawals.classList.add("active");
    tabTransactions.classList.remove("active");
    withdrawalsListEl.classList.remove("hidden");
    transactionsListEl.classList.add("hidden");
  });

  tabTransactions.addEventListener("click", () => {
    tabTransactions.classList.add("active");
    tabWithdrawals.classList.remove("active");
    transactionsListEl.classList.remove("hidden");
    withdrawalsListEl.classList.add("hidden");
  });

  // Listen to user's demo withdrawals
  const wQuery = query(ref(db, `withdrawals/${uid}`), limitToLast(25));
  const unsubWithdrawals = onValue(wQuery, (snap) => {
    const raw = snap.val() || {};
    const items = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    renderWithdrawals(withdrawalsListEl, items);
  });

  // Listen to user's transactions
  const tQuery = query(ref(db, `transactions/${uid}`), limitToLast(30));
  const unsubTransactions = onValue(tQuery, (snap) => {
    const raw = snap.val() || {};
    const items = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    renderTransactions(transactionsListEl, items);
  });

  // Submit demo withdrawal request
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const { profile, wallet, generalSettings } = getState();
    const rate = Number(generalSettings?.conversionRateBdtPer1000 ?? 10);
    const minCoins = Number(generalSettings?.minWithdrawalCoins ?? 1000);

    const method = methodEl.value;
    const accountNumber = accountEl.value.trim();
    const coinsAmount = Math.floor(Number(amountEl.value));

    if (!["bKash", "Nagad", "Rocket"].includes(method)) {
      showToast("Please select a valid demo method.", "error");
      return;
    }
    if (!/^[0-9+\-\s]{6,20}$/.test(accountNumber)) {
      showToast("Enter a valid demo test number (6–20 digits).", "error");
      return;
    }
    if (!Number.isFinite(coinsAmount) || coinsAmount < minCoins) {
      showToast(`Minimum demo withdrawal is ${minCoins.toLocaleString()} Demo Coins.`, "error");
      return;
    }
    if (coinsAmount > Number(wallet?.balance || 0)) {
      showToast("Insufficient Demo Coin balance.", "error");
      return;
    }

    isSubmitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "Submitting Demo Request...";

    try {
      // Atomic balance deduction in demoWallet
      const walletRef = ref(db, `users/${uid}/demoWallet`);
      const txResult = await runTransaction(walletRef, (current) => {
        if (!current) return current;
        if (Number(current.balance || 0) < coinsAmount) {
          return; // Abort transaction
        }
        current.balance = Number(current.balance) - coinsAmount;
        current.totalWithdrawn = Number(current.totalWithdrawn || 0) + coinsAmount;
        return current;
      });

      if (!txResult.committed) {
        showToast("Insufficient Demo Coin balance.", "error");
        return;
      }

      const estimatedBdt = Number(calculateDemoBdt(coinsAmount, rate));
      const wRef = push(ref(db, `withdrawals/${uid}`));
      await set(wRef, {
        id: wRef.key,
        uid,
        displayName: profile?.displayName || "Demo Explorer",
        method,
        accountNumber,
        coinsAmount,
        ratePerThousand: rate,
        estimatedBdt,
        status: "Pending",
        adminNote: "",
        isDemo: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      const logRef = push(ref(db, `transactions/${uid}`));
      await set(logRef, {
        id: logRef.key,
        type: "withdrawal_demo",
        amount: -coinsAmount,
        description: `Demo Withdrawal Request (${method})`,
        note: "DEMO / NOT REAL MONEY",
        status: "Pending",
        createdAt: serverTimestamp()
      });

      await createUserNotification(uid, {
        type: "withdrawal",
        title: "Demo Withdrawal Submitted",
        message: `Your demo request for ${coinsAmount.toLocaleString()} coins (${method}) is Pending.`
      });

      form.reset();
      updatePreview();
      onHaptic("success");
      showToast("Demo withdrawal request submitted (Not real money).", "success");
    } catch (err) {
      console.error("Withdrawal error:", err);
      onHaptic("error");
      showToast("Could not submit demo withdrawal.", "error");
    } finally {
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = "Submit Demo Withdrawal Request";
    }
  });

  return () => {
    unsubWithdrawals();
    unsubTransactions();
  };
}

export function renderWalletSummary(wallet, generalSettings) {
  const rate = Number(generalSettings?.conversionRateBdtPer1000 ?? 10);
  const minCoins = Number(generalSettings?.minWithdrawalCoins ?? 1000);

  document.getElementById("wallet-balance").textContent = Number(wallet?.balance || 0).toLocaleString();
  document.getElementById("wallet-total-earned").textContent = Number(wallet?.totalEarned || 0).toLocaleString();
  document.getElementById("wallet-rate-label").textContent = `1,000 Demo Coins = ৳${rate}`;
  document.getElementById("wallet-min-label").textContent = `${minCoins.toLocaleString()} Coins`;
}

function getStatusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("approved")) return "status-pill status-approved";
  if (s.includes("rejected") || s.includes("cancelled")) return "status-pill status-rejected";
  return "status-pill status-pending";
}

function renderWithdrawals(container, items) {
  if (!items.length) {
    container.innerHTML = `<p class="empty-hint">No demo withdrawal requests yet.</p>`;
    return;
  }

  container.innerHTML = items
    .map((w) => `
      <div class="history-item">
        <div>
          <div class="history-title">${escapeHtml(w.method)} &bull; ${escapeHtml(w.accountNumber)} <span class="badge-demo">DEMO</span></div>
          <div class="history-sub">${escapeHtml(formatDate(w.createdAt))} &bull; Illustrative: ৳${Number(w.estimatedBdt || 0).toFixed(2)}</div>
          ${w.adminNote ? `<div class="history-sub">Note: ${escapeHtml(w.adminNote)}</div>` : ""}
        </div>
        <div class="text-right">
          <div class="history-amount amount-neg">-${Number(w.coinsAmount || 0).toLocaleString()}</div>
          <span class="${getStatusClass(w.status)}">${escapeHtml(w.status)}</span>
        </div>
      </div>
    `)
    .join("");
}

function renderTransactions(container, items) {
  if (!items.length) {
    container.innerHTML = `<p class="empty-hint">No demo transactions recorded yet.</p>`;
    return;
  }

  container.innerHTML = items
    .map((t) => {
      const amt = Number(t.amount || 0);
      const sign = amt >= 0 ? "+" : "";
      const amtCls = amt >= 0 ? "amount-pos" : "amount-neg";
      return `
        <div class="history-item">
          <div>
            <div class="history-title">${escapeHtml(t.description || t.type)}</div>
            <div class="history-sub">${escapeHtml(formatDate(t.createdAt))}${t.note ? ` &bull; ${escapeHtml(t.note)}` : ""}</div>
          </div>
          <div class="history-amount ${amtCls}">${sign}${amt.toLocaleString()}</div>
        </div>
      `;
    })
    .join("");
}
