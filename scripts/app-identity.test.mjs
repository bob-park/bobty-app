// Pins the names that must agree across config, scripts and lock files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { constants, inflateSync } from "node:zlib";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
const REPO = "bob-park/bobty-app";

test("app config carries the Bobty names", () => {
  assert.equal(conf.productName, "Bobty");
  assert.equal(conf.identifier, "com.bobpark.bobty");
  assert.equal(conf.app.windows.find((w) => w.label === "main").title, "Bobty");
  assert.equal(JSON.parse(read("package.json")).name, "bobty");
  assert.match(read("index.html"), /<title>Bobty<\/title>/);
});

test("crate name agrees with the version-bump script and Cargo.lock", () => {
  const toml = read("src-tauri/Cargo.toml");
  assert.match(toml, /\[package\]\nname = "bobty"\n/);
  assert.match(toml, /\[lib\]\nname = "bobty_lib"\n/);
  assert.match(read("bump-version-up.sh"), /^CRATE_NAME="bobty"$/m);
  assert.match(read("src-tauri/Cargo.lock"), /^name = "bobty"$/m);
});

test("updater public key matches the committed key file", () => {
  const { pubkey } = conf.plugins.updater;
  assert.equal(pubkey, read("src-tauri/updater.key.pub").trim());
  assert.match(Buffer.from(pubkey, "base64").toString(), /minisign public key/);
});

test("updater endpoint and release scripts use the same repository", () => {
  assert.deepEqual(conf.plugins.updater.endpoints, [`https://github.com/${REPO}/releases/latest/download/latest.json`]);
  for (const f of ["scripts/release-macos.sh", "scripts/release-windows.ps1", "scripts/latest-json.mjs"]) {
    assert.match(read(f), new RegExp(`repo\\s*=\\s*"${REPO}"`, "i"), f);
  }
});

test("release scripts look for bundles named after productName", () => {
  const mac = read("scripts/release-macos.sh");
  assert.ok(mac.includes(`/dmg/${conf.productName}_\${VERSION}_aarch64.dmg`));
  assert.ok(mac.includes(`/macos/${conf.productName}.app.tar.gz"`));
  assert.ok(mac.includes(`/macos/${conf.productName}.app.tar.gz.sig"`));
  assert.ok(read("scripts/release-windows.ps1").includes(`/nsis/${conf.productName}_\${version}_x64-setup.exe`));
});

test("no template names are left", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" })
    .split("\0")
    .filter((f) => f && !f.startsWith("docs/superpowers/") && f !== "scripts/app-identity.test.mjs")
    .filter((f) => !/\.(png|ico|icns)$/.test(f));
  const stale = /template[-_]rust[-_]app|com\.bobpark\.app|\bApp_|\bApp\.app|"App /;
  assert.deepEqual(files.filter((f) => stale.test(read(f))), []);
});

test("icons use the prompt B mark and the tray image is a transparent template", () => {
  const mark = "M344 272V752M344 272H480L640 392L480 512H344M480 512L680 632L480 752H344";
  assert.ok(read("app-icon.svg").includes(mark));
  assert.ok(read("src-tauri/icons/tray.svg").includes(mark));
  assert.ok(!read("src-tauri/icons/tray.svg").includes("<rect"));
  const png = readFileSync(new URL("../src-tauri/icons/tray.png", import.meta.url));
  assert.equal(png.readUInt32BE(16), 44); // width
  assert.equal(png.readUInt32BE(20), 44); // height
  assert.equal(png[25], 6); // colour type RGBA
  // First pixel of the first row: its PNG filter neighbours are all zero, so the raw bytes are the pixel.
  const at = png.indexOf("IDAT");
  const idat = png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4));
  const raw = inflateSync(idat, { finishFlush: constants.Z_SYNC_FLUSH });
  assert.equal(raw[4], 0, "top-left corner must be transparent");
});

test("the project is licensed under Apache 2.0", () => {
  assert.match(read("LICENSE"), /Apache License\s+Version 2\.0, January 2004/);
  assert.match(read("LICENSE"), /END OF TERMS AND CONDITIONS/);
  assert.equal(JSON.parse(read("package.json")).license, "Apache-2.0");
  assert.match(read("src-tauri/Cargo.toml"), /^license = "Apache-2\.0"$/m);
});

test("both platforms load the updater key from the bobty items", () => {
  assert.match(read("scripts/load-updater-key-macos.sh"), /^APP_NAME=bobty\b/m);
  assert.match(read("scripts/load-updater-key-windows.ps1"), /^\$AppName = "bobty"/m);
});

test("git ignores an updater private key left next to the public key", () => {
  // check-ignore exits non-zero (and throws here) when the path is not ignored.
  execFileSync("git", ["check-ignore", "-q", "src-tauri/updater.key"], { cwd: ROOT });
});
