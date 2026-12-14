import { readFile } from "node:fs/promises";
import path from "node:path";
import { dynastyDeckPreview, productName } from "../brand/customer-brand";
import { fantasyAssets } from "../brand/fantasy-assets";

export const alt = `${productName} fantasy cards`;
export const size = dynastyDeckPreview
  ? { width: 512, height: 512 }
  : { width: 1200, height: 630 };
export const contentType = dynastyDeckPreview ? "image/png" : "image/jpeg";

export default async function Image() {
  const image = await readFile(
    path.join(process.cwd(), "public", fantasyAssets.social),
  );
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": contentType },
  });
}
