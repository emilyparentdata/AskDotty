#!/usr/bin/env node
// Checks firestore.rules against the Firestore emulator.
//
// Usage (with `firebase emulators:start --project demo-betsy` running):
//   cd scripts && npm install && node test-rules.js

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} = require("@firebase/rules-unit-testing");
const {
  doc, getDoc, setDoc, updateDoc, writeBatch, collection, getDocs, addDoc,
} = require("firebase/firestore");

const CODE = "BETSY-ABCD-EFGH";
const OTHER_CODE = "BETSY-HJKM-NPQR";

async function main() {
  const env = await initializeTestEnvironment({
    projectId: "demo-betsy",
    firestore: {
      host: "127.0.0.1",
      port: 8080,
      rules: fs.readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"),
    },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    for (const c of [CODE, OTHER_CODE]) {
      await setDoc(doc(ctx.firestore(), "codes", c), {
        status: "unclaimed", participantId: null, username: null, claimedAt: null,
      });
    }
  });

  const as = (uid, username) =>
    env.authenticatedContext(uid, { email: `${username}@login.askdotty.org` }).firestore();
  const anon = env.unauthenticatedContext().firestore();
  const alice = as("aliceUid000001", "braveotter42");
  const mallory = as("malloryUid0001", "sneakyfox7");

  function claim(db, uid, code, username) {
    const batch = writeBatch(db);
    batch.update(doc(db, "codes", code), { status: "claimed", participantId: uid, username, claimedAt: new Date() });
    batch.set(doc(db, "participants", uid), { code, username, createdAt: new Date(), lastSeenAt: new Date() });
    return batch.commit();
  }

  const tests = {
    "anyone can get a code by exact ID": () => assertSucceeds(getDoc(doc(anon, "codes", CODE))),
    "nobody can list codes": () => assertFails(getDocs(collection(alice, "codes"))),
    "claim without participant record fails": () =>
      assertFails(updateDoc(doc(alice, "codes", CODE), { status: "claimed", participantId: "aliceUid000001", username: "BraveOtter42" })),
    "claim under someone else's username fails": () => assertFails(claim(mallory, "malloryUid0001", CODE, "BraveOtter42")),
    "claim for another UID fails": () => assertFails(claim(mallory, "aliceUid000001", CODE, "SneakyFox7")),
    "signed-out claim fails": () => assertFails(claim(anon, "aliceUid000001", CODE, "BraveOtter42")),
    "claim with matching login succeeds": () => assertSucceeds(claim(alice, "aliceUid000001", CODE, "BraveOtter42")),
    "claimed code can't be re-claimed": () => assertFails(claim(mallory, "malloryUid0001", CODE, "SneakyFox7")),
    "participant record for a code you didn't claim fails": () =>
      assertFails(setDoc(doc(mallory, "participants", "malloryUid0001"), { code: CODE, username: "SneakyFox7" })),
    "owner can read own record": () => assertSucceeds(getDoc(doc(alice, "participants", "aliceUid000001"))),
    "others can't read the record": () => assertFails(getDoc(doc(mallory, "participants", "aliceUid000001"))),
    "owner can bump lastSeenAt": () => assertSucceeds(updateDoc(doc(alice, "participants", "aliceUid000001"), { lastSeenAt: new Date() })),
    "owner can't change username": () => assertFails(updateDoc(doc(alice, "participants", "aliceUid000001"), { username: "Other1234" })),
    "owner can log a visit": () =>
      assertSucceeds(addDoc(collection(alice, "participants", "aliceUid000001", "sessions"), { at: new Date(), userAgent: "test" })),
    "others can't log visits for you": () =>
      assertFails(addDoc(collection(mallory, "participants", "aliceUid000001", "sessions"), { at: new Date(), userAgent: "test" })),
    "visit log isn't readable": () => assertFails(getDocs(collection(alice, "participants", "aliceUid000001", "sessions"))),
    "old usernames collection is closed": () => assertFails(getDoc(doc(alice, "usernames", "braveotter42"))),
  };

  let failed = 0;
  for (const [name, fn] of Object.entries(tests)) {
    try {
      await fn();
      console.log(`  ok   ${name}`);
    } catch (err) {
      failed++;
      console.log(`  FAIL ${name}\n       ${err.message}`);
    }
  }
  await env.cleanup();
  assert.strictEqual(failed, 0, `${failed} rules test(s) failed`);
  console.log("\nAll rules tests passed.");
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
