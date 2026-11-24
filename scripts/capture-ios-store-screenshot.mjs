import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdtempSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const usage = "node scripts/capture-ios-store-screenshot.mjs <booted-simulator-UDID> <iphone-medium|iphone-large|ipad-13> <screen-name>";
const displaySizes = {
  "iphone-medium": ["1179x2556", "1206x2622"],
  "iphone-large": ["1260x2736", "1290x2796", "1320x2868"],
  "ipad-13": ["2048x2732", "2064x2752"],
};
const [udid, display, name] = process.argv.slice(2);
if (udid === "--help") {
  console.log(usage);
  process.exit(0);
}
if (process.argv.length !== 5 || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(udid) ||
    !Object.hasOwn(displaySizes, display) || !/^[a-z][a-z0-9-]{0,39}$/.test(name)) {
  console.error(usage);
  process.exit(2);
}
if (process.platform !== "darwin" || !stdin.isTTY || !stdout.isTTY) {
  throw new Error("Capture requires an attended Mac with Xcode Simulator.");
}
const run = (file, args) => execFileSync(file, args, { encoding: "utf8" }).trim();
const sim = (...args) => run("xcrun", ["simctl", ...args]);
const devices = JSON.parse(sim("list", "devices", "booted", "--json")).devices;
const device = Object.values(devices).flat().find((d) => d.udid.toLowerCase() === udid.toLowerCase());
if (!device || !device.name.startsWith(display === "ipad-13" ? "iPad" : "iPhone")) {
  throw new Error("Boot an iOS simulator of the selected display family first.");
}
const bundleId = "au.com.docked.app";
const app = sim("get_app_container", udid, bundleId, "app");
const build = run("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleVersion", join(app, "Info.plist")]);
sim("launch", udid, bundleId);
console.log(`Docked build ${build} on ${device.name}. In Simulator, navigate to the intended screen with the authorised demonstration account. Check visible messages, display names, notifications and card data for publication rights.`);
const prompt = createInterface({ input: stdin, output: stdout });
let answer;
try {
  answer = await prompt.question("Type CAPTURE once the screen is ready, or press Return to cancel: ");
} finally {
  prompt.close();
}
if (answer !== "CAPTURE") process.exit(0);
const directory = mkdtempSync(join(tmpdir(), "docked-app-store-capture-"));
const file = join(directory, `${display}-${name}.jpg`);
try {
  sim("io", udid, "screenshot", "--type=jpeg", file);
  chmodSync(file, 0o600);
  const props = run("sips", ["-g", "pixelWidth", "-g", "pixelHeight", "-g", "hasAlpha", file]);
  const width = Number(/pixelWidth:\s*(\d+)/.exec(props)?.[1]);
  const height = Number(/pixelHeight:\s*(\d+)/.exec(props)?.[1]);
  const normalized = [width, height].sort((a, b) => a - b).join("x");
  if (!displaySizes[display].includes(normalized) || !/hasAlpha:\s*no\b/i.test(props)) {
    throw new Error(`Captured ${width}×${height}. Check the display selection, full simulator resolution and opaque output.`);
  }
  const digest = createHash("sha256").update(readFileSync(file)).digest("hex");
  console.log(JSON.stringify({ file, build, display, width, height, sha256: digest }, null, 2));
} catch (error) {
  try { unlinkSync(file); } catch (cleanupError) { if (cleanupError.code !== "ENOENT") throw cleanupError; }
  throw error;
}
