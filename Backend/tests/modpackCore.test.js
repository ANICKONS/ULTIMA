/**
 * Unit tests for the modpack translation core (no Divine needed).
 * Run: node Backend/tests/modpackCore.test.js
 */
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const MP = path.join(__dirname, "../games/bg3/modpack");
const { parseLocaXml, buildLocaXml, sanitizeText } = require(path.join(MP, "locaXml"));
const { parseMetaLsx, parseModSettings, buildMetaLsx, encodeVersion64 } = require(path.join(MP, "metaLsx"));
const { checkTranslation, hasErrors } = require(path.join(MP, "checks"));
const { buildVanillaMemory, findTerms } = require(path.join(MP, "memory"));
const { readInstance, readProfile } = require(path.join(MP, "mo2"));
const { ModpackStore } = require(path.join(MP, "store"));

let pass = 0;
let fail = 0;
function test(name, fn) {
  try {
    fn();
    pass++;
    console.log("  \x1b[32m✓\x1b[0m", name);
  } catch (e) {
    fail++;
    console.error("  \x1b[31m✗\x1b[0m", name);
    console.error("    ", e.message);
  }
}
function section(name) {
  console.log(`\n\x1b[1m${name}\x1b[0m`);
}
const codes = (issues) => issues.map((i) => i.code).sort();

// ─── locaXml ────────────────────────────────────────────────────────────────
section("locaXml");
test("decodes LSTag markup and entities", () => {
  const xml = '<contentList><content contentuid="h1" version="3">Gain &lt;LSTag Tooltip="Bless"&gt;Bless&lt;/LSTag&gt; &amp; more&#x2014;</content></contentList>';
  const [e] = parseLocaXml(xml);
  assert.equal(e.uid, "h1");
  assert.equal(e.version, "3");
  assert.equal(e.text, 'Gain <LSTag Tooltip="Bless">Bless</LSTag> & more\u2014');
});
test("self-closing and empty content are kept as empty strings", () => {
  const xml = '<contentList><content contentuid="a" version="1"/><content contentuid="b" version="1"></content></contentList>';
  assert.deepEqual(parseLocaXml(xml).map((e) => [e.uid, e.text]), [["a", ""], ["b", ""]]);
});
test("round-trips text through build + parse", () => {
  const entries = [
    { uid: "h1", version: "2", text: 'Урон [1] <LSTag Type="Spell" Tooltip="Fireball">Огненный шар</LSTag><br>"кавычки" & <b>жирный</b>' },
    { uid: "h2", text: "" },
  ];
  const back = parseLocaXml(buildLocaXml(entries));
  assert.equal(back[0].text, entries[0].text);
  assert.equal(back[0].version, "2");
  assert.equal(back[1].text, "");
});
test("invalid XML characters are dropped by the writer", () => {
  const text = "a\u0001b\u0008c";
  assert.equal(parseLocaXml(buildLocaXml([{ uid: "x", text }]))[0].text, "abc");
  assert.equal(sanitizeText(text), "abc");
});
test("duplicate handle inside one file keeps the last value", () => {
  const xml = '<content contentuid="h" version="1">old</content><content contentuid="h" version="1">new</content>';
  assert.equal(parseLocaXml(xml)[0].text, "new");
});

// ─── metaLsx ────────────────────────────────────────────────────────────────
section("metaLsx");
test("buildMetaLsx is readable by parseMetaLsx", () => {
  const xml = buildMetaLsx({ name: "DIQ_RU", folder: "DIQ_RU", uuid: "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0", author: "A & B", version64: encodeVersion64(1, 0, 0, 7) });
  const meta = parseMetaLsx(xml);
  assert.equal(meta.folder, "DIQ_RU");
  assert.equal(meta.uuid, "0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0");
  assert.equal(meta.author, "A & B");
  assert.equal(meta.version64, "36028797018963975");
});
test("ModuleInfo attributes win over PublishVersion child", () => {
  const xml = '<node id="ModuleInfo"><attribute id="UUID" type="FixedString" value="u-1"/><attribute id="Version64" type="int64" value="5"/><children><node id="PublishVersion"><attribute id="Version64" type="int64" value="9"/></node></children></node>';
  assert.equal(parseMetaLsx(xml).version64, "5");
});
test("parseModSettings returns load order with lowercase UUIDs", () => {
  const xml = '<node id="Mods"><children><node id="ModuleShortDesc"><attribute id="Folder" type="LSString" value="GustavX"/><attribute id="UUID" type="guid" value="CB555EFE-2D9E-131F-8195-A89329D218EA"/></node><node id="ModuleShortDesc"><attribute id="Folder" type="LSString" value="Mod"/><attribute id="UUID" type="guid" value="aaaaaaaa-0000-0000-0000-000000000001"/></node></children></node>';
  assert.deepEqual(parseModSettings(xml).map((m) => m.folder), ["GustavX", "Mod"]);
  assert.equal(parseModSettings(xml)[0].uuid, "cb555efe-2d9e-131f-8195-a89329d218ea");
});

// ─── checks ─────────────────────────────────────────────────────────────────
section("checks");
test("clean translation has no issues", () => {
  const src = 'Deal [1] to a creature and gain <LSTag Tooltip="Advantage">Advantage</LSTag>.';
  const trg = 'Наносит [1] существу и даёт <LSTag Tooltip="Advantage">преимущество</LSTag>.';
  assert.deepEqual(checkTranslation(src, trg), []);
});
test("missing placeholder is an error", () => {
  const issues = checkTranslation("Deals [1] and [2].", "Наносит [1].");
  assert.ok(hasErrors(issues));
  assert.ok(codes(issues).includes("placeholders"));
});
test("unbalanced LSTag is an error, self-closing forms are fine", () => {
  assert.ok(codes(checkTranslation('<LSTag Tooltip="X">X</LSTag> text here', '<LSTag Tooltip="X">Икс текст здесь')).includes("lstag_unbalanced"));
  const src = "Icon <LSTag Type='Image' Info='SoftWarning'/LSTag> warning text";
  const trg = "Значок <LSTag Type='Image' Info='SoftWarning'/LSTag> текст предупреждения";
  assert.ok(!hasErrors(checkTranslation(src, trg)));
  assert.ok(!hasErrors(checkTranslation("A <LSTag Type='Image'/> b c", "А <LSTag Type='Image'/> б в")));
});
test("leftover pipeline markers are an error", () => {
  assert.ok(codes(checkTranslation("Gain Bless now", "Получите [T1:благословение] сейчас")).includes("marker_leftover"));
});
test("untranslated and English leftovers are warnings", () => {
  const same = checkTranslation("Some English sentence here.", "Some English sentence here.");
  assert.ok(codes(same).includes("untranslated"));
  assert.ok(!hasErrors(same));
  assert.ok(codes(checkTranslation("Two words", "Два слова")).length === 0);
});
test("br count mismatch is a warning", () => {
  const issues = checkTranslation("Line one<br>Line two", "Строка один Строка два");
  assert.deepEqual(codes(issues), ["br_count"]);
});
test("source bugs are not blamed on the translation", () => {
  // The English original itself has an unclosed <b>.
  assert.ok(!hasErrors(checkTranslation("<b>Bold text without close", "<b>Жирный текст без закрытия")));
  // A translation that fixes the source's broken tag is fine too.
  assert.ok(!hasErrors(checkTranslation("<i>Leave.<i>", "<i>Уйти.</i>")));
});
test("escaped-tag garbage in a translation is an error", () => {
  const src = 'restoring <LSTag Type="ActionResource" Tooltip="SorceryPoint">Sorcery Points</LSTag>.';
  const trg = 'восстанавливая lt;LSTag Type="ActionResource" Tooltip="SorceryPoint">очки чар</LSTag>.';
  assert.ok(codes(checkTranslation(src, trg)).includes("lstag_unbalanced"));
});

// ─── memory ─────────────────────────────────────────────────────────────────
section("memory");
const vanEn = new Map([["h1", "Bless"], ["h2", "Saving Throw"], ["h3", "Bless"], ["h4", "Longsword"], ["h5", "You feel blessed."], ["h6", "Attack"], ["h7", "Attack"]]);
const vanRu = new Map([["h1", "Благословение"], ["h2", "Спасбросок"], ["h3", "Благословение"], ["h4", "Длинный меч"], ["h5", "Вы чувствуете благословение."], ["h6", "Атака"], ["h7", "Атаковать"]]);
const mem = buildVanillaMemory(vanEn, vanRu);
test("exact memory maps vanilla English text to its translation", () => {
  assert.equal(mem.exact.get("You feel blessed."), "Вы чувствуете благословение.");
  assert.equal(mem.exact.get("Longsword"), "Длинный меч");
});
test("ambiguous terms are dropped", () => {
  assert.ok(!mem.terms.has("attack"));
  assert.equal(mem.terms.get("bless").tr, "Благословение");
});
test("findTerms prefers multi-word terms and ignores sentence-initial words", () => {
  const pairs = findTerms(["Make a saving throw or lose Bless.", "Bless is gone."], mem.terms);
  assert.deepEqual(pairs.map((p) => p[0]), ["Saving Throw", "Bless"]);
  assert.deepEqual(findTerms(["Bless starts this sentence."], mem.terms), []);
});
test("findTerms reads words inside LSTags", () => {
  const pairs = findTerms(['Grants <LSTag Tooltip="Bless">Bless</LSTag> to allies.'], mem.terms);
  assert.deepEqual(pairs, [["Bless", "Благословение"]]);
});

// ─── mo2 ────────────────────────────────────────────────────────────────────
section("mo2");
test("reads instance, enabled paks and load order", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ultima-mo2-"));
  try {
    fs.writeFileSync(path.join(root, "ModOrganizer.ini"), '[General]\ngameName=Baldur\'s Gate 3\ngamePath=@ByteArray(D:\\\\Games\\\\BG3)\nselected_profile=@ByteArray(Main)\n', "utf8");
    const prof = path.join(root, "profiles", "Main");
    fs.mkdirSync(prof, { recursive: true });
    fs.writeFileSync(path.join(prof, "modlist.txt"), "# comment\n+High\n-Disabled\n+Stuff_separator\n+Low\n*DLC\n", "utf8");
    fs.writeFileSync(path.join(prof, "modsettings.lsx"), '<node id="Mods"><children><node id="ModuleShortDesc"><attribute id="UUID" type="guid" value="u-low"/></node></children></node>', "utf8");
    for (const m of ["High", "Low", "Disabled"]) {
      fs.mkdirSync(path.join(root, "mods", m, "PAK_FILES"), { recursive: true });
      fs.writeFileSync(path.join(root, "mods", m, "PAK_FILES", `${m}.pak`), "x");
    }
    const inst = readInstance(root);
    assert.equal(inst.gamePath, "D:\\Games\\BG3");
    assert.equal(inst.selectedProfile, "Main");
    const p = readProfile(inst, "Main");
    assert.deepEqual(p.mods.map((m) => m.name), ["Low", "High"]);
    assert.ok(p.mods[0].priority < p.mods[1].priority);
    assert.equal(p.loadOrder[0].uuid, "u-low");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ─── store ──────────────────────────────────────────────────────────────────
section("store");
test("journal keeps the latest record per handle and survives a torn line", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ultima-store-"));
  try {
    const s = new ModpackStore(dir);
    s.append([{ u: "h1", h: "a", t: "один", o: "ai", i: [] }]);
    s.append([{ u: "h1", h: "a", t: "Один", o: "manual", i: [] }, { u: "h2", h: "b", t: "два", o: "ai", i: [] }]);
    fs.appendFileSync(s.files.journal, '{"u":"h3","h":"c","t":"бр', "utf8");
    const fresh = new ModpackStore(dir).journal();
    assert.equal(fresh.get("h1").t, "Один");
    assert.equal(fresh.get("h2").t, "два");
    assert.ok(!fresh.has("h3"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
