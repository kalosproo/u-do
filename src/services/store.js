// Stands in for "firebase/firestore" in builds made with VITE_DATABASE=auto (see vite.config.js). The server
// says which database is live, so the website, the admin and phones all change over by themselves on the day.
import { lookForSwitch, onCloudflare } from "./databaseSwitch.js";

if (!onCloudflare) {
  lookForSwitch();
  document.addEventListener("visibilitychange", lookForSwitch);
}

// "@firebase/firestore" is the library behind "firebase/firestore", which would lead back here.
export const {
  addDoc, collection, connectFirestoreEmulator, deleteDoc, deleteField, doc, getCountFromServer, getDoc, getDocs,
  getDocsFromServer, getFirestore, increment, initializeFirestore, limit, onSnapshot, orderBy, persistentLocalCache,
  query, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
} = await (onCloudflare ? import("./cloudStore.js") : import("@firebase/firestore"));
