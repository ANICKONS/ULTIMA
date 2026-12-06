/**
 * Regression test: a single-mod translation pak must mirror the original
 * localization file — same folder, same file name, language folder swapped.
 * Run: node Backend/tests/bg3TranslationLayout.test.js
 *
 * Verified in game (Patch 8, Russian client): BG3 uses a translation only at
 * that exact mirrored path. Files with other names (e.g. the former
 * `Localization/Russian/russian.loca`) or in other folders load, but the mod's
 * English entries keep winning.
 *
 * Needs the bundled Divine CLI (tools/BG3/Divine) and the .NET runtime; the
 * integration part is skipped when Divine is not available.
 */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const AdmZip = require("adm-zip");

const REPO_ROOT = path.join(__dirname, "..", "..");
const DIVINE = path.join(REPO_ROOT, "tools", "BG3", "Divine", "Divine.exe");
const { mirrorLocalizationPath, findSourceTwins, languageOf } = require(path.join(__dirname, "../games/bg3/manager/bg3_utils/localizationLayout"));
const { parseLocaXml } = require(path.join(__dirname, "../games/bg3/modpack/locaXml"));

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

function divine(args) {
  return execFileSync(DIVINE, ["-g", "bg3", ...args], { cwd: path.dirname(DIVINE), encoding: "utf8", windowsHide: true });
}

function metaLsx(name, uuid) {
  return `<?xml version="1.0" encoding="utf-8"?>
<save>
  <version major="4" minor="8" revision="0" build="500" />
  <region id="Config">
    <node id="root">
      <children>
        <node id="Dependencies" />
        <node id="ModuleInfo">
          <attribute id="Author" type="LSString" value="test" />
          <attribute id="Description" type="LSString" value="" />
          <attribute id="Folder" type="LSString" value="${name}" />
          <attribute id="MD5" type="LSString" value="" />
          <attribute id="Name" type="LSString" value="${name}" />
          <attribute id="PublishHandle" type="uint64" value="0" />
          <attribute id="UUID" type="FixedString" value="${uuid}" />
          <attribute id="Version64" type="int64" value="36028797018963968" />
        </node>
      </children>
    </node>
  </region>
</save>`;
}

function locaXml(handle, text) {
  return `<?xml version="1.0" encoding="utf-8"?>\n<contentList>\n  <content contentuid="${handle}" version="2">${text}</content>\n</contentList>\n`;
}

/**
 * Build a source mod pak. `files` maps a pak-relative localization path to
 * 'loca' (binary) or 'xml' (text form shipped as-is).
 */
function makeFakeMod(root, name, uuid, handle, text, files) {
  const src = path.join(root, `${name}_src`);
  fs.mkdirSync(path.join(src, "Mods", name), { recursive: true });
  fs.writeFileSync(path.join(src, "Mods", name, "meta.lsx"), metaLsx(name, uuid), "utf8");
  for (const [rel, kind] of Object.entries(files)) {
    const out = path.join(src, ...rel.split("/"));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    if (kind === "xml") fs.writeFileSync(out, locaXml(handle, text), "utf8");
    else {
      const xml = path.join(root, `${name}_${path.basename(rel)}.xml`);
      fs.writeFileSync(xml, locaXml(handle, text), "utf8");
      divine(["-a", "convert-loca", "-s", xml, "-d", out]);
    }
  }
  const pak = path.join(root, `${name}.pak`);
  divine(["-a", "create-package", "-s", src, "-d", pak]);
  return pak;
}

/** Localization entries inside the translation zip's pak, with their parsed text. */
function readTranslationZip(zipPath, root) {
  const zip = new AdmZip(zipPath);
  const pakEntry = zip.getEntries().find((e) => e.entryName.toLowerCase().endsWith(".pak"));
  assert.ok(pakEntry, "translation zip has no .pak");
  const out = path.join(root, `${path.basename(zipPath, ".zip")}_x`);
  zip.extractEntryTo(pakEntry, out, false, true);
  const pak = path.join(out, pakEntry.name);
  const files = divine(["-a", "list-package", "-s", pak]).split(/\r?\n/).map((l) => l.split("\t")[0])
    .filter((p) => /(^|\/)Localization\//i.test(p) && /\.(loca|xml)$/i.test(p));
  const dir = path.join(out, "content");
  divine(["-a", "extract-package", "-s", pak, "-d", dir]);
  const text = {};
  for (const p of files) {
    const f = path.join(dir, ...p.split("/"));
    let xml;
    if (/\.loca$/i.test(p)) { divine(["-a", "convert-loca", "-s", f, "-d", `${f}.xml`]); xml = fs.readFileSync(`${f}.xml`, "utf8"); }
    else xml = fs.readFileSync(f, "utf8");
    text[p] = parseLocaXml(xml);
  }
  return { files, text };
}

async function main() {
  console.log("\n\x1b[1mlocalizationLayout helpers\x1b[0m");
  await test("mirror swaps only the language folder", () => {
    assert.equal(mirrorLocalizationPath("Mods/Homebrew/Localization/English/Homebrew.loca", "Russian"), "Mods/Homebrew/Localization/Russian/Homebrew.loca");
    assert.equal(mirrorLocalizationPath("Localization/English/KvCampEvents.loca", "Russian"), "Localization/Russian/KvCampEvents.loca");
    assert.equal(mirrorLocalizationPath("Mods/X/Localization/English/english.xml", "German"), "Mods/X/Localization/German/english.xml");
    assert.equal(languageOf("Mods/X/Localization/English/a.xml"), "English");
  });
  await test("twins share folder and base name only", () => {
    const pak = ["Mods/G/Localization/English/G.loca", "Mods/G/Localization/English/G.xml", "Mods/G/Localization/English/Other.xml", "Mods/G/Localization/English/Sub/G.xml", "Localization/English/G.loca"];
    assert.deepEqual(findSourceTwins("Mods/G/Localization/English/G.loca", pak), ["Mods/G/Localization/English/G.xml"]);
  });

  console.log("\n\x1b[1mBG3 translation pak — mirrored layout (Divine)\x1b[0m");
  if (process.platform !== "win32" || !fs.existsSync(DIVINE)) {
    skip++;
    console.log("  ∅ SKIP (Divine CLI not available)");
    return;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ultima-layout-"));
  const bg3Manager = require(path.join(__dirname, "../games/bg3/manager/bg3Manager"));
  bg3Manager.initialize(path.join(root, "userData"), REPO_ROOT);

  const cases = [
    {
      name: "AlphaMod", uuid: "11111111-1111-1111-1111-111111111111", handle: "h11111111g1111g1111g1111g111111111111",
      files: { "Localization/English/AlphaMod.loca": "loca" },
      expect: ["Localization/Russian/AlphaMod.loca"],
    },
    {
      name: "BetaMod", uuid: "22222222-2222-2222-2222-222222222222", handle: "h22222222g2222g2222g2222g222222222222",
      files: { "Mods/BetaMod/Localization/English/english.xml": "xml" },
      expect: ["Mods/BetaMod/Localization/Russian/english.xml"],
    },
    {
      name: "GammaMod", uuid: "33333333-3333-3333-3333-333333333333", handle: "h33333333g3333g3333g3333g333333333333",
      files: { "Mods/GammaMod/Localization/English/Gamma.loca": "loca", "Mods/GammaMod/Localization/English/Gamma.xml": "xml" },
      expect: ["Mods/GammaMod/Localization/Russian/Gamma.loca", "Mods/GammaMod/Localization/Russian/Gamma.xml"],
    },
  ];

  try {
    for (const c of cases) {
      const pak = makeFakeMod(root, c.name, c.uuid, c.handle, `${c.name} text`, c.files);
      const zipPath = path.join(root, `${c.name}_RU.zip`);
      const loaded = await bg3Manager.unpackAndLoadStrings(pak, { freshSessionWorkspace: true });
      await bg3Manager.saveAndRepack({ ...loaded.strings, [c.handle]: `Перевод ${c.name}` }, zipPath, "ru");
      const out = readTranslationZip(zipPath, root);

      await test(`${c.name}: translation mirrors ${Object.keys(c.files).join(" + ")}`, () => {
        assert.deepEqual([...out.files].sort(), [...c.expect].sort());
      });
      await test(`${c.name}: mirrored file(s) carry the translated text and the original version`, () => {
        for (const p of c.expect) {
          const entry = out.text[p].find((e) => e.uid === c.handle);
          assert.ok(entry, `${p} lacks ${c.handle}`);
          assert.equal(entry.text, `Перевод ${c.name}`);
          assert.equal(entry.version, "2");
        }
      });
      await test(`${c.name}: never ships the game's own Localization/Russian/russian.loca`, () => {
        assert.ok(!out.files.some((p) => p.toLowerCase() === "localization/russian/russian.loca"));
      });
    }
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
