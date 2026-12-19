# Disposable database tests

Use a clean checkout with Node 22 and dependencies installed by `npm ci`. Run from the repository root without live environment files or database credentials. The full suite uses PGlite plus native PostgreSQL for credit receipts, marketplace concurrency and preserved collection access. The receipt test requires native PostgreSQL. A run with skipped native tests is incomplete.

## Reproduce locally

Use the project's pinned `embedded-postgres@17.10.0-beta.17` from a separate local installation. By default the runner looks in `tmp/free-play-postgres-runtime/node_modules/embedded-postgres`. To prepare a new installation under the ignored scratch directory, run `npm install --prefix tmp/free-play-postgres-runtime --save-exact embedded-postgres@17.10.0-beta.17`. For an existing trusted installation, set `DOCKED_LOCAL_PG_MODULE` to the package directory.

```powershell
$env:APP_ENV = 'preview'
$env:SITE_URL = 'http://localhost:3000'
$env:SENDING_ENABLED = 'false'
$env:NEXT_PUBLIC_CUSTOMER_BRAND = 'dynasty-deck'
node tests/fixtures/native-db-suite.mjs --focused-native
node tests/fixtures/native-db-suite.mjs
node tests/fixtures/native-db-suite.mjs --validate
```

The first command runs only the three native files. The second invokes `npm run db:test` and returns the test process exit code. The third runs the complete `npm run validate` chain, which stops on its first failing stage. Check the TAP totals for zero skipped, failed and cancelled tests before reporting a pass.

Each invocation creates three fresh clusters under `tmp/db-test-*` each with its own random SCRAM password and TCP listener bound to 127.0.0.1. Each cluster has an empty database named `docked_free_play_test_<digits>`. Separate clusters are necessary because PostgreSQL roles are cluster-wide and the real migrations intentionally reject pre-existing roles. Each native test creates a separate random database on its own cluster. The runner stops PostgreSQL on exit. The generated directory contains local test data and is excluded from source control. Keep it private and discard only the generated directory once PostgreSQL is stopped.

For three already provisioned disposable local clusters, `npm run db:test` can consume `COMMERCIAL_RECEIPTS_TEST_DB`, `COMMERCIAL_MARKET_TEST_DB` and `COMMERCIAL_COLLECTION_TEST_DB` directly. Use the same loopback host, a nonzero port, the same database naming convention and a disposable role able to create databases and roles. Leave `AUSTRALIAN_SALARY_TEST_DB` and `PREMIUM_MEMBER_TEST_DB` unset. Those legacy variables opt additional fixtures into native mode. Never point these tests at a persistent or shared service, including a forwarded connection. Do not store the generated URL in a file or log.

The full-schema tests read all checked-in SQL in order alongside seven historical prerequisites under `tests/fixtures/historical-payout`. These files match Git revision `88408bdecb94c6f77d7608781a0f2dee0c684c67`. Local fixtures provide hosted Auth and Realtime objects, a catalogue marker without a Vault key, and an inert cron job registry. They cannot deliver messages, read decrypted material or schedule external work. Keep these test assets outside deployment packages.
