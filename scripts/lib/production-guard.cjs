const DEVELOPMENT_DATABASE_ID = "ratchaburi-camera-dev";

// Refuses any target that is not the development database unless --allow-production is
// passed. The database id is checked as well as APP_ENV because the env file, not
// APP_ENV, decides where a script connects.
function assertDevelopmentTarget({ script, databaseId, argv = process.argv.slice(2), env = process.env }) {
  if (argv.includes("--allow-production")) return;

  const appEnv = env.APP_ENV || env.NODE_ENV || "development";
  if (appEnv !== "production" && databaseId === DEVELOPMENT_DATABASE_ID) return;

  throw new Error(
    `${script} blocks production by default (APP_ENV=${appEnv}, database=${databaseId}). `
    + "Use APP_ENV=development, or pass --allow-production explicitly."
  );
}

module.exports = { DEVELOPMENT_DATABASE_ID, assertDevelopmentTarget };
