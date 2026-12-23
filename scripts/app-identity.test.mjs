// Pins the names that must agree across config, scripts and lock files.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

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
