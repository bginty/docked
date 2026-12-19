import { readFile, readdir } from "node:fs/promises";

// Seven prerequisites of 20261205035005 are absent from the web export.
// These are the original SQL blobs from 88408bdecb94c6f77d7608781a0f2dee0c684c67.
// They belong only to disposable test databases, never a deployment package.
const history = "tests/fixtures/historical-payout";
const migrations = "supabase/migrations";
const historicalFiles = readdir(history).then(
  (files) => new Set(files.filter((file) => file.endsWith(".sql"))),
);

export async function fixtureMigrations() {
  const current = await readdir(migrations);
  const historical = await historicalFiles;
  if (historical.size !== 7 || current.some((file) => historical.has(file)))
    throw Error("Reconcile historical payout fixtures with the migration chain");
  return [...current, ...historical];
}

export async function fixtureMigrationSql(file: string) {
  const directory = (await historicalFiles).has(file) ? history : migrations;
  return readFile(directory + "/" + file, "utf8");
}
