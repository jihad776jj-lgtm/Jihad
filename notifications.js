// notifications.js — In-App Notifications & Admin Announcements
import {
  db,
  ref,
  push,
  set,
  update,
  onValue,
  query,
  limitToLast,
  serverTimestamp
} from "./firebase.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTime(ts) {
  if (!ts) return "Just now";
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

/**
 * Creates a notification under /users/{uid}/notifications.
 */
export async function createUserNotification(uid, { type = "task", title, message }) {
  if (!uid) return;
  const listRef = ref(db, `users/${uid}/notifications`);
  const newRef = push(listRef);
  await set(newRef, {
    id: newRef.key,
    type,
    title: String(title || "Notice").slice(0, 80),
    message: String(message || "").slice(0, 240),
    read: false,
    createdAt: serverTimestamp()
  });
}

/**
 * Subscribes to user notifications and global announcements.
 */
export function initNotificationsModule(uid, showToast) {
  const badgeEl = document.getElementById("notif-badge");
  const listEl = document.getElementById("notifications-list");
  const markAllBtn = document.getElementById("btn-mark-all-read");

  const annBanner = document.getElementById("home-announcement");
  const annTitle = document.getElementById("announcement-title");
  const annBody = document.getElementById("announcement-body");

  let currentNotifs = [];

  // Listen to user's personal notifications
  const notifQuery = query(ref(db, `users/${uid}/notifications`), limitToLast(30));
  const unsubNotifs = onValue(notifQuery, (snap) => {
    const raw = snap.val() || {};
    currentNotifs = Object.values(raw).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    const unreadCount = currentNotifs.filter((n) => !n.read).length;
    if (unreadCount > 0) {
      badgeEl.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
      badgeEl.classList.remove("hidden");
    } else {
      badgeEl.classList.add("hidden");
    }

    renderNotificationsList(listEl, currentNotifs);
  });

  // Listen to admin-created announcements
  const annQuery = query(ref(db, "announcements"), limitToLast(10));
  const unsubAnns = onValue(annQuery, (snap) => {
    const raw = snap.val() || {};
    const activeAnns = Object.values(raw)
      .filter((a) => a && a.active)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

    if (activeAnns.length > 0) {
      const latest = activeAnns[0];
      annTitle.textContent = latest.title || "Announcement";
      annBody.textContent = latest.message || "";
      annBanner.classList.remove("hidden");
    } else {
      annBanner.classList.add("hidden");
    }
  });

  // Mark all as read
  markAllBtn.addEventListener("click", async () => {
    const unread = currentNotifs.filter((n) => !n.read && n.id);
    if (!unread.length) return;

    const updates = {};
    unread.forEach((n) => {
      updates[`users/${uid}/notifications/${n.id}/read`] = true;
    });

    try {
      await update(ref(db), updates);
      showToast("All notifications marked as read.", "success");
    } catch (err) {
      console.error("Failed to mark notifications read:", err);
      showToast("Could not update notifications.", "error");
    }
  });

  return () => {
    unsubNotifs();
    unsubAnns();
  };
}

function renderNotificationsList(container, items) {
  if (!items.length) {
    container.innerHTML = `<p class="empty-hint">No notifications yet.</p>`;
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const cls = item.read ? "history-item notif-item" : "history-item notif-item unread";
      return `
        <div class="${cls}">
          <div>
            <div class="history-title">${escapeHtml(item.title)}</div>
            <div class="history-sub">${escapeHtml(item.message)}</div>
            <div class="history-sub">${escapeHtml(formatTime(item.createdAt))} &bull; ${escapeHtml(item.type || "info")}</div>
          </div>
        </div>
      `;
    })
    .join("");
}
