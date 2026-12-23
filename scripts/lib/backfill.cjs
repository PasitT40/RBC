const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("util");
const { writeBackup } = require("./backup.cjs");
const { assertDevelopmentTarget } = require("./production-guard.cjs");

const PROJECT_ROOT = path.resolve(__dirname, "..", "..");
const WRITE_CONCURRENCY = 20;
const FLAGS = ["--dry-run", "--execute", "--allow-production", "--restore"];
const GRPC_NOT_FOUND = 5;
const GRPC_FAILED_PRECONDITION = 9;

const USAGE = `Options:
  (none), --dry-run    show what would change and write nothing
  --execute            back up the old values, then write
  --restore <file>     put back the values in a backup (also a dry run without --execute)
  --allow-production   required for any database other than the development one`;

function parseArgs(argv) {
  const options = { execute: false, restoreFile: null };
  let forceDryRun = false;

  for (let index = 0; index < argv.length; index += 1) {
    const [flag, inlineValue] = argv[index].split(/=(.*)/s);
    if (!FLAGS.includes(flag) || (inlineValue !== undefined && flag !== "--restore")) {
      throw new Error(`Unknown option: ${argv[index]}\n${USAGE}`);
    }
    if (flag === "--execute") options.execute = true;
    if (flag === "--dry-run") forceDryRun = true;
    if (flag === "--restore") {
      const value = inlineValue ?? argv[(index += 1)];
      if (!value || value.startsWith("--")) throw new Error(`--restore needs a backup file\n${USAGE}`);
      options.restoreFile = value;
    }
  }

  if (forceDryRun) options.execute = false;
  return options;
}

function readEnv() {
  const appEnv = process.env.APP_ENV || process.env.NODE_ENV || "development";
  const names = appEnv === "production" ? [".env.production", ".env"] : [".env.development", ".env"];
  const envPath = names.map((name) => path.join(PROJECT_ROOT, name)).find((file) => fs.existsSync(file));
  const result = {};
  if (!envPath) return result;

  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    const separatorIndex = line.indexOf("=");
    if (!line || line.startsWith("#") || separatorIndex === -1) continue;
    const value = line.slice(separatorIndex + 1).trim();
    result[line.slice(0, separatorIndex).trim()] = value.replace(/^(["'])(.*)\1$/, "$2");
  }
  return result;
}

function readTarget() {
  const env = readEnv();
  return {
    databaseId: env.FIRESTORE_DATABASE_ID || env.NUXT_PUBLIC_FIRESTORE_DATABASE_ID || "(default)",
    projectId: env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || "",
    serviceAccountFile: env.SERVICE_ACCOUNT_KEY_FILE || "serviceAccountKey.json",
  };
}

function connect(target) {
  const admin = require("firebase-admin");
  const { FieldValue, getFirestore } = require("firebase-admin/firestore");
  const serviceAccountPath = path.join(PROJECT_ROOT, target.serviceAccountFile);
  if (!fs.existsSync(serviceAccountPath)) throw new Error(`Missing service account file: ${serviceAccountPath}`);

  const serviceAccount = require(serviceAccountPath);
  const app = admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: target.projectId || serviceAccount.project_id,
  });
  return { db: getFirestore(app, target.databaseId), deleteField: () => FieldValue.delete() };
}

// A field that does not exist is recorded as absent, so a restore can remove it again.
function pickFields(data, fields) {
  return Object.fromEntries(fields.map((field) => [
    field,
    data[field] === undefined ? { exists: false } : { exists: true, value: data[field] },
  ]));
}

// Each write carries the version that was read, so a product edited in the meantime is
// skipped rather than overwritten.
async function applyWrites(writes) {
  const result = { written: 0, skipped: [] };
  for (let index = 0; index < writes.length; index += WRITE_CONCURRENCY) {
    const chunk = writes.slice(index, index + WRITE_CONCURRENCY);
    const outcomes = await Promise.allSettled(
      chunk.map(({ snap, data }) => snap.ref.update(data, { lastUpdateTime: snap.updateTime }))
    );

    let failure = null;
    outcomes.forEach((outcome, position) => {
      if (outcome.status === "fulfilled") {
        result.written += 1;
      } else if ([GRPC_NOT_FOUND, GRPC_FAILED_PRECONDITION].includes(outcome.reason?.code)) {
        result.skipped.push({ id: chunk[position].snap.id, reason: "changed or removed while the script was running" });
      } else {
        failure = outcome.reason;
      }
    });
    if (failure) {
      console.error(`Stopped after ${result.written} of ${writes.length} writes. It is safe to run the same command again.`);
      throw failure;
    }
  }
  return result;
}

function readBackup(file, definition, target) {
  const backup = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  if (backup.kind !== definition.kind || !Array.isArray(backup.items)) {
    throw new Error(`${file} is not a ${definition.kind} backup`);
  }
  if (backup.databaseId !== target.databaseId) {
    throw new Error(`${file} was taken from ${backup.databaseId}, but the target is ${target.databaseId}`);
  }
  return backup;
}

// Restores only documents that still hold exactly what the backfill wrote. Anything
// edited since then is newer than the backup and is left alone.
function planRestore(items, snapshots, fields, deleteField) {
  const byId = new Map(snapshots.map((snap) => [snap.id, snap]));
  const plan = { writes: [], alreadyRestored: 0, skipped: [] };

  for (const item of items) {
    const snap = byId.get(item.id);
    if (!snap) {
      plan.skipped.push({ id: item.id, reason: "document no longer exists" });
      continue;
    }
    const current = pickFields(snap.data(), fields);
    if (isDeepStrictEqual(current, item.before)) {
      plan.alreadyRestored += 1;
    } else if (!isDeepStrictEqual(current, item.after)) {
      plan.skipped.push({ id: item.id, reason: "changed since the backfill" });
    } else {
      const data = Object.fromEntries(
        Object.entries(item.before).map(([field, entry]) => [field, entry.exists ? entry.value : deleteField()])
      );
      plan.writes.push({ snap, data });
    }
  }
  return plan;
}

/**
 * Runs a backfill over the products collection.
 *
 * definition.kind    name used for backups
 * definition.fields  the only fields the backfill may write
 * definition.plan    (snapshots) => ({ updates: [{ snap, data }], report }), listing only
 *                    documents whose values change; `report` is printed as is
 *
 * `overrides` replaces the environment in tests.
 */
async function runBackfill(definition, overrides = {}) {
  const { argv = process.argv.slice(2), log = console.log, backupDir } = overrides;
  const options = parseArgs(argv);
  const target = overrides.target ?? readTarget();
  const mode = `${options.restoreFile ? "restore" : "backfill"}${options.execute ? "" : " (dry run, nothing is written)"}`;
  log(`${definition.kind}: ${mode}\nTarget project: ${target.projectId || "(from service account)"}\nTarget database: ${target.databaseId}`);
  assertDevelopmentTarget({ script: definition.kind, databaseId: target.databaseId, argv });

  const backup = options.restoreFile ? readBackup(options.restoreFile, definition, target) : null;
  const { db, deleteField } = (overrides.connect ?? connect)(target);
  const { docs: snapshots } = await db.collection("products").get();

  if (backup) {
    const plan = planRestore(backup.items, snapshots, definition.fields, deleteField);
    const outcome = options.execute ? await applyWrites(plan.writes) : { written: 0, skipped: [] };
    const summary = {
      products: snapshots.length,
      toRestore: plan.writes.length,
      alreadyRestored: plan.alreadyRestored,
      restored: outcome.written,
      skipped: [...plan.skipped, ...outcome.skipped],
    };
    log(JSON.stringify(summary, null, 2));
    return summary;
  }

  const { updates, report } = definition.plan(snapshots);
  let backupFile = null;
  let outcome = { written: 0, skipped: [] };
  if (options.execute && updates.length) {
    backupFile = writeBackup(definition.kind, target.databaseId, {
      items: updates.map(({ snap, data }) => ({
        id: snap.id,
        before: pickFields(snap.data(), definition.fields),
        after: pickFields({ ...snap.data(), ...data }, definition.fields),
      })),
    }, backupDir);
    log(`Backup of the old values: ${backupFile}`);
    outcome = await applyWrites(updates);
  }

  const summary = {
    products: snapshots.length,
    toUpdate: updates.length,
    updated: outcome.written,
    skipped: outcome.skipped,
    backupFile,
    ...report,
  };
  log(JSON.stringify(summary, null, 2));
  return summary;
}

module.exports = { parseArgs, runBackfill };
