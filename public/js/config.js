// ============================================================
// Dotty configuration — the only file you should need to edit.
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

// 2. The chatbot embed URL. Leave empty ("") to show a friendly
//    placeholder on the chat page until you have it.
export const CHATBOT_URL = "";

// 3. If the chatbot platform can accept a participant identifier,
//    set this to true and the participant ID will be appended to
//    the iframe URL as ?participant=<id> (or &participant=<id>).
export const PASS_PARTICIPANT_ID = false;

// 4. Study code format (used to tell codes apart from usernames).
export const CODE_PREFIX = "DOTTY";
export const CODE_BODY_LENGTH = 8; // characters after the prefix

// 5. Automatically use local Firebase emulators when the site is
//    served from localhost (firebase emulators:start).
export const USE_EMULATORS_ON_LOCALHOST = true;
