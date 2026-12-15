import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolveAndroidTarget } from "./android-preview-config.mjs";

// Capacitor's remote development mode serves errorPath locally, but not its
// sibling CSS/JS requests. Keep the error document self-contained and hash-bound.
const hash = (value) => createHash("sha256").update(value).digest("base64");
const brand = JSON.parse(readFileSync("src/brand/brand-tokens.json", "utf8"));
const liveBeta = process.env.CAPACITOR_LIVE_BETA === "true";
const fantasy = true;
const logo = `data:image/png;base64,${readFileSync("public/brand/docked/icons/docked-icon-512.png").toString("base64")}`;
function shellStyle() {
  const variables = Object.entries(brand.colors)
    .map(([name, value]) => `--brand-${name}:${value}`)
    .join(";");
  // HTML parsing normalises CRLF to LF before CSP evaluates inline hashes.
  // Emit and hash the same canonical bytes on Windows and Unix.
  return `:root{${variables};--brand-font:${brand.fontFamily}}\n${readFileSync("mobile/www/shell.css", "utf8").replace(/\r\n?/g, "\n").trim()}`;
}
function brandShell(template) {
  if (liveBeta)
    template = template
      .replaceAll("Dynasty Deck Preview", "Dynasty Deck Beta")
      .replaceAll("test-credit balances", "gameplay points")
      .replaceAll("test-credit balance", "gameplay points")
      .replaceAll("Test credits only.", "Invited beta. No cash value.");
  return template
    .replaceAll("{{NAVY}}", brand.colors.navy)
    .replaceAll("{{LOGO}}", logo)
    .replaceAll(
      "{{TAGLINE}}",
      fantasy ? "COLLECT. BUILD. COMPETE." : brand.tagline,
    );
}
export function renderPublicOfflineShell() {
  return brandShell(readFileSync("mobile/pwa-offline.template.html", "utf8"))
    .replace("{{STYLE}}", shellStyle())
    .replace(/\r\n?/g, "\n");
}
export function renderOfflineShell(target) {
  // The public Android package uses the same generic reconnect screen as iOS.
  // Keep preview and billing test labels on all non-customer Android variants.
  const customerShell = target.platform === "ios" ||
    (target.platform === "android" && target.mode === "store-internal" &&
      process.env.DOCKED_CUSTOMER_SHELL === "true");
  const style = shellStyle();
  const script = readFileSync("mobile/www/offline.js", "utf8")
    .replace(/\r\n?/g, "\n")
    .trim()
    .replace("__DOCKED_RETRY_URL__", JSON.stringify(target.entryUrl))
    .replace(
      "__DOCKED_RETRY_STATUS__",
      JSON.stringify(
        customerShell
          ? "Opening Dynasty Deck…"
          : "Opening Dynasty Deck Preview…",
      ),
    );
  const csp = `default-src 'none'; img-src data:; style-src 'sha256-${hash(style)}'; script-src 'sha256-${hash(script)}'; base-uri 'none'; form-action 'none'`;
  const template =
    customerShell
      ? "ios/App/StoreOffline.template.html"
      : "mobile/offline.template.html";
  return brandShell(readFileSync(template, "utf8"))
    .replace("{{CSP}}", csp)
    .replace("{{STYLE}}", style)
    .replace("{{SCRIPT}}", script)
    .replace(
      "{{RETRY_LABEL}}",
      target.mode === "local"
        ? "Retry local preview"
        : target.mode === "beta"
          ? "Retry Dynasty Deck Beta"
          : "Retry Dynasty Deck Preview",
    )
    .replace("{{RETRY_DISABLED}}", target.entryUrl ? "" : "disabled")
    .replace(
      "{{CONNECTION_MESSAGE}}",
      target.entryUrl
        ? "Check your Wi-Fi or mobile data connection, then try again."
        : "This developer build has no configured preview connection.",
    );
}
export function buildMobileShell(target = resolveAndroidTarget()) {
  mkdirSync(target.webDir, { recursive: true });
  const html = renderOfflineShell(target);
  writeFileSync(`${target.webDir}/offline.html`, html);
  writeFileSync(
    `${target.webDir}/index.html`,
    ["hosted", "beta", "store-internal"].includes(target.mode)
      ? html
      : brandShell(readFileSync("mobile/www/index.html", "utf8")),
  );
  writeFileSync(`${target.webDir}/shell.css`, shellStyle());
  if (target.manifest && target.platform !== "ios")
    writeFileSync(
      `${target.webDir}/preview-environment.json`,
      JSON.stringify(target.manifest, null, 2) + "\n",
    );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  buildMobileShell();
