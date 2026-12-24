// In-memory stand-in for "firebase/storage". It does NOT check storage.rules or CORS.
export const files = new Map();
export const fail = { upload: null, delete: false };
export const calls = [];
export const reset = () => { files.clear(); calls.length = 0; Object.assign(fail, { upload: null, delete: false }); };

export const ref = (_storage, fullPath) => ({ fullPath, name: fullPath.split("/").pop() });
export const uploadBytes = async (target, file, metadata) => {
  calls.push("upload");
  if (fail.upload?.(calls.filter((call) => call === "upload").length)) throw Object.assign(new Error("upload failed"), { code: "storage/retry-limit-exceeded" });
  files.set(target.fullPath, { file, metadata });
  return { ref: target };
};
export const deleteObject = async ({ fullPath }) => {
  if (fail.delete) throw new Error("delete failed");
  if (!files.delete(fullPath)) throw new Error("storage/object-not-found");
};
export const listAll = async ({ fullPath }) => ({
  items: [...files.keys()].filter((path) => path.startsWith(`${fullPath}/`)).map((path) => ref(null, path)),
});
export const getBlob = async ({ fullPath }) => files.get(fullPath).file;
export const getDownloadURL = async () => { throw new Error("getDownloadURL must never be used for slips"); };
