import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const state = process.argv[2];
if (!state) {
  console.error("Usage: node scripts/interpolate-frames.js <state-name>");
  process.exit(1);
}

const root = path.resolve("src/assets/clawd", state);
const files = (await fs.readdir(root))
  .filter((file) => file.toLowerCase().endsWith(".png"))
  .sort();

if (files.length < 2) {
  console.error(`Need at least 2 PNG keyframes in ${root}`);
  process.exit(1);
}

const targetFrames = state === "walking" ? 16 : 30;
const keyframes = files.map((file) => path.join(root, file));

for (let i = 0; i < targetFrames; i += 1) {
  const t = i / Math.max(1, targetFrames - 1);
  const scaled = t * (keyframes.length - 1);
  const a = Math.floor(scaled);
  const b = Math.min(keyframes.length - 1, a + 1);
  const blend = scaled - a;
  const base = sharp(keyframes[a]).ensureAlpha().resize(256, 256);
  const over = await sharp(keyframes[b]).ensureAlpha().resize(256, 256).composite([
    { input: Buffer.from([255]), raw: { width: 1, height: 1, channels: 1 }, tile: true, blend: "dest-in", opacity: blend }
  ]).png().toBuffer();
  const out = await base.composite([{ input: over, blend: "over" }]).webp({ quality: 90 }).toBuffer();
  const name = `frame_${String(i + 1).padStart(3, "0")}.webp`;
  await fs.writeFile(path.join(root, name), out);
  console.log(`wrote ${name}`);
}