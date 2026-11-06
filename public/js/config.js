// ============================================================
// Betty configuration — the only file you should need to edit.
// ============================================================

// 1. Firebase web app config (from Firebase Console → Project settings →
//    Your apps → Web app → Config).
export const firebaseConfig = {
  apiKey: "AIzaSyDc4wvSZXoS8BwFpahBRRjJ5OeSbEdBfpA",
  authDomain: "askdotty-ddf49.firebaseapp.com",
  projectId: "askdotty-ddf49",
  storageBucket: "askdotty-ddf49.firebasestorage.app",
  messagingSenderId: "749503743797",
  appId: "1:749503743797:web:695df0089e843aa2ce2e7c",
};

// 2. Dewey (the Betty chatbot) embed. DEWEY_KEY is the public embed key
//    Dewey gave us; leave it empty ("") to show a placeholder instead.
export const DEWEY_KEY = "1f9228c8-8863-47ed-bdac-46afdd7ac794";

// 3. Conversations are attributed to the participant ID (never the
//    self-chosen username) plus a placeholder address at this domain.
//    Dewey never receives a real email; nothing here reaches an inbox.
export const DEWEY_EMAIL_DOMAIN = "participants.askdotty.org";

// 4. Study code format (used to tell codes apart from usernames).
export const CODE_PREFIX = "BETTY";
export const CODE_BODY_LENGTH = 8; // characters after the prefix

// 5. Logins are Firebase Auth email/password accounts where the "email" is
//    <username>@LOGIN_EMAIL_DOMAIN (never a real inbox) and the password is
//    the 6-digit PIN. Must match the domain in firestore.rules.
export const LOGIN_EMAIL_DOMAIN = "login.askdotty.org";

// 6. Automatically use local Firebase emulators when the site is
//    served from localhost (firebase emulators:start).
export const USE_EMULATORS_ON_LOCALHOST = true;
