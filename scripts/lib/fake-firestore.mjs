// In-memory stand-in for "firebase/firestore", only as large as the tests need.
// It does NOT check security rules, indexes or server limits. Like the real SDK it refuses
// undefined values and reads after writes, and re-runs a transaction whose documents changed, or whose
// commit went through but was answered with a temporary error (hooks.rerunAfterCommit).
const store = new Map();
const versions = new Map();
let nextId = 0;
export const queries = [];
export const hooks = { beforeCommit: null, afterCommit: null, rerunAfterCommit: false, offline: false };

export const reset = () => { store.clear(); versions.clear(); queries.length = 0; Object.assign(hooks, { beforeCommit: null, afterCommit: null, rerunAfterCommit: false, offline: false }); };
export const seed = (path, data) => { store.set(path, structuredClone(data)); versions.set(path, (versions.get(path) ?? 0) + 1); };
export const read = (path) => structuredClone(store.get(path));
export const paths = () => [...store.keys()].sort();

const SERVER_TIME = "SERVER_TIME";
export const serverTimestamp = () => SERVER_TIME;
export const increment = (by) => ({ __increment: by });
export const Timestamp = { fromDate: (date) => ({ __timestamp: date.toISOString() }) };
export const collection = (_db, path) => ({ path });
export const doc = (parent, path, id) => {
  const full = path ? `${path}/${id}` : `${parent.path}/auto-${++nextId}`;
  return { path: full, id: full.split("/").pop() };
};

const assertDefined = (value, at) => {
  if (value === undefined) throw new Error(`Unsupported field value: undefined (${at})`);
  if (value && typeof value === "object") for (const [key, entry] of Object.entries(value)) assertDefined(entry, `${at}.${key}`);
};
const snapshot = (ref) => {
  const data = read(ref.path);
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data };
};
const write = (ref, data, base) => {
  const next = { ...base };
  for (const [key, value] of Object.entries(data)) next[key] = value?.__increment === undefined ? value : (next[key] ?? 0) + value.__increment;
  seed(ref.path, next);
};

export const getDoc = async (ref) => snapshot(ref);
export const getDocFromServer = async (ref) => {
  if (hooks.offline) throw new Error("unavailable");
  return snapshot(ref);
};
export const setDoc = async (ref, data) => { assertDefined(data, ref.path); write(ref, data, {}); };

export const where = (field, op, value) => ({ kind: "where", field, op, value });
export const limit = (count) => ({ kind: "limit", count });
export const orderBy = (field, direction) => ({ kind: "orderBy", field, direction });
export const startAfter = (cursor) => ({ kind: "startAfter", cursor });
export const query = (source, ...constraints) => ({ ...source, constraints });
const matches = (data, { field, op, value }) => {
  const actual = data[field];
  if (actual === undefined) return false;
  if (op === "==") return actual === value;
  if (op === ">=") return actual >= value;
  if (op === "<=") return actual <= value;
  if (op === "array-contains-any") return actual.some((entry) => value.includes(entry));
  throw new Error(`Fake Firestore does not support ${op}`);
};
export const getDocs = async ({ path, constraints = [] }) => {
  queries.push({ path, constraints });
  const max = constraints.find(({ kind }) => kind === "limit")?.count ?? Infinity;
  const docs = paths()
    .filter((key) => key.startsWith(`${path}/`) && constraints.filter(({ kind }) => kind === "where").every((rule) => matches(store.get(key), rule)))
    .slice(0, max)
    .map((key) => snapshot({ path: key, id: key.split("/").pop() }));
  return { docs, size: docs.length };
};

export const runTransaction = async (_db, run) => {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const seen = new Map();
    const writes = [];
    const result = await run({
      get: async (ref) => {
        if (writes.length) throw new Error("Transactions require all reads before all writes");
        seen.set(ref.path, versions.get(ref.path));
        return snapshot(ref);
      },
      set: (ref, data, options) => { assertDefined(data, ref.path); writes.push({ ref, data, base: () => (options?.merge ? store.get(ref.path) : {}) }); },
      update: (ref, data) => { assertDefined(data, ref.path); writes.push({ ref, data, base: () => store.get(ref.path) }); },
      delete: (ref) => writes.push({ ref, isDelete: true }),
    });
    const hook = hooks.beforeCommit;
    hooks.beforeCommit = null;
    await hook?.();
    if ([...seen].some(([path, version]) => versions.get(path) !== version)) continue;
    for (const { ref, data, base, isDelete } of writes) {
      if (isDelete) { store.delete(ref.path); versions.set(ref.path, (versions.get(ref.path) ?? 0) + 1); } else write(ref, data, base());
    }
    if (hooks.rerunAfterCommit) { hooks.rerunAfterCommit = false; continue; }
    const lost = hooks.afterCommit;
    hooks.afterCommit = null;
    await lost?.();
    return result;
  }
  throw new Error("Transaction contention");
};

export const writeBatch = () => { throw new Error("Not needed by these tests"); };
export const deleteDoc = writeBatch;
export const updateDoc = writeBatch;
export const getCountFromServer = writeBatch;
export const documentId = () => "__name__";
