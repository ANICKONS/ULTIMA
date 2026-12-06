/**
 * Integration test: build a modpack translation pak with Divine and validate it.
 * Run: node Backend/tests/modpackPack.test.js   (skipped without tools/BG3/Divine)
 */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const DIVINE = path.join(REPO_ROOT, "tools", "BG3", "Divine", "Divine.exe");
const DivineCliUtils = require(path.join(__dirname, "../games/bg3/manager/bg3_utils/divineCliUtils"));
const { buildPack } = require(path.join(__dirname, "../games/bg3/modpack/packer"));
const { validatePack } = require(path.join(__dirname, "../games/bg3/modpack/packValidator"));

let pass = 0;
let fail = 0;
let skip = 0;
async function test(name, fn) {
  try {
    await fn();
    pass++;
    console.log("  \x1b[32m✓\x1b[0m", name);
  } catch (e) {
    fail++;
    console.error("  \x1b[31m✗\x1b[0m", name);
    console.error("    ", e.message);
  }
}
const codes = (list) => list.map((e) => e.code);

async function main() {
  console.log("\n\x1b[1mmodpack pack + validate\x1b[0m");
  if (process.platform !== "win32" || !fs.existsSync(DIVINE)) {
    skip++;
    console.log("  ∅ SKIP (Divine CLI not available)");
    return;
  }
  const divine = new DivineCliUtils(DIVINE);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ultima-modpack-test-"));
  const pack = { name: "TestPack_RU", folder: "TestPack_RU", uuid: "5b0c7a2e-9d41-4f3a-8e6b-2c1d0f9e8a77", author: "test", build: 3 };

  const H1 = "h00000001g0000g0000g0000g000000000001";
  const H2 = "h00000002g0000g0000g0000g000000000002";
  const H3 = "h00000003g0000g0000g0000g000000000003";
  const files = [
    {
      path: "Mods/Homebrew/Localization/Russian/Homebrew.loca",
      format: "loca",
      entries: [
        { uid: H1, version: "1", text: 'Наносит [1] и даёт <LSTag Tooltip="Advantage">преимущество</LSTag>.<br>Строка 2 & "кавычки"' },
        { uid: H2, version: "4", text: "Untranslated English" },
      ],
    },
    { path: "Localization/Russian/KvCampEvents.xml", format: "xml", entries: [{ uid: H3, version: "2", text: "Длинный меч" }] },
  ];
  const sources = {
    [H1]: 'Deals [1] and grants <LSTag Tooltip="Advantage">Advantage</LSTag>.<br>Line 2 & "quotes"',
    [H2]: "Untranslated English",
    [H3]: "Longsword",
  };
  const expectedFiles = new Map(files.map((f) => [f.path, new Map(f.entries.map((e) => [e.uid, { text: e.text, source: sources[e.uid] }]))]));
  const index = {
    locaPaths: {
      "mods/homebrew/localization/english/homebrew.loca": "Homebrew / Homebrew.pak",
      "localization/english/kvcampevents.xml": "Camp / KvCampEvents.pak",
    },
    folders: {},
    uuids: {},
  };
  const run = (overrides = {}) => validatePack({ divine, pakPath: built.pakPath, packFolder: pack.folder, languageFolder: "Russian", expectedFiles, index, vanillaLocaPaths: ["Localization/Russian/russian.loca"], ...overrides });

  let built;
  try {
    built = await buildPack({ divine, outDir: root, pack, files });

    await test("pak and zip are written with the mirrored files", () => {
      assert.ok(fs.existsSync(built.pakPath));
      assert.ok(fs.existsSync(built.zipPath));
      assert.deepEqual([...built.files].sort(), files.map((f) => f.path).sort());
    });

    await test("clean pack passes validation and every string round-trips", async () => {
      const r = await run();
      assert.deepEqual(r.errors, []);
      assert.equal(r.stats.strings, 3);
      assert.equal(r.stats.missing + r.stats.mismatched, 0);
    });

    await test("a translation without its English source file is reported", async () => {
      const r = await run({ index: { ...index, locaPaths: { "localization/english/kvcampevents.xml": "Camp / KvCampEvents.pak" } } });
      assert.ok(codes(r.errors).includes("no_source"));
    });

    await test("a path already shipped by another pak is reported", async () => {
      const r = await run({ index: { ...index, locaPaths: { ...index.locaPaths, "localization/russian/kvcampevents.xml": "Camp / KvCampEvents.pak" } } });
      assert.ok(codes(r.errors).includes("collides_mod"));
    });

    await test("a path equal to the game's language pack file is reported", async () => {
      const r = await run({ vanillaLocaPaths: ["Localization/Russian/KvCampEvents.xml"] });
      assert.ok(codes(r.errors).includes("collides_vanilla"));
    });

    await test("UUID and folder already used by another mod are reported", async () => {
      const r = await run({ index: { ...index, folders: { testpack_ru: "X / x.pak" }, uuids: { [pack.uuid]: "Y / y.pak" } } });
      assert.ok(codes(r.errors).includes("meta_uuid_taken"));
      assert.ok(codes(r.errors).includes("meta_folder_taken"));
    });

    await test("a string lost or altered in the pak fails the round-trip", async () => {
      const tampered = new Map([...expectedFiles].map(([k, v]) => [k, new Map(v)]));
      tampered.get(files[0].path).set(H2, { text: "Другой текст", source: "Untranslated English" });
      tampered.get(files[1].path).set("h00000009g0000g0000g0000g000000000009", { text: "Нет в паке", source: "Missing" });
      const r = await run({ expectedFiles: tampered });
      assert.ok(codes(r.errors).includes("roundtrip"));
      assert.equal(r.stats.missing, 1);
      assert.equal(r.stats.mismatched, 1);
    });
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main()
  .catch((e) => { fail++; console.error(e); })
  .finally(() => {
    console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped`);
    process.exit(fail > 0 ? 1 : 0);
  });
