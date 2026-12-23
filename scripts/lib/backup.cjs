const fs = require("fs");
const path = require("path");

// .data/ is git-ignored, so backups of real records never reach the repository.
const BACKUP_DIR = path.resolve(__dirname, "..", "..", ".data", "backups");

// Writes a new JSON file and returns its path. Never overwrites an existing backup.
function writeBackup(kind, databaseId, content, backupDir = BACKUP_DIR) {
  fs.mkdirSync(backupDir, { recursive: true });
  const createdAt = new Date().toISOString();
  const safeDatabaseId = databaseId.replace(/[^\w-]/g, "");
  const filePath = path.join(backupDir, `${kind}_${safeDatabaseId}_${createdAt.replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(filePath, JSON.stringify({ kind, databaseId, createdAt, ...content }, null, 2), { flag: "wx" });
  return filePath;
}

module.exports = { BACKUP_DIR, writeBackup };
