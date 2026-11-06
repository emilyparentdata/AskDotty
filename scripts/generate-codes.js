#!/usr/bin/env node
// Generates enrollment codes, seeds them into Firestore, and writes a CSV
// for the study team.
//
// Setup (one time):
//   1. Firebase Console → Project settings → Service accounts →
//      "Generate new private key" → save as
//      ~/.secrets/askdotty-service-account.json (outside the repo)
//   2. cd scripts && npm install
//
// Usage:
//   node generate-codes.js 100            → 100 codes into live Firestore + codes.csv
//   node generate-codes.js 10 --emulator  → 10 codes into the local emulator
//
// Codes look like BETSY-K4M7-P9RX. The charset skips 0/O and 1/I/L so
// codes are easy to read aloud and type.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const COUNT = parseInt(process.argv[2], 10);
const USE_EMULATOR = process.argv.includes("--emulator");

if (!Number.isInteger(COUNT) || COUNT < 1 || COUNT > 10000) {
  console.error("Usage: node generate-codes.js <count 1-10000> [--emulator]");
  process.exit(1);
}

const CHARSET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const PREFIX = "BETSY";

function makeCode() {
  let body = "";
  while (body.length < 8) {
    const byte = crypto.randomBytes(1)[0];
    if (byte < CHARSET.length * Math.floor(256 / CHARSET.length)) {
      body += CHARSET[byte % CHARSET.length];
    }
  }
  return `${PREFIX}-${body.slice(0, 4)}-${body.slice(4)}`;
}

async function main() {
  const admin = require("firebase-admin");

  if (USE_EMULATOR) {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    admin.initializeApp({ projectId: readProjectId() || "demo-betsy" });
    console.log("Writing to the LOCAL EMULATOR (127.0.0.1:8080)");
  } else {
    const keyPath = path.join(
      require("os").homedir(),
      ".secrets",
      "askdotty-service-account.json"
    );
    if (!fs.existsSync(keyPath)) {
      console.error(
        "Missing ~/.secrets/askdotty-service-account.json.\n" +
          "Firebase Console → Project settings → Service accounts → Generate new private key."
      );
      process.exit(1);
    }
    admin.initializeApp({
      credential: admin.credential.cert(require(keyPath)),
    });
    console.log("Writing to LIVE Firestore");
  }

  const db = admin.firestore();

  // Generate unique codes (checking against Firestore so re-runs are safe).
  const codes = new Set();
  while (codes.size < COUNT) {
    const batchOfCandidates = [];
    while (batchOfCandidates.length < COUNT - codes.size) {
      const c = makeCode();
      if (!codes.has(c)) batchOfCandidates.push(c);
    }
    const refs = batchOfCandidates.map((c) => db.collection("codes").doc(c));
    const snaps = await db.getAll(...refs);
    snaps.forEach((snap, i) => {
      if (!snap.exists) codes.add(batchOfCandidates[i]);
    });
  }

  // Write in batches of 500 (Firestore limit).
  const all = [...codes];
  for (let i = 0; i < all.length; i += 500) {
    const batch = db.batch();
    for (const code of all.slice(i, i + 500)) {
      batch.set(db.collection("codes").doc(code), {
        status: "unclaimed",
        participantId: null,
        username: null,
        claimedAt: null,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();
    console.log(`  wrote ${Math.min(i + 500, all.length)}/${all.length}`);
  }

  // Export CSV for the study team.
  const stamp = new Date().toISOString().slice(0, 10);
  const csvPath = path.join(__dirname, `codes-${stamp}.csv`);
  fs.writeFileSync(csvPath, "code\n" + all.join("\n") + "\n");
  console.log(`\nDone! ${all.length} codes created.`);
  console.log(`CSV for the study team: ${csvPath}`);
}

function readProjectId() {
  try {
    const rc = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", ".firebaserc"), "utf8")
    );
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
