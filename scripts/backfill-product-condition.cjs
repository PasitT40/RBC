// Converts products.condition from text ("GOOD", "4.5") to the number the backoffice
// writes today. Only `condition` is written: updated_at drives storefront ordering, so
// it must not move. Run without options for a dry run; see lib/backfill.cjs for the rest.
const { runBackfill } = require("./lib/backfill.cjs");
const { convertProductCondition } = require("./lib/product-condition.cjs");

const definition = {
  kind: "product-condition",
  fields: ["condition"],
  plan(snapshots) {
    const counts = { alreadyNumber: 0, numericText: 0, legacyCode: 0, needsReview: 0 };
    const updates = [];
    const changes = [];
    const needsReview = [];

    for (const snap of snapshots) {
      const product = snap.data();
      const { kind, value } = convertProductCondition(product.condition);
      counts[kind] += 1;
      if (kind === "alreadyNumber") continue;
      if (kind === "needsReview") {
        needsReview.push({
          id: snap.id,
          sku: product.sku ?? null,
          name: product.name ?? null,
          condition: product.condition === undefined ? "(missing)" : product.condition,
          show: product.show ?? null,
          status: product.status ?? null,
          is_deleted: Boolean(product.is_deleted),
        });
        continue;
      }
      updates.push({ snap, data: { condition: value } });
      changes.push({ id: snap.id, sku: product.sku ?? null, from: product.condition, to: value });
    }

    return { updates, report: { counts, changes, needsReview } };
  },
};

if (require.main === module) {
  runBackfill(definition).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { definition };
