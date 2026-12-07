// leaderboard.js — Demo Leaderboard (Daily, Weekly, Monthly, All Time)
import {
  db,
  ref,
  update,
  onValue,
  serverTimestamp
} from "./firebase.js";

const DEFAULT_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="40" fill="#102045"/><circle cx="40" cy="31" r="14" fill="#00e5ff" opacity="0.75"/><path d="M16 68c4-14 44-14 48 0" fill="#2979ff" opacity="0.8"/></svg>`
  );

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getMetricLabel(category, value) {
  const num = Number(value || 0).toLocaleString();
  if (category === "referralsCount") return `${num} Refs`;
  if (category === "tasksCompleted") return `${num} Tasks`;
  return `${num} Coins`;
}

/**
 * Updates the current user's public demo leaderboard entries.
 * Note: Only public display fields are written (no private account details).
 */
export async function syncUserLeaderboard(uid, profile, wallet, stats) {
  if (!uid || !profile) return;
  const payload = {
    uid,
    displayName: String(profile.displayName || "Demo Explorer").slice(0, 28),
    photoUrl: profile.photoUrl || "",
    coinsEarned: Number(wallet?.totalEarned || 0),
    referralsCount: Number(stats?.successfulReferrals || 0),
    tasksCompleted: Number(stats?.tasksCompleted || 0),
    updatedAt: serverTimestamp()
  };

  const dailyPayload = {
    ...payload,
    coinsEarned: Number(wallet?.todayEarned || 0)
  };

  try {
    await update(ref(db), {
      [`leaderboard/daily/${uid}`]: dailyPayload,
      [`leaderboard/weekly/${uid}`]: payload,
      [`leaderboard/monthly/${uid}`]: payload,
      [`leaderboard/allTime/${uid}`]: payload
    });
  } catch (err) {
    console.warn("Leaderboard sync skipped:", err);
  }
}

/**
 * Initializes Leaderboard tabs, category pills, and real-time listeners.
 */
export function initLeaderboardModule({ uid, getLeaderboardSettings }) {
  let activePeriod = "daily";
  let activeCategory = "coinsEarned";
  let periodUnsub = null;
  let cachedRows = [];

  const periodBtns = document.querySelectorAll("#view-leaderboard .seg-tab");
  const catBtns = document.querySelectorAll("#view-leaderboard .filter-pill");
  const disabledNotice = document.getElementById("leaderboard-disabled-notice");
  const contentWrap = document.getElementById("leaderboard-content");

  const subscribePeriod = (period) => {
    if (periodUnsub) periodUnsub();
    periodUnsub = onValue(ref(db, `leaderboard/${period}`), (snap) => {
      const raw = snap.val() || {};
      cachedRows = Object.values(raw);
      render();
    });
  };

  const render = () => {
    const settings = getLeaderboardSettings() || {};
    const enabled = settings.enabled !== false;
    const limit = Math.min(100, Math.max(3, Number(settings.displayLimit || 20)));

    if (!enabled) {
      disabledNotice.classList.remove("hidden");
      contentWrap.classList.add("hidden");
      document.getElementById("home-leaderboard-preview").innerHTML =
        `<p class="empty-hint">Leaderboard disabled by administrator.</p>`;
      return;
    }

    disabledNotice.classList.add("hidden");
    contentWrap.classList.remove("hidden");

    const sorted = [...cachedRows].sort(
      (a, b) => Number(b[activeCategory] || 0) - Number(a[activeCategory] || 0)
    );

    const limited = sorted.slice(0, limit);
    renderPodium(sorted.slice(0, 3), activeCategory);
    renderRankList(limited, activeCategory, uid);
    renderMyRank(sorted, activeCategory, uid);

    if (activePeriod === "daily" || activePeriod === "allTime") {
      renderHomePreview(sorted.slice(0, 3), activeCategory);
    }
  };

  periodBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      periodBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activePeriod = btn.dataset.period;
      subscribePeriod(activePeriod);
    });
  });

  catBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      catBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeCategory = btn.dataset.category;
      render();
    });
  });

  subscribePeriod(activePeriod);

  return {
    refreshSettings: render,
    destroy: () => {
      if (periodUnsub) periodUnsub();
    }
  };
}

function renderPodium(top3, category) {
  const podiumEl = document.getElementById("leaderboard-podium");
  if (!top3.length) {
    podiumEl.innerHTML = `<p class="empty-hint" style="grid-column:1/-1;">No demo rankings yet.</p>`;
    return;
  }

  // Visual podium order: 2nd (left), 1st (center), 3rd (right)
  const slots = [
    { item: top3[1] || null, rank: 2 },
    { item: top3[0] || null, rank: 1 },
    { item: top3[2] || null, rank: 3 }
  ];

  podiumEl.innerHTML = slots
    .map(({ item, rank }) => {
      if (!item) {
        return `<div class="podium-card rank-${rank}" style="opacity:0.4;"><span class="podium-rank-badge">#${rank}</span><span class="podium-name">Open</span></div>`;
      }
      const avatar = item.photoUrl || DEFAULT_AVATAR;
      return `
        <div class="podium-card rank-${rank}">
          <span class="podium-rank-badge">#${rank}</span>
          <img class="rank-avatar" src="${escapeHtml(avatar)}" alt="Avatar" />
          <div class="podium-name">${escapeHtml(item.displayName || "Explorer")}</div>
          <div class="podium-score">${escapeHtml(getMetricLabel(category, item[category]))}</div>
        </div>
      `;
    })
    .join("");
}

function renderMyRank(sorted, category, uid) {
  const rankEl = document.getElementById("my-rank-number");
  const metricEl = document.getElementById("my-rank-metric");
  const idx = sorted.findIndex((row) => row.uid === uid);

  if (idx === -1) {
    rankEl.textContent = "Unranked";
    metricEl.textContent = getMetricLabel(category, 0);
  } else {
    rankEl.textContent = `#${idx + 1}`;
    metricEl.textContent = getMetricLabel(category, sorted[idx][category]);
  }
}

function renderRankList(rows, category, uid) {
  const listEl = document.getElementById("leaderboard-list");
  if (!rows.length) {
    listEl.innerHTML = `<p class="empty-hint">Complete demo tasks to appear on the leaderboard.</p>`;
    return;
  }

  listEl.innerHTML = rows
    .map((row, idx) => {
      const isMe = row.uid === uid;
      const avatar = row.photoUrl || DEFAULT_AVATAR;
      return `
        <div class="rank-row ${isMe ? "is-me" : ""}">
          <span class="rank-num">#${idx + 1}</span>
          <img class="rank-avatar" src="${escapeHtml(avatar)}" alt="Avatar" />
          <div class="rank-info">
            <strong>${escapeHtml(row.displayName || "Demo Explorer")}${isMe ? " (You)" : ""}</strong>
          </div>
          <span class="rank-score">${escapeHtml(getMetricLabel(category, row[category]))}</span>
        </div>
      `;
    })
    .join("");
}

function renderHomePreview(top3, category) {
  const previewEl = document.getElementById("home-leaderboard-preview");
  if (!top3.length) {
    previewEl.innerHTML = `<p class="empty-hint">No demo rankings yet.</p>`;
    return;
  }

  previewEl.innerHTML = top3
    .map((row, idx) => `
      <div class="rank-row">
        <span class="rank-num">#${idx + 1}</span>
        <img class="rank-avatar" src="${escapeHtml(row.photoUrl || DEFAULT_AVATAR)}" alt="Avatar" />
        <div class="rank-info"><strong>${escapeHtml(row.displayName || "Explorer")}</strong></div>
        <span class="rank-score">${escapeHtml(getMetricLabel(category, row[category]))}</span>
      </div>
    `)
    .join("");
}
