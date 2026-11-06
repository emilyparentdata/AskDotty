// Betty auth & session logic.
// Identity = a Firebase Auth email/password account. The "email" is built
// from the self-chosen username (never a real address) and the password is
// a 6-digit PIN. The account's UID is the participant ID.

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  deleteUser,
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
  getFunctions,
  httpsCallable,
  connectFunctionsEmulator,
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-functions.js";
import {
  firebaseConfig,
  CODE_PREFIX,
  CODE_BODY_LENGTH,
  LOGIN_EMAIL_DOMAIN,
  USE_EMULATORS_ON_LOCALHOST,
} from "./config.js";

// ---------- Firebase bootstrap ----------

let app, auth, db, functions;

export function initFirebase() {
  if (app) return { auth, db, functions };
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  functions = getFunctions(app);

  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  if (USE_EMULATORS_ON_LOCALHOST && isLocal) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    connectFunctionsEmulator(functions, "127.0.0.1", 5001);
  }

  clearLegacySession();
  return { auth, db, functions };
}

// The first draft kept the session in localStorage + a cookie. Firebase Auth
// now persists the login itself, so remove the old copy.
function clearLegacySession() {
  try {
    localStorage.removeItem("dotty_session_v1");
  } catch (_) { /* ignore */ }
  document.cookie = "dotty_session_v1=; path=/; max-age=0";
}

// Resolves with the signed-in Firebase user, or null.
export function currentUser() {
  initFirebase();
  return new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      resolve(user);
    });
  });
}

function loginEmail(username) {
  return username.trim().toLowerCase() + "@" + LOGIN_EMAIL_DOMAIN;
}

function bettyError(kind, message) {
  const err = new Error(message);
  err.betty = kind;
  return err;
}

// ---------- Code helpers ----------

// Charset excludes 0/O, 1/I/L to avoid hard-to-read codes.
export const CODE_CHARSET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

// Accepts "betty-k4m7 p9rx", "K4M7P9RX", etc. Returns the canonical
// document ID ("BETTY-K4M7-P9RX") or null if it can't be a code.
export function normalizeCode(raw) {
  let s = (raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (s.startsWith(CODE_PREFIX)) s = s.slice(CODE_PREFIX.length);
  if (s.length !== CODE_BODY_LENGTH) return null;
  for (const ch of s) if (!CODE_CHARSET.includes(ch)) return null;
  return CODE_PREFIX + "-" + s.slice(0, 4) + "-" + s.slice(4);
}

// Looks up a study card code. Returns one of:
//   { status: "unclaimed", code }            — first visit → create account
//   { status: "claimed", code, username }    — returning → reset PIN
//   null                                     — not a valid code
export async function lookupCode(input) {
  initFirebase();
  const code = normalizeCode(input);
  if (!code) return null;
  const snap = await getDoc(doc(db, "codes", code));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (data.status === "unclaimed") return { status: "unclaimed", code };
  return { status: "claimed", code, username: data.username || "" };
}

// ---------- Login / enrollment ----------

export async function signIn(username, pin) {
  initFirebase();
  try {
    await signInWithEmailAndPassword(auth, loginEmail(username), pin);
  } catch (err) {
    throw translateAuthError(err);
  }
  const session = await loadSession();
  if (!session) {
    // An auth account without a claimed code — not a real participant.
    await fbSignOut(auth);
    throw bettyError("bad-login", "No participant record.");
  }
  return session;
}

function translateAuthError(err) {
  switch (err && err.code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-email":
      return bettyError("bad-login", "Wrong username or PIN.");
    case "auth/too-many-requests":
      return bettyError("too-many", "Too many attempts.");
    case "auth/network-request-failed":
      return bettyError("network", "Network error.");
    default:
      return err;
  }
}

// Creates the login and claims the code. The code claim and participant
// record are written in one atomic batch.
export async function createAccount(code, rawUsername, pin) {
  initFirebase();
  const username = rawUsername.trim();
  const email = loginEmail(username);

  let user;
  try {
    user = (await createUserWithEmailAndPassword(auth, email, pin)).user;
  } catch (err) {
    if (err && err.code === "auth/email-already-in-use") {
      user = await recoverUnfinishedSignup(email, pin);
      if (!user) throw bettyError("username-taken", "That username is taken.");
    } else {
      throw translateAuthError(err);
    }
  }

  const participantId = user.uid;
  const batch = writeBatch(db);
  batch.update(doc(db, "codes", code), {
    status: "claimed",
    participantId,
    username,
    claimedAt: serverTimestamp(),
  });
  batch.set(doc(db, "participants", participantId), {
    code,
    username,
    createdAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    // Don't leave a login behind that squats the username.
    await deleteUser(user).catch(() => {});
    if (err && err.code === "permission-denied") {
      throw bettyError("claim-failed", "Something went wrong claiming that code.");
    }
    throw err;
  }

  return { participantId, username, code };
}

// If a previous signup created the login but never claimed the code (tab
// closed mid-way), the same username + PIN picks up where it left off.
async function recoverUnfinishedSignup(email, pin) {
  try {
    const { user } = await signInWithEmailAndPassword(auth, email, pin);
    const snap = await getDoc(doc(db, "participants", user.uid));
    if (!snap.exists()) return user;
    await fbSignOut(auth);
  } catch (_) { /* someone else's username */ }
  return null;
}

// Sets a new PIN using the study card code (server-side), then signs in.
export async function resetPinWithCode(code, pin) {
  initFirebase();
  let username;
  try {
    const result = await httpsCallable(functions, "resetPin")({ code, pin });
    username = result.data.username;
  } catch (err) {
    console.error(err);
    throw bettyError("reset-failed", "PIN reset is unavailable.");
  }
  return signIn(username, pin);
}

export async function loadSession() {
  initFirebase();
  const user = auth.currentUser || (await currentUser());
  if (!user) return null;
  const snap = await getDoc(doc(db, "participants", user.uid));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    participantId: user.uid,
    username: data.username || "",
    code: data.code || "",
  };
}

export function signOut() {
  initFirebase();
  return fbSignOut(auth);
}

// ---------- Session logging (for the study) ----------

export async function recordVisit(participantId) {
  try {
    initFirebase();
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

// ---------- PIN validation ----------

// Keep in sync with functions/index.js.
const COMMON_PINS = new Set([
  "112233", "123321", "147258", "159753", "258369", "369258",
  "741852", "789456", "102030", "123654", "111222", "121314",
]);

export function validatePin(raw) {
  const pin = (raw || "").trim();
  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, reason: "Your PIN needs to be exactly 6 digits." };
  }
  const digits = [...pin].map(Number);
  const steps = new Set(digits.slice(1).map((d, i) => d - digits[i]));
  const isRun = steps.size === 1 && [0, 1, -1].includes([...steps][0]);
  const isRepeat = pin === pin.slice(0, 2).repeat(3) || pin === pin.slice(0, 3).repeat(2);
  if (isRun || isRepeat || COMMON_PINS.has(pin)) {
    return {
      ok: false,
      reason: "That PIN is too easy to guess. Please pick one that isn't a simple pattern.",
    };
  }
  return { ok: true };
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
  if (normalizeCode(name)) {
    return { ok: false, reason: "That looks like a study code. Please pick a nickname instead." };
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
