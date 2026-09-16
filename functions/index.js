// Cloud Functions for Dotty.
//
// resetPin: a participant who forgot their username or PIN enters the code
// from their study card and a new PIN. The card code is the root credential
// (unguessable, handed out in person), so holding it is enough to set a new
// PIN. Returns the username so the client can sign in.

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

initializeApp();

// Keep in sync with validatePin in public/js/auth.js.
const COMMON_PINS = new Set([
  "112233", "123321", "147258", "159753", "258369", "369258",
  "741852", "789456", "102030", "123654", "111222", "121314",
]);

function pinProblem(pin) {
  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) return "PIN must be 6 digits.";
  const digits = [...pin].map(Number);
  const steps = new Set(digits.slice(1).map((d, i) => d - digits[i]));
  const isRun = steps.size === 1 && [0, 1, -1].includes([...steps][0]);
  const isRepeat = pin === pin.slice(0, 2).repeat(3) || pin === pin.slice(0, 3).repeat(2);
  if (isRun || isRepeat || COMMON_PINS.has(pin)) return "PIN is too easy to guess.";
  return null;
}

exports.resetPin = onCall({ maxInstances: 5 }, async (request) => {
  const { code, pin } = request.data || {};
  if (typeof code !== "string" || !/^DOTTY-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
    throw new HttpsError("invalid-argument", "Invalid code.");
  }
  const problem = pinProblem(pin);
  if (problem) throw new HttpsError("invalid-argument", problem);

  const snap = await getFirestore().collection("codes").doc(code).get();
  if (!snap.exists || snap.get("status") !== "claimed" || !snap.get("participantId")) {
    throw new HttpsError("not-found", "Code not found.");
  }

  await getAuth().updateUser(snap.get("participantId"), { password: pin });
  return { username: snap.get("username") };
});
