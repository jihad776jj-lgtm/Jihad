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
  apiKey: "AIzaSyAVmzQPnkSKZxy2t2PoUNPN4FWt4CQR-nY",
  authDomain: "earnings-942d9.firebaseapp.com",
  databaseURL: "https://earnings-942d9-default-rtdb.firebaseio.com",
  projectId: "earnings-942d9",
  storageBucket: "earnings-942d9.firebasestorage.app",
  messagingSenderId: "244064322421",
  appId: "1:244064322421:web:44cdbfd9dd693ab9db093c",
  measurementId: "G-0Z44LET7B7"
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
