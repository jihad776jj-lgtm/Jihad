// telegram.js — Official Telegram Web Apps SDK Integration (Demo Display Only)

const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;

let activeBackHandler = null;

/**
 * Initializes Telegram Mini App UI integration.
 * NOTE: Client-side initDataUnsafe is NEVER a verified identity.
 * Secure verification requires a trusted backend verifying Telegram's HMAC signature.
 */
export function initTelegramApp() {
  if (!tg) {
    return {
      isTelegramEnvironment: false,
      isVerifiedIdentity: false,
      displayUser: {
        telegramId: null,
        username: null,
        displayName: "Demo Explorer",
        photoUrl: null
      },
      startParam: new URLSearchParams(window.location.search).get("ref") || null
    };
  }

  try {
    tg.ready();
    tg.expand();

    // Enforce CashOrbit dark navy header/background for visual harmony
    if (typeof tg.setHeaderColor === "function") {
      tg.setHeaderColor("#050a18");
    }
    if (typeof tg.setBackgroundColor === "function") {
      tg.setBackgroundColor("#050a18");
    }
  } catch (err) {
    console.warn("Telegram WebApp initialization warning:", err);
  }

  const rawUser = tg.initDataUnsafe && tg.initDataUnsafe.user ? tg.initDataUnsafe.user : null;
  const fullName = rawUser
    ? [rawUser.first_name, rawUser.last_name].filter(Boolean).join(" ").trim()
    : "";

  const startParam =
    (tg.initDataUnsafe && tg.initDataUnsafe.start_param) ||
    new URLSearchParams(window.location.search).get("ref") ||
    null;

  return {
    isTelegramEnvironment: true,
    isVerifiedIdentity: false, // Explicitly unverified without backend HMAC check
    displayUser: {
      telegramId: rawUser && rawUser.id ? String(rawUser.id) : null,
      username: rawUser && rawUser.username ? rawUser.username : null,
      displayName: fullName || (rawUser && rawUser.username) || "Telegram Explorer",
      photoUrl: rawUser && rawUser.photo_url ? rawUser.photo_url : null
    },
    startParam
  };
}

/**
 * Controls Telegram's native BackButton for sub-views or modals.
 * @param {boolean} visible
 * @param {Function|null} onBackCallback
 */
export function setTelegramBackButton(visible, onBackCallback = null) {
  if (!tg || !tg.BackButton) return;

  if (activeBackHandler) {
    tg.BackButton.offClick(activeBackHandler);
    activeBackHandler = null;
  }

  if (visible && typeof onBackCallback === "function") {
    activeBackHandler = onBackCallback;
    tg.BackButton.onClick(activeBackHandler);
    tg.BackButton.show();
  } else {
    tg.BackButton.hide();
  }
}

/**
 * Triggers subtle Telegram haptic feedback when available.
 * @param {"light"|"medium"|"success"|"error"} type
 */
export function triggerHaptic(type = "light") {
  if (!tg || !tg.HapticFeedback) return;
  try {
    if (type === "success" || type === "error") {
      tg.HapticFeedback.notificationOccurred(type);
    } else {
      tg.HapticFeedback.impactOccurred(type);
    }
  } catch (_) {
    // Ignore unsupported haptic calls on desktop clients
  }
}
