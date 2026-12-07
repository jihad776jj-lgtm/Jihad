// ads.js — Monetag Integration & Demo Ad Reward Module
// IMPORTANT SECURITY NOTICE:
// Without a trusted server-side Monetag S2S postback, a client-only app CANNOT
// verify that an advertisement was genuinely viewed or completed.
// This module runs in DEMO MODE only and never simulates verified payouts.

let adInProgress = false;
let cooldownIntervalId = null;

/**
 * Official Monetag Script Loader (Display / Tag Integration).
 * Paste or load ONLY your official Monetag script snippet/zone tag obtained
 * from your Monetag Publisher Dashboard (see Stage 7 guide).
 * Do not invent undocumented SDK methods or force users to click ads.
 */
export function loadMonetagZoneScript(zoneId) {
  const cleanZone = String(zoneId || "").trim();
  if (!cleanZone) return;

  // Prevent injecting duplicate zone tags
  if (document.getElementById(`monetag-zone-${cleanZone}`)) return;

  // NOTE: Different Monetag ad formats (In-Page Push, Vignette, Direct Link, etc.)
  // provide specific official snippet code inside your Monetag dashboard.
  // Keep zone metadata recorded here for reference; insert official snippet in Stage 7.
  const marker = document.createElement("meta");
  marker.id = `monetag-zone-${cleanZone}`;
  marker.name = "monetag-configured-zone";
  marker.content = cleanZone;
  document.head.appendChild(marker);
}

/**
 * Updates Earn & Home ad UI state and cooldown display.
 */
export function updateAdUiState({ adsSettings, rewardsSettings, userStats }) {
  const rewardBadge = document.getElementById("earn-ad-reward-badge");
  const statusEl = document.getElementById("earn-ad-status");
  const earnBtn = document.getElementById("btn-earn-watch-ad");
  const homeBtn = document.getElementById("btn-home-watch-ad");

  const rewardCoins = Number(rewardsSettings?.adWatchDemoCoins ?? 20);
  const cooldownSec = Number(rewardsSettings?.adCooldownSeconds ?? 30);
  const adsEnabled = adsSettings?.adsEnabled !== false;

  rewardBadge.textContent = `+${rewardCoins} Demo Coins`;

  if (adsSettings?.monetagZoneId) {
    loadMonetagZoneScript(adsSettings.monetagZoneId);
  }

  if (cooldownIntervalId) {
    clearInterval(cooldownIntervalId);
    cooldownIntervalId = null;
  }

  if (!adsEnabled) {
    statusEl.textContent = "Disabled by administrator";
    earnBtn.disabled = true;
    homeBtn.disabled = true;
    return;
  }

  const refreshCountdown = () => {
    if (adInProgress) return;
    const lastAdAt = Number(userStats?.lastAdAt || 0);
    const elapsedSec = Math.floor((Date.now() - lastAdAt) / 1000);
    const remaining = Math.max(0, cooldownSec - elapsedSec);

    if (remaining > 0) {
      statusEl.textContent = `Demo cooldown: ${remaining}s remaining`;
      earnBtn.disabled = true;
      homeBtn.disabled = true;
    } else {
      statusEl.textContent = adsSettings?.monetagZoneId
        ? `Ready (Zone: ${adsSettings.monetagZoneId} • Demo Mode)`
        : "Ready (Demo Simulation Mode)";
      earnBtn.disabled = false;
      homeBtn.disabled = false;
    }
  };

  refreshCountdown();
  cooldownIntervalId = setInterval(refreshCountdown, 1000);
}

/**
 * Executes a clearly-labelled DEMO ad viewing timer and awards demo coins.
 * @param {Object} params
 * @param {Function} params.onCompleteDemoAd Callback receiving rewardCoins
 * @param {Function} params.showToast Toast helper
 */
export async function startDemoAdWatch({
  adsSettings,
  rewardsSettings,
  userStats,
  onCompleteDemoAd,
  showToast
}) {
  if (adInProgress) return;

  const adsEnabled = adsSettings?.adsEnabled !== false;
  if (!adsEnabled) {
    showToast("Ads are currently disabled by the admin.", "error");
    return;
  }

  const cooldownSec = Number(rewardsSettings?.adCooldownSeconds ?? 30);
  const lastAdAt = Number(userStats?.lastAdAt || 0);
  const remaining = Math.max(0, cooldownSec - Math.floor((Date.now() - lastAdAt) / 1000));
  if (remaining > 0) {
    showToast(`Please wait ${remaining}s before the next demo ad.`, "error");
    return;
  }

  if (adsSettings?.demoSimulationEnabled === false) {
    showToast("Demo ad reward simulation is disabled in settings.", "error");
    return;
  }

  adInProgress = true;
  const earnBtn = document.getElementById("btn-earn-watch-ad");
  const homeBtn = document.getElementById("btn-home-watch-ad");
  const statusEl = document.getElementById("earn-ad-status");

  earnBtn.disabled = true;
  homeBtn.disabled = true;

  // Simulated 5-second demo countdown (not a verified Monetag S2S completion)
  let secondsLeft = 5;
  statusEl.textContent = `Showing Demo Ad... (${secondsLeft}s)`;
  showToast("Demo Ad started (simulated view — not verified).", "info");

  const timer = setInterval(async () => {
    secondsLeft -= 1;
    if (secondsLeft > 0) {
      statusEl.textContent = `Showing Demo Ad... (${secondsLeft}s)`;
      return;
    }

    clearInterval(timer);
    try {
      const rewardCoins = Number(rewardsSettings?.adWatchDemoCoins ?? 20);
      await onCompleteDemoAd(rewardCoins);
      showToast(`+${rewardCoins} Demo Coins added (Demo Ad simulation)!`, "success");
    } catch (err) {
      console.error("Demo ad reward error:", err);
      showToast("Failed to credit demo ad coins.", "error");
    } finally {
      adInProgress = false;
      updateAdUiState({ adsSettings, rewardsSettings, userStats });
    }
  }, 1000);
}
