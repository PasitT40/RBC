// The text codes and rounding match app/composables/firestore/condition.ts. The one
// difference is deliberate: values that cannot be converted give null here instead of
// the display default, so a script never stores a condition nobody chose.
const LEGACY_CONDITION_MAP = new Map([
  ["NEW", 5],
  ["LIKE_NEW", 4.5],
  ["GOOD", 4],
  ["FAIR", 3],
]);

function convertProductCondition(value) {
  if (typeof value === "number") return { kind: "alreadyNumber", value };
  if (typeof value !== "string" || !value.trim()) return { kind: "needsReview", value: null };

  const trimmed = value.trim();
  const numericValue = Number(trimmed);
  if (Number.isFinite(numericValue)) {
    return { kind: "numericText", value: Math.min(5, Math.max(0, Math.round(numericValue / 0.5) * 0.5)) };
  }

  const legacyValue = LEGACY_CONDITION_MAP.get(trimmed.toUpperCase());
  return legacyValue === undefined ? { kind: "needsReview", value: null } : { kind: "legacyCode", value: legacyValue };
}

module.exports = { convertProductCondition };
