#!/usr/bin/env node
// Renames every study code from one prefix to another, keeping the random
// part: DOTTY-K4M7-P9RX becomes BETTY-K4M7-P9RX. Codes are document IDs, so
// each one is copied to its new ID and the old one deleted; a claimed code's
// participant record is repointed in the same batch. Writes a CSV of the
// renamed unclaimed codes, ready for printing cards.
//
// Usage:
//   node rename-code-prefix.js DOTTY BETTY              → dry run
//   node rename-code-prefix.js DOTTY BETTY --confirm    → apply
//   add --emulator to work against the local emulator

const fs = require("fs");
const path = require("path");
const os = require("os");

const [FROM, TO] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const CONFIRM = process.argv.includes("--confirm");
const USE_EMULATOR = process.argv.includes("--emulator");

if (!/^[A-Z]+$/.test(FROM || "") || !/^[A-Z]+$/.test(TO || "") || FROM === TO) {
  console.error("Usage: node rename-code-prefix.js <FROM> <TO> [--confirm] [--emulator]");
  process.exit(1);
}

async function main() {
  const admin = require("firebase-admin");
  if (USE_EMULATOR) {
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    admin.initializeApp({ projectId: readProjectId() || "demo-betty" });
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

  const all = (await db.collection("codes").get()).docs;
  const toRename = all.filter((d) => d.id.startsWith(FROM + "-"));
  const clashes = toRename
    .map((d) => TO + d.id.slice(FROM.length))
    .filter((id) => all.some((d) => d.id === id));
  if (clashes.length) {
    console.error(`Refusing: these ${TO} codes already exist: ${clashes.join(", ")}`);
    process.exit(1);
  }

  const claimed = toRename.filter((d) => d.get("status") === "claimed");
  console.log(`${toRename.length} ${FROM} code(s) to rename to ${TO} (${claimed.length} claimed).`);
  for (const d of claimed) {
    console.log(`  claimed: ${d.id} → ${TO + d.id.slice(FROM.length)}  (${d.get("username") || "?"})`);
  }
  console.log(`  e.g. ${toRename[0]?.id} → ${TO + (toRename[0]?.id || "").slice(FROM.length)}`);

  if (!CONFIRM) {
    console.log("\nDry run — nothing changed. Re-run with --confirm to apply.");
    return;
  }

  for (const d of toRename) {
    const newId = TO + d.id.slice(FROM.length);
    const batch = db.batch();
    batch.set(db.collection("codes").doc(newId), d.data());
    const pid = d.get("participantId");
    if (d.get("status") === "claimed" && pid) {
      batch.update(db.collection("participants").doc(pid), { code: newId });
    }
    batch.delete(d.ref);
    await batch.commit();
  }
  console.log(`\nRenamed ${toRename.length} code(s).`);

  const unclaimed = (await db.collection("codes").where("status", "==", "unclaimed").get())
    .docs.map((d) => d.id).filter((id) => id.startsWith(TO + "-")).sort();
  const stamp = new Date().toISOString().slice(0, 10);
  const csvPath = path.join(__dirname, `codes-${TO.toLowerCase()}-${stamp}.csv`);
  fs.writeFileSync(csvPath, "code\n" + unclaimed.join("\n") + "\n");
  console.log(`CSV of ${unclaimed.length} unclaimed codes for printing: ${csvPath}`);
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
