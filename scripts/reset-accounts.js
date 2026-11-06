#!/usr/bin/env node
// Releases enrolled accounts: deletes the participant record (and its visit
// log), the Firebase Auth login, any leftover username entry, and returns the
// study code to unclaimed so the card can be handed out again.
//
// For clearing test accounts before real enrollment. It does not touch codes
// that were never claimed.
//
// Usage:
//   node reset-accounts.js --all-claimed              → dry run, lists everything
//   node reset-accounts.js BETSY-AAAA-BBBB            → dry run, one code
//   node reset-accounts.js --all-claimed --confirm    → actually delete
//   add --emulator to work against the local emulator

const fs = require("fs");
const path = require("path");
const os = require("os");

const args = process.argv.slice(2);
const CONFIRM = args.includes("--confirm");
const ALL_CLAIMED = args.includes("--all-claimed");
const USE_EMULATOR = args.includes("--emulator");
const CODES = args.filter((a) => !a.startsWith("--")).map((c) => c.toUpperCase());

if (!ALL_CLAIMED && CODES.length === 0) {
  console.error("Usage: node reset-accounts.js [<code>...] [--all-claimed] [--confirm] [--emulator]");
  process.exit(1);
}

async function main() {
  const admin = require("firebase-admin");

  if (USE_EMULATOR) {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
    admin.initializeApp({ projectId: readProjectId() || "demo-betsy" });
    console.log("Using the LOCAL EMULATOR\n");
  } else {
    const keyPath = path.join(os.homedir(), ".secrets", "askdotty-service-account.json");
    if (!fs.existsSync(keyPath)) {
      console.error("Missing ~/.secrets/askdotty-service-account.json.");
      process.exit(1);
    }
    admin.initializeApp({ credential: admin.credential.cert(require(keyPath)) });
    console.log("Using LIVE Firestore\n");
  }

  const db = admin.firestore();
  const auth = admin.auth();

  // Find the codes to release.
  let docs;
  if (ALL_CLAIMED) {
    docs = (await db.collection("codes").where("status", "==", "claimed").get()).docs;
  } else {
    docs = await Promise.all(CODES.map((c) => db.collection("codes").doc(c).get()));
    const missing = docs.filter((d) => !d.exists).map((d) => d.id);
    if (missing.length) {
      console.error("Not found: " + missing.join(", "));
      process.exit(1);
    }
    const unclaimed = docs.filter((d) => d.get("status") !== "claimed").map((d) => d.id);
    if (unclaimed.length) {
      console.error("Not claimed, nothing to release: " + unclaimed.join(", "));
      process.exit(1);
    }
  }

  if (docs.length === 0) {
    console.log("No claimed codes. Nothing to do.");
    return;
  }

  // Report exactly what will go, before anything is touched.
  const plan = [];
  for (const doc of docs) {
    const participantId = doc.get("participantId");
    const snap = participantId
      ? await db.collection("participants").doc(participantId).get()
      : null;
    const username = snap?.get("username") || doc.get("username") || null;
    const sessions = participantId
      ? (await db.collection("participants").doc(participantId).collection("sessions").get()).size
      : 0;
    let hasLogin = false;
    if (participantId) {
      hasLogin = await auth.getUser(participantId).then(() => true, () => false);
    }
    const usernameDoc = username
      ? await db.collection("usernames").doc(username.toLowerCase()).get()
      : null;

    plan.push({ code: doc.id, participantId, username, sessions, hasLogin,
                legacyUsernameDoc: usernameDoc?.exists ? usernameDoc.id : null });
  }

  for (const p of plan) {
    console.log(`${p.code}  →  ${p.username || "(no username recorded)"}`);
    console.log(`   participant record: ${p.participantId || "(none)"}${p.participantId ? "" : " — nothing to delete"}`);
    console.log(`   visit log entries:  ${p.sessions}`);
    console.log(`   login account:      ${p.hasLogin ? "yes, will be deleted" : "none (pre-PIN account)"}`);
    if (p.legacyUsernameDoc) console.log(`   legacy username doc: ${p.legacyUsernameDoc}`);
    console.log(`   code returns to:    unclaimed\n`);
  }

  if (!CONFIRM) {
    console.log(`Dry run — nothing changed. ${plan.length} account(s) listed above.`);
    console.log("Re-run with --confirm to apply.");
    return;
  }

  for (const p of plan) {
    if (p.participantId) {
      const participantRef = db.collection("participants").doc(p.participantId);
      const sessions = await participantRef.collection("sessions").get();
      for (let i = 0; i < sessions.docs.length; i += 500) {
        const batch = db.batch();
        sessions.docs.slice(i, i + 500).forEach((s) => batch.delete(s.ref));
        await batch.commit();
      }
      await participantRef.delete();
      if (p.hasLogin) await auth.deleteUser(p.participantId);
    }
    if (p.legacyUsernameDoc) {
      await db.collection("usernames").doc(p.legacyUsernameDoc).delete();
    }
    await db.collection("codes").doc(p.code).set({
      status: "unclaimed",
      participantId: null,
      username: null,
      claimedAt: null,
      createdAt: (await db.collection("codes").doc(p.code).get()).get("createdAt") || null,
    });
    console.log(`released ${p.code}`);
  }

  console.log(`\nDone. ${plan.length} code(s) released and ready to hand out again.`);
}

function readProjectId() {
  try {
    const rc = JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".firebaserc"), "utf8"));
    const id = rc.projects && rc.projects.default;
    return id && !id.startsWith("YOUR-") ? id : null;
  } catch (_) {
    return null;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
