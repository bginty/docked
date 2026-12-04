import sharp from "sharp";

export async function withdrawalImage(file: File) {
  if (file.size < 16 || file.size > 3_600_000) throw Error("image");
  const data = Buffer.from(await file.arrayBuffer());
  const jpeg = data.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const png = data
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!jpeg && !png) throw Error("image");
  const input = sharp(data, {
    limitInputPixels: 32_000_000,
    failOn: "warning",
  });
  const meta = await input.metadata();
  if (
    meta.format !== (jpeg ? "jpeg" : "png") ||
    (meta.pages ?? 1) !== 1 ||
    Math.min(meta.width ?? 0, meta.height ?? 0) < 240
  )
    throw Error("image");
  const safe = await input
    .rotate()
    .flatten({ background: "#fff" })
    .resize({
      width: 2200,
      height: 2200,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 82 })
    .toBuffer();
  if (safe.length > 1_650_000) throw Error("image");
  return safe;
}
