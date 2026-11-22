(async () => {
  if (location.origin !== "https://docked.com.au") throw Error("Open your signed-in Docked tab first");
  const results = [];
  const deployment = "dpl_ELnvGUgg573qBEr7zMf9ckyd99Cb";
  for (const [feature, path] of [
    ["Lounge", "/api/locker-room?channel=main"],
    ["Play Field", "/api/personal-team?sport=afl&mode=SALARY_CAP"]
  ]) {
    const response = await fetch(path, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "x-deployment-id": deployment }
    });
    const value = response.ok ? await response.json() : null;
    const valid = feature === "Lounge" ? Array.isArray(value?.messages) : Array.isArray(value?.selections);
    results.push({feature, status: response.status, valid, request: response.headers.get("x-vercel-id")});
  }
  console.log("DOCKED_MEMBER_READ", JSON.stringify(results));
})().catch(() => console.log("DOCKED_MEMBER_READ could not finish"));
