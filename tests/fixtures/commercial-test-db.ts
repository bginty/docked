import { multiSportDatabase } from "./multi-sport-db";

// Scope the native connection to the three tests requiring independent sessions.
// Retain compatibility with scripts/commercial-local-postgres.mjs.
export const commercialTestUrl =
  process.env.COMMERCIAL_GAMEPLAY_TEST_DB || process.env.AUSTRALIAN_SALARY_TEST_DB;

export function commercialTestDatabase(includeMigration?: (file: string) => boolean) {
  if (!commercialTestUrl)
    throw Error("Run node tests/fixtures/native-db-suite.mjs for a disposable PostgreSQL database");
  // Validate before URL parsing or connection. Never print credentials on failure.
  const match = /^postgres:\/\/[^@/?#\s]+@127\.0\.0\.1:([1-9]\d{0,4})\/docked_free_play_test_\d+$/.exec(commercialTestUrl);
  if (!match || Number(match[1]) > 65535)
    throw Error("Disposable loopback database required");
  return multiSportDatabase(
    undefined, false, undefined, false, false, includeMigration, commercialTestUrl,
  );
}
