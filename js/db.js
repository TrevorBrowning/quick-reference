import { FIREBASE } from "./config.js";

const fb = window.firebase;
export const ready = !!fb;

let instance = null;
if (fb) {
  if (!fb.apps.length) fb.initializeApp(FIREBASE);
  instance = fb.firestore();
  instance.enablePersistence({ synchronizeTabs: true }).catch(() => {});
}

export const db = instance;
export const pogCol = () => db.collection("stores").doc("shared").collection("planograms");
export const mapCol = () => db.collection("stores").doc("shared").collection("map");
