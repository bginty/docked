import assert from "node:assert/strict";
import test from "node:test";
import { appleInstallEnvironmentRequest } from "../../src/server/apple-install-environment";

const url = "https://docked.com.au/api/store/apple/app-receipt";
const bundle = "au.com.docked.app";
const makeRequest = (
  extra = {},
  body = JSON.stringify({ receiptData: "QUJDRA==" }),
) =>
  new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extra },
    body,
  });
const base = { appId: 123456, admit: async () => true };
const genuine = {
  status: 0,
  environment: "Production",
  receipt: { bundle_id: bundle, app_item_id: 123456 },
};

test("an empty purchase history can identify an iOS 15 Production installation", async () => {
  const response = await appleInstallEnvironmentRequest(makeRequest(), {
    ...base,
    read: async (environment, receipt) => {
      assert.equal(environment, "Production");
      assert.equal(receipt, "QUJDRA==");
      return genuine;
    },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    environment: "Production",
    bundleId: bundle,
  });
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
});

test("Apple chooses the sandbox endpoint and the second answer must verify", async () => {
  const calls: string[] = [];
  const response = await appleInstallEnvironmentRequest(makeRequest(), {
    ...base,
    read: async (environment) => {
      calls.push(environment);
      return environment === "Production"
        ? { status: 21007 }
        : { status: 0, environment: "Sandbox", receipt: { bundle_id: bundle } };
    },
  });
  assert.deepEqual(calls, ["Production", "Sandbox"]);
  assert.deepEqual(await response.json(), {
    environment: "Sandbox",
    bundleId: bundle,
  });
  const rejected = await appleInstallEnvironmentRequest(makeRequest(), {
    ...base,
    read: async (environment) =>
      environment === "Production" ? { status: 21007 } : { status: 21003 },
  });
  assert.equal(rejected.status, 403);
});

test("a mismatched application or store environment cannot select a backend", async () => {
  for (const evidence of [
    { ...genuine, environment: "Sandbox" },
    { ...genuine, receipt: { bundle_id: "other", app_item_id: 123456 } },
    { ...genuine, receipt: { bundle_id: bundle, app_item_id: 999 } },
  ])
    assert.equal(
      (
        await appleInstallEnvironmentRequest(makeRequest(), {
          ...base,
          read: async () => evidence,
        })
      ).status,
      403,
    );
});

test("credentialed browser requests, invalid inputs and exhausted limits never reach Apple", async () => {
  let reads = 0;
  const deps = {
    ...base,
    read: async () => {
      reads++;
      return genuine;
    },
  };
  for (const header of [
    { Cookie: "session=fixture" },
    { Authorization: "fixture" },
    { Origin: "https://docked.com.au" },
  ])
    assert.equal(
      (await appleInstallEnvironmentRequest(makeRequest(header), deps)).status,
      403,
    );
  assert.equal(
    (
      await appleInstallEnvironmentRequest(
        makeRequest({}, '{"receiptData":"bad canonical base64"}'),
        deps,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await appleInstallEnvironmentRequest(makeRequest(), {
        ...deps,
        admit: async () => false,
      })
    ).status,
    429,
  );
  assert.equal(reads, 0);
});

test("provider or admission outages leave the installation unclassified", async () => {
  for (const read of [
    async () => ({ status: 21005 }),
    async () => {
      throw Error("provider unavailable");
    },
  ])
    assert.equal(
      (await appleInstallEnvironmentRequest(makeRequest(), { ...base, read }))
        .status,
      503,
    );
});
