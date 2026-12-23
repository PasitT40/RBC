// Rebuilds products.search_text and search_keywords with the current search rules.
// Run without options for a dry run; see lib/backfill.cjs for the rest.
const { runBackfill } = require("./lib/backfill.cjs");
const { buildProductSearchKeywords, buildProductSearchText } = require("./lib/product-search.cjs");
const { isDeepStrictEqual } = require("util");

const MAX_LISTED_CHANGES = 50;

const definition = {
  kind: "product-search",
  fields: ["search_text", "search_keywords"],
  plan(snapshots) {
    const updates = snapshots
      .map((snap) => {
        const product = snap.data();
        return {
          snap,
          data: {
            search_text: buildProductSearchText(product),
            search_keywords: buildProductSearchKeywords(product),
          },
        };
      })
      .filter(({ snap, data }) => {
        const { search_text, search_keywords } = snap.data();
        return !isDeepStrictEqual({ search_text, search_keywords }, data);
      });

    return {
      updates,
      report: {
        changes: updates.slice(0, MAX_LISTED_CHANGES).map(({ snap, data }) => ({
          id: snap.id,
          from: snap.data().search_text ?? null,
          to: data.search_text,
          keyword_count: data.search_keywords.length,
        })),
        changes_truncated: updates.length > MAX_LISTED_CHANGES,
      },
    };
  },
};

if (require.main === module) {
  runBackfill(definition).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = { definition };
