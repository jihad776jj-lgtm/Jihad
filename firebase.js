// firebase.js — CashOrbit User Mini App Firebase Modular SDK (v10)
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  push,
  onValue,
  query,
  orderByChild,
  limitToLast,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

/**
 * Replace all placeholders with your actual Firebase Project Web Config.
 * Obtain these values from: Firebase Console -> Project Settings -> General -> Your Apps (Web).
 */
export const firebaseConfig = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_FIREBASE_PROJECT_ID.firebaseapp.com",
  databaseURL: "https://YOUR_FIREBASE_PROJECT_ID-default-rtdb.firebaseio.com",
  projectId: "YOUR_FIREBASE_PROJECT_ID",
  storageBucket: "YOUR_FIREBASE_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_FIREBASE_APP_ID"
};

export function isFirebaseConfigured() {
  return (
    firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY" &&
    !firebaseConfig.databaseURL.includes("YOUR_FIREBASE_PROJECT_ID")
  );
}

// Prevent duplicate Firebase initialization
const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

/**
 * Ensures an active Firebase Anonymous session for the demo user.
 * @returns {Promise<import("firebase/auth").User>}
 */
export function ensureAnonymousAuth() {
  return new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        unsubscribe();
        if (user) {
          resolve(user);
          return;
        }
        try {
          const cred = await signInAnonymously(auth);
          resolve(cred.user);
        } catch (err) {
          reject(err);
        }
      },
      (err) => {
        unsubscribe();
        reject(err);
      }
    );
  });
}

export {
  app,
  auth,
  db,
  ref,
  get,
  set,
  update,
  push,
  onValue,
  query,
  orderByChild,
  limitToLast,
  runTransaction,
  serverTimestamp,
  signOut
};
