import { getFirestore, initializeFirestore, persistentLocalCache } from "firebase/firestore";
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFunctions } from "firebase/functions";

import { IN_APP } from "../app/inApp";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: "u-do-0.firebaseapp.com",
  projectId: "u-do-0",
  storageBucket: "u-do-0.firebasestorage.app",
  messagingSenderId: "368334460810",
  appId: "1:368334460810:web:7e7f32bb47c1f6a2d81a73",
};

// Exported so services/push.js can hand it to getMessaging without
// initialising a second app.
export const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
// The app opens with no internet too, so there it keeps a copy of the account's data on the phone.
export const db = IN_APP ? initializeFirestore(app, { localCache: persistentLocalCache() }) : getFirestore(app);
export const functions = getFunctions(app);
