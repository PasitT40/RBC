// Runs on in-memory data only: `yarn test:scripts`. Nothing here opens an env file or
// connects to Firebase.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { runBackfill, parseArgs } = require("./backfill.cjs");
const { convertProductCondition } = require("./product-condition.cjs");
const search = require("./product-search.cjs");
const { definition: conditionBackfill } = require("../backfill-product-condition.cjs");
const { definition: searchBackfill } = require("../backfill-product-search.cjs");

const DEV = { databaseId: "ratchaburi-camera-dev", projectId: "test" };
const PROD = { databaseId: "ratchaburi-camera-prod", projectId: "test" };
const DELETE = Symbol("delete");

// Enough of Firestore for the runner: get(), and update() with a version precondition.
function fakeStore(products) {
  const docs = new Map(Object.entries(products).map(([id, data]) => [id, { data: { ...data }, version: 1 }]));
  const store = {
    writes: 0,
    connections: 0,
    beforeWrite: () => {},
    data: (id) => docs.get(id)?.data,
    edit(id, changes) {
      const doc = docs.get(id);
      Object.assign(doc.data, changes);
      doc.version += 1;
    },
    remove: (id) => docs.delete(id),
  };
  const fail = (code) => Object.assign(new Error(`grpc ${code}`), { code });
  const snapshot = (id) => {
    const { data, version } = docs.get(id);
    const copy = structuredClone(data);
    return {
      id,
      updateTime: version,
      data: () => copy,
      ref: {
        async update(changes, { lastUpdateTime }) {
          store.beforeWrite(id);
          const doc = docs.get(id);
          if (!doc) throw fail(5);
          if (doc.version !== lastUpdateTime) throw fail(9);
          for (const [field, value] of Object.entries(changes)) {
            if (value === DELETE) delete doc.data[field];
            else doc.data[field] = value;
          }
          doc.version += 1;
          store.writes += 1;
        },
      },
    };
  };
  const db = { collection: () => ({ get: async () => ({ docs: [...docs.keys()].map(snapshot) }) }) };
  store.connect = () => {
    store.connections += 1;
    return { db, deleteField: () => DELETE };
  };
  return store;
}

function runner(definition, store, target = DEV) {
  const backupDir = fs.mkdtempSync(path.join(os.tmpdir(), "rbc-backfill-"));
  const run = (...argv) => runBackfill(definition, { argv, target, backupDir, connect: store.connect, log: () => {} });
  return { run, backupDir };
}

const conditionProducts = () => ({
  number: { condition: 4.5 },
  legacy: { condition: "GOOD", updated_at: "keep", sku: "RBC-001" },
  spaced: { condition: " like_new ", is_deleted: true },
  text: { condition: "4.4" },
  high: { condition: "9" },
  unknown: { condition: "สวยมาก", name: "กล้อง" },
  empty: { condition: "" },
  missing: { name: "x" },
});

test("condition backfill converts text, lists the rest and only writes condition", async () => {
  const store = fakeStore(conditionProducts());
  const { run, backupDir } = runner(conditionBackfill, store);

  const dryRun = await run();
  assert.deepEqual(dryRun.counts, { alreadyNumber: 1, numericText: 2, legacyCode: 2, needsReview: 3 });
  assert.deepEqual(dryRun.needsReview.map((item) => item.id), ["unknown", "empty", "missing"]);
  assert.equal(store.writes, 0);
  assert.deepEqual(fs.readdirSync(backupDir), []);

  const executed = await run("--execute");
  assert.equal(executed.updated, 4);
  assert.deepEqual(store.data("legacy"), { condition: 4, updated_at: "keep", sku: "RBC-001" });
  assert.equal(store.data("spaced").condition, 4.5);
  assert.equal(store.data("text").condition, 4.5);
  assert.equal(store.data("high").condition, 5);
  assert.equal(store.data("unknown").condition, "สวยมาก");
  assert.equal("condition" in store.data("missing"), false);

  const again = await run("--execute");
  assert.equal(again.toUpdate, 0);
  assert.equal(store.writes, 4);
});

test("restore puts back old values and leaves later edits alone", async () => {
  const store = fakeStore(conditionProducts());
  const { run } = runner(conditionBackfill, store);
  const { backupFile } = await run("--execute");
  store.edit("text", { condition: 3 });
  store.remove("high");

  const writesBefore = store.writes;
  assert.equal((await run("--restore", backupFile)).toRestore, 2);
  assert.equal(store.writes, writesBefore);

  const restored = await run(`--restore=${backupFile}`, "--execute");
  assert.equal(restored.restored, 2);
  assert.deepEqual(restored.skipped.map((item) => item.id).sort(), ["high", "text"]);
  assert.equal(store.data("legacy").condition, "GOOD");
  assert.equal(store.data("spaced").condition, " like_new ");
  assert.equal(store.data("text").condition, 3);

  assert.equal((await run("--restore", backupFile, "--execute")).alreadyRestored, 2);
  await assert.rejects(runner(conditionBackfill, store, PROD).run("--restore", backupFile, "--allow-production"), /was taken from/);
  await assert.rejects(runner(searchBackfill, store).run("--restore", backupFile), /not a product-search backup/);
});

test("search backfill rewrites old fields and restore removes fields that were absent", async () => {
  const legacy = { name: "กล้องฟิล์ม Canon", search_text: "กล องฟ ล ม canon", search_keywords: ["กล"] };
  const store = fakeStore({ legacy, bare: { name: "Nikon" } });
  const { run } = runner(searchBackfill, store);

  const { updated, backupFile } = await run("--execute");
  assert.equal(updated, 2);
  assert.equal(store.data("legacy").search_text, "กล้องฟิล์ม canon");
  assert.equal((await run()).toUpdate, 0);

  await run("--restore", backupFile, "--execute");
  assert.deepEqual(store.data("legacy"), legacy);
  assert.deepEqual(store.data("bare"), { name: "Nikon" });
});

test("a product edited during the run is skipped, not overwritten", async () => {
  const store = fakeStore({ a: { condition: "GOOD" }, b: { condition: "FAIR" } });
  store.beforeWrite = (id) => {
    if (id === "a" && store.data("a").condition === "GOOD") store.edit("a", { condition: 2 });
  };
  const result = await runner(conditionBackfill, store).run("--execute");
  assert.deepEqual(result.skipped.map((item) => item.id), ["a"]);
  assert.equal(store.data("a").condition, 2);
  assert.equal(store.data("b").condition, 3);
});

test("production is refused before connecting unless the flag is passed", async () => {
  const store = fakeStore(conditionProducts());
  const { run } = runner(conditionBackfill, store, PROD);
  await assert.rejects(run(), /blocks production/);
  await assert.rejects(run("--execute"), /blocks production/);
  assert.equal(store.connections, 0);
  await run("--allow-production");
  assert.equal(store.writes, 0);
});

test("options", () => {
  assert.equal(parseArgs([]).execute, false);
  assert.equal(parseArgs(["--execute", "--dry-run"]).execute, false);
  assert.throws(() => parseArgs(["--exectue"]), /Unknown option/);
  assert.throws(() => parseArgs(["--restore"]), /needs a backup file/);
  assert.throws(() => parseArgs(["--restore", "--execute"]), /needs a backup file/);
});

const keywordsOf = (name) => search.buildProductSearchKeywords({ name });

test("Thai keywords start at every word boundary", () => {
  for (const [name, queries] of [
    ["กล้องฟิล์ม", ["กล้อง", "ฟิล์ม", "ฟิล", "กล้องฟิล์ม"]],
    ["แฟลชแคนนอน", ["แฟลช", "แคนนอน"]],
    ["เลนส์กล้องมือสอง", ["เลนส์", "กล้อง", "มือสอง"]],
  ]) {
    for (const query of queries) {
      assert.ok(keywordsOf(name).includes(search.normalizeProductSearchText(query)), `${name} by ${query}`);
    }
  }
  const inner = keywordsOf("เลนส์กล้อง");
  assert.ok(!inner.includes("ล"), "not every position is a start");
  assert.ok(!keywordsOf("ตากล้อง").includes("กล"), "not cut before a tone mark");
});

test("English and SKU keywords are plain word prefixes", () => {
  assert.deepEqual(
    search.buildProductSearchKeywords({ sku: "RBC-012", name: "EOS" }),
    ["rbc", "r", "rb", "012", "0", "01", "eos", "e", "eo"]
  );
});

test("without Intl.Segmenter only whole-word prefixes are built", () => {
  const { Segmenter } = Intl;
  const file = require.resolve("./product-search.cjs");
  try {
    delete Intl.Segmenter;
    delete require.cache[file];
    const keywords = require(file).buildProductSearchKeywords({ name: "กล้องฟิล์ม" });
    assert.equal(keywords.length, "กล้องฟิล์ม".length);
  } finally {
    Object.defineProperty(Intl, "Segmenter", { value: Segmenter, configurable: true, writable: true });
    delete require.cache[file];
  }
});

const repoRoot = path.resolve(__dirname, "..", "..");
const parityProducts = [
  { sku: "RBC-001", name: "กล้องฟิล์ม น้ำหนักเบา Canon EF 50mm f/1.8", slug: "canon-ef-50", category_name: "เลนส์", brand_name: "Canon" },
  { name: "เลนส์กล้องมือสองแฟลชแคนนอนสภาพสวยมาก กล้องcanon", category_name: "อุปกรณ์เสริม" },
  { name: "Fujifilm X‑T30 ②  Ｆｕｊｉ" },
  { name: "x".repeat(40), brand_name: null },
  {},
];
for (const [label, file] of [
  ["backoffice", "app/composables/firestore/products.ts"],
  ["public API", "functions/public-api/src/lib/product-search.ts"],
]) {
  test(`search rules match the ${label}`, async () => {
    const other = await import(path.join(repoRoot, file));
    for (const product of parityProducts) {
      assert.equal(search.buildProductSearchText(product), other.buildProductSearchText(product));
      assert.deepEqual(search.buildProductSearchKeywords(product), other.buildProductSearchKeywords(product));
    }
  });
}

test("condition rules match the backoffice", async () => {
  const { normalizeProductCondition } = await import(path.join(repoRoot, "app/composables/firestore/condition.ts"));
  for (const value of ["GOOD", " like_new", "FAIR", "new", "4.3", "0", "-2", "7"]) {
    assert.equal(convertProductCondition(value).value, normalizeProductCondition(value));
  }
});
