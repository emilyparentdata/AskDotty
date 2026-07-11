// Dotty auth & session logic.
// Identity = a random participant ID stored in localStorage (plus a cookie
// fallback). Firebase Anonymous Auth is only used so Firestore security
// rules can require a signed-in client.

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  connectAuthEmulator,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  getDoc,
  writeBatch,
  updateDoc,
  collection,
  addDoc,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import {
  firebaseConfig,
  CODE_PREFIX,
  CODE_BODY_LENGTH,
  USE_EMULATORS_ON_LOCALHOST,
} from "./config.js";

// ---------- Firebase bootstrap ----------

let app, auth, db;

export async function initFirebase() {
  if (app) return { auth, db };
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);

  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  if (USE_EMULATORS_ON_LOCALHOST && isLocal) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }

  await ensureSignedIn();
  return { auth, db };
}

function ensureSignedIn() {
  return new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, (user) => {
      if (user) {
        stop();
        resolve(user);
      } else {
        signInAnonymously(auth).catch((err) => {
          stop();
          reject(err);
        });
      }
    });
  });
}

// ---------- Session persistence ----------

const SESSION_KEY = "dotty_session_v1";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 400; // 400 days (browser maximum)

export function saveSession(session) {
  const json = JSON.stringify(session);
  try {
    localStorage.setItem(SESSION_KEY, json);
  } catch (_) {
    /* private browsing edge cases — cookie still saves below */
  }
  document.cookie =
    SESSION_KEY + "=" + encodeURIComponent(json) +
    "; path=/; max-age=" + COOKIE_MAX_AGE + "; SameSite=Lax" +
    (location.protocol === "https:" ? "; Secure" : "");
}

export function getSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) { /* fall through to cookie */ }

  const match = document.cookie.match(
    new RegExp("(?:^|;\\s*)" + SESSION_KEY + "=([^;]+)")
  );
  if (match) {
    try {
      const session = JSON.parse(decodeURIComponent(match[1]));
      saveSession(session); // restore localStorage from cookie
      return session;
    } catch (_) { /* corrupt cookie — ignore */ }
  }
  return null;
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch (_) { /* ignore */ }
  document.cookie = SESSION_KEY + "=; path=/; max-age=0";
}

// ---------- Code helpers ----------

// Charset excludes 0/O, 1/I/L to avoid hard-to-read codes.
export const CODE_CHARSET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// Accepts "dotty-k4m7 p9rx", "K4M7P9RX", etc. Returns the canonical
// document ID ("DOTTY-K4M7-P9RX") or null if it can't be a code.
export function normalizeCode(raw) {
  let s = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.startsWith(CODE_PREFIX)) s = s.slice(CODE_PREFIX.length);
  if (s.length !== CODE_BODY_LENGTH) return null;
  for (const ch of s) if (!CODE_CHARSET.includes(ch)) return null;
  return CODE_PREFIX + "-" + s.slice(0, 4) + "-" + s.slice(4);
}

// ---------- Login / enrollment ----------

// Figures out what the user typed and acts on it. Returns one of:
//   { type: "ok", session }            — logged in
//   { type: "new-code", code }         — valid unclaimed code → create username
//   { type: "not-found" }              — nothing matched
export async function loginWithCodeOrUsername(input) {
  await initFirebase();
  const code = normalizeCode(input);

  if (code) {
    const snap = await getDoc(doc(db, "codes", code));
    if (snap.exists()) {
      const data = snap.data();
      if (data.status === "unclaimed") return { type: "new-code", code };
      const session = await loadParticipant(data.participantId);
      if (session) return { type: "ok", session };
    }
    // An 8-character username can look like a code — fall through and
    // try it as a username before giving up.
  }

  const uname = (input || "").trim().toLowerCase();
  if (/^[a-z0-9]{4,24}$/.test(uname)) {
    const snap = await getDoc(doc(db, "usernames", uname));
    if (snap.exists()) {
      const session = await loadParticipant(snap.data().participantId);
      if (session) return { type: "ok", session };
    }
  }

  return { type: "not-found" };
}

async function loadParticipant(participantId) {
  if (!participantId) return null;
  const snap = await getDoc(doc(db, "participants", participantId));
  if (!snap.exists()) return null;
  const data = snap.data();
  const session = {
    participantId,
    username: data.username || "",
    code: data.code || "",
  };
  saveSession(session);
  return session;
}

// Claims the code and creates the account in one atomic batch.
// Throws { code: "username-taken" | "code-taken" | ... } style errors.
export async function createAccount(code, rawUsername) {
  await initFirebase();
  const username = rawUsername.trim();
  const usernameKey = username.toLowerCase();

  // Friendlier error than the batch's permission-denied.
  const existing = await getDoc(doc(db, "usernames", usernameKey));
  if (existing.exists()) {
    const err = new Error("That username is taken.");
    err.dotty = "username-taken";
    throw err;
  }

  const participantId = randomId(20);
  const batch = writeBatch(db);
  batch.update(doc(db, "codes", code), {
    status: "claimed",
    participantId,
    claimedAt: serverTimestamp(),
  });
  batch.set(doc(db, "participants", participantId), {
    code,
    username,
    createdAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  });
  batch.set(doc(db, "usernames", usernameKey), {
    participantId,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    // permission-denied = code was claimed, or username was taken, in a race.
    if (err && err.code === "permission-denied") {
      const e = new Error("Something went wrong claiming that code.");
      e.dotty = "claim-failed";
      throw e;
    }
    throw err;
  }

  const session = { participantId, username, code };
  saveSession(session);
  return session;
}

function randomId(length) {
  const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += chars[b % chars.length];
  return out;
}

// ---------- Session logging (for the study) ----------

export async function recordVisit(participantId) {
  try {
    await initFirebase();
    await addDoc(collection(db, "participants", participantId, "sessions"), {
      at: serverTimestamp(),
      userAgent: (navigator.userAgent || "").slice(0, 200),
    });
    await updateDoc(doc(db, "participants", participantId), {
      lastSeenAt: serverTimestamp(),
    });
  } catch (_) {
    // Logging must never block the participant from reaching the chat.
  }
}

// ---------- Username validation (PII screening) ----------

// Common first names — usernames containing these are rejected to keep
// real names out of the system. Not exhaustive, but catches the obvious.
const COMMON_NAMES = new Set([
  "james","mary","robert","patricia","john","jennifer","michael","linda",
  "david","elizabeth","william","barbara","richard","susan","joseph","jessica",
  "thomas","sarah","charles","karen","christopher","lisa","daniel","nancy",
  "matthew","betty","anthony","sandra","mark","margaret","donald","ashley",
  "steven","kimberly","andrew","emily","paul","donna","joshua","michelle",
  "kenneth","carol","kevin","amanda","brian","melissa","george","deborah",
  "timothy","stephanie","ronald","dorothy","jason","rebecca","edward","sharon",
  "jeffrey","laura","ryan","cynthia","jacob","kathleen","gary","amy",
  "nicholas","angela","eric","shirley","jonathan","anna","stephen","brenda",
  "larry","pamela","justin","emma","scott","nicole","brandon","helen",
  "benjamin","samantha","gregory","katherine","samuel","christine","frank","debra",
  "alexander","rachel","patrick","carolyn","raymond","janet","jack","maria",
  "dennis","olivia","jerry","heather","tyler","diane","aaron","julie",
  "jose","joyce","adam","victoria","nathan","ruth","henry","virginia",
  "zachary","lauren","douglas","kelly","peter","christina","kyle","joan",
  "noah","evelyn","ethan","judith","walter","andrea","christian","hannah",
  "keith","megan","roger","cheryl","terry","jacqueline","austin","martha",
  "sean","madison","gerald","teresa","carl","gloria","harold","sara",
  "dylan","janice","arthur","ann","lawrence","kathryn","jordan","abigail",
  "jesse","sophia","bryan","frances","billy","jean","bruce","alice",
  "gabriel","judy","joe","isabella","logan","julia","alan","grace",
  "juan","amber","albert","denise","willie","danielle","elijah","marilyn",
  "wayne","beverly","randy","charlotte","vincent","natalie","mason","theresa",
  "roy","diana","ralph","sophie","bobby","chloe","russell","zoe","philip","mia",
]);

export function validateUsername(raw) {
  const name = (raw || "").trim();
  if (name.length < 4) {
    return { ok: false, reason: "Please make it at least 4 characters." };
  }
  if (name.length > 24) {
    return { ok: false, reason: "Please keep it under 24 characters." };
  }
  if (!/^[A-Za-z0-9]+$/.test(name)) {
    return {
      ok: false,
      reason: "Letters and numbers only, please — no spaces, symbols, or @ signs.",
    };
  }
  if (!/[A-Za-z]/.test(name)) {
    return { ok: false, reason: "Please include at least one letter." };
  }

  const lower = name.toLowerCase();
  const lettersOnly = lower.replace(/[0-9]/g, "");
  if (COMMON_NAMES.has(lettersOnly)) {
    return {
      ok: false,
      reason: "That looks like it might be a real name. Please pick a nickname that isn't your name — try the suggestion button!",
    };
  }
  for (const n of COMMON_NAMES) {
    if (n.length >= 5 && lower.includes(n)) {
      return {
        ok: false,
        reason: "That looks like it might include a real name. Please pick a nickname that isn't your name — try the suggestion button!",
      };
    }
  }
  return { ok: true };
}

// ---------- Friendly username suggestions ----------

const ADJECTIVES = [
  "Brave", "Sunny", "Gentle", "Mighty", "Cozy", "Swift", "Merry", "Calm",
  "Bright", "Lucky", "Peppy", "Quiet", "Bold", "Happy", "Breezy", "Golden",
  "Clever", "Kind", "Spry", "Rosy", "Wise", "Jolly", "Plucky", "Steady",
];

const NOUNS = [
  "Otter", "Maple", "Willow", "Falcon", "River", "Meadow", "Badger", "Cedar",
  "Sparrow", "Clover", "Juniper", "Heron", "Aspen", "Pebble", "Tulip", "Finch",
  "Acorn", "Dune", "Harbor", "Lantern", "Poppy", "Compass", "Ember", "Breeze",
];

export function suggestUsername() {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const num = 2 + Math.floor(Math.random() * 97); // 2–98
  return pick(ADJECTIVES) + pick(NOUNS) + num;
}
