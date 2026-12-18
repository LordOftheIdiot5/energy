// Operator bridge: store one raw fuel source file in the private archive bucket for the Market Data Worker's
// /import/fuel route, which only accepts batches whose raw file is present with a matching sha256.
// Create-only (If-None-Match: *); an existing object must hold identical bytes. Full byte readback.
// Usage: node scripts/r2_fuel_archive.cjs <FR-GOV|EU-WOB> <file>   (needs wrangler@4.164.0 on NODE_PATH)
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const BUCKET = "stockwatch-private-market-history";
const SOURCES = new Set(["FR-GOV", "EU-WOB"]);

async function main() {
  const [source, file] = process.argv.slice(2);
  if (!SOURCES.has(source) || !file) throw Error("usage: <FR-GOV|EU-WOB> <file>");
  const bytes = fs.readFileSync(file);
  if (bytes.length < 1 || bytes.length > 64 * 1024 * 1024) throw Error("file size");
  const sha256 = crypto.createHash("sha256").update(bytes).digest("hex");
  const key = "energy/fuel/" + source + "/" + sha256;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nordl-fuel-r2-"));
  const config = path.join(dir, "wrangler.json");
  fs.writeFileSync(config, JSON.stringify({name: "nordl-fuel-archive-local", compatibility_date: "2026-12-17",
    workers_dev: false, preview_urls: false,
    r2_buckets: [{binding: "ARCHIVE", bucket_name: BUCKET, remote: true}]}));
  const {getPlatformProxy} = require("wrangler");
  const proxy = await getPlatformProxy({configPath: config, persist: false, remoteBindings: true});
  try {
    const put = await proxy.env.ARCHIVE.put(key, bytes, {onlyIf: new Headers({"If-None-Match": "*"}), sha256,
      customMetadata: {sha256, source}, httpMetadata: {contentType: "application/octet-stream"}});
    const obj = await proxy.env.ARCHIVE.get(key);
    if (!obj) throw Error("readback missing");
    const back = Buffer.from(await obj.arrayBuffer());
    if (!back.equals(bytes) || obj.customMetadata?.sha256 !== sha256) throw Error("readback mismatch at " + key);
    console.log("R2 " + JSON.stringify({key, sha256, bytes: bytes.length, status: put === null ? "already_present" : "created"}));
  } finally {
    await proxy.dispose();
    fs.rmSync(dir, {recursive: true, force: true});
  }
}

main().catch(err => { console.error("R2 archive failed:", err.message); process.exit(1); });
