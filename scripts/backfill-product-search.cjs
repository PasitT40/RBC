const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const fs = require("fs");
const path = require("path");
const { buildProductSearchKeywords, buildProductSearchText } = require("./lib/product-search.cjs");

const projectRoot = path.resolve(__dirname, "..");

function resolveEnvPath(rootDir) {
  const appEnv = process.env.APP_ENV || process.env.NODE_ENV || "development";
  const candidates = appEnv === "production"
    ? [".env.production", ".env"]
    : [".env.development", ".env"];
  for (const name of candidates) {
    const fullPath = path.join(rootDir, name);
    if (fs.existsSync(fullPath)) return fullPath;
  }
  return path.join(rootDir, ".env");
}

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const text = fs.readFileSync(filePath, "utf8");
  const result = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separatorIndex = line.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = line.slice(0, separatorIndex).trim();
    let value = line.slice(separatorIndex + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

async function commitInChunks(db, ops, chunkSize = 400) {
  for (let index = 0; index < ops.length; index += chunkSize) {
    const batch = db.batch();
    ops.slice(index, index + chunkSize).forEach((op) => op(batch));
    await batch.commit();
  }
}

async function main() {
  const env = parseEnvFile(resolveEnvPath(projectRoot));
  const databaseId = env.FIRESTORE_DATABASE_ID || env.NUXT_PUBLIC_FIRESTORE_DATABASE_ID || "(default)";
  const serviceAccountFile = env.SERVICE_ACCOUNT_KEY_FILE || "serviceAccountKey.json";
  const serviceAccountPath = path.join(projectRoot, serviceAccountFile);
  if (!fs.existsSync(serviceAccountPath)) {
    throw new Error(`Missing service account file: ${serviceAccountPath}`);
  }

  const dryRun = process.argv.includes("--dry-run");
  const serviceAccount = require(serviceAccountPath);
  const app = admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: env.NUXT_PUBLIC_FIREBASE_PROJECT_ID || serviceAccount.project_id,
  });
  const db = getFirestore(app, databaseId);
  const snap = await db.collection("products").get();

  const updates = [];
  for (const doc of snap.docs) {
    const product = doc.data();
    const searchText = buildProductSearchText(product);
    const searchKeywords = buildProductSearchKeywords(product);
    const existingText = typeof product.search_text === "string" ? product.search_text : "";
    const existingKeywords = Array.isArray(product.search_keywords) ? product.search_keywords : [];
    const hasSameKeywords = existingKeywords.length === searchKeywords.length
      && existingKeywords.every((keyword, index) => keyword === searchKeywords[index]);

    if (existingText === searchText && hasSameKeywords) continue;
    updates.push({
      productId: doc.id,
      searchText,
      searchKeywords,
    });
  }

  const summary = {
    databaseId,
    dryRun,
    products: snap.size,
    updates: updates.length,
    details: updates.slice(0, 50).map((item) => ({
      productId: item.productId,
      search_text: item.searchText,
      keyword_count: item.searchKeywords.length,
    })),
    details_truncated: updates.length > 50,
  };

  if (dryRun) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  await commitInChunks(
    db,
    updates.map((item) => (batch) => {
      batch.set(
        db.collection("products").doc(item.productId),
        {
          search_text: item.searchText,
          search_keywords: item.searchKeywords,
        },
        { merge: true }
      );
    })
  );

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
