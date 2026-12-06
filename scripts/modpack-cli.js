#!/usr/bin/env node
/**
 * Dev CLI for "Перевод сборок" (modpack translation). Drives the same
 * ModpackService as the app, without Electron, for long runs and debugging.
 *
 *   node scripts/modpack-cli.js create  --instance "D:\MO2\DIQ" [--profile "..."] [--name DIQ] [--pack DIQ_RU]
 *   node scripts/modpack-cli.js list
 *   node scripts/modpack-cli.js scan      --id <id>
 *   node scripts/modpack-cli.js status    --id <id>
 *   node scripts/modpack-cli.js prefill   --id <id>
 *   node scripts/modpack-cli.js translate --id <id> [--limit 200] [--concurrency 2] [--batch 8] [--model <ollama model>] [--mods "A,B"]
 *   node scripts/modpack-cli.js pack      --id <id> [--out <dir>]
 *   node scripts/modpack-cli.js strings   --id <id> [--status todo|done|review|error|mod] [--mod <name>] [--limit 20]
 *
 * Common: --data <dir> (default %APPDATA%\ULTIMA\modpacks)
 */
"use strict";
const path = require("path");
const os = require("os");

const REPO_ROOT = path.join(__dirname, "..");
const DivineCliUtils = require(path.join(REPO_ROOT, "Backend/games/bg3/manager/bg3_utils/divineCliUtils"));
const { ModpackService } = require(path.join(REPO_ROOT, "Backend/games/bg3/modpack/modpackService"));

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

function fmtDuration(sec) {
  if (sec == null) return "—";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

function printStatus(st) {
  if (!st.scanned) { console.log("Проект ещё не сканировался."); return; }
  const c = st.counts;
  console.log(`Проект: ${st.project.name} (${st.project.id})  профиль: ${st.project.profile}`);
  console.log(`Скан: ${st.scannedAt}  паков: ${st.summary.paks}, с текстом: ${st.summary.paksWithText}, с MCM: ${st.summary.paksWithMcm}, не в порядке загрузки: ${st.summary.notInLoadOrder}, ошибок чтения: ${st.summary.scanErrors.length}`);
  console.log(`Строк к переводу: ${st.total} (английских хэндлов в модах: ${st.summary.englishHandles}, совпадают с ванилью: ${st.summary.vanillaSame})`);
  console.log(`  готово: ${c.done}  на проверку: ${c.review}  с ошибками: ${c.error}  перевод в самом моде: ${c.mod}  осталось: ${c.todo}`);
  console.log(`  источники: ${Object.entries(st.origins).map(([k, v]) => `${k}=${v}`).join(", ") || "—"}`);
  console.log(`  осталось уникальных текстов: ${st.todoUniqueTexts}, слов: ${st.wordsTodo}, из них переопределений ванили: ${st.vanillaOverrideTodo}`);
  if (st.project.lastPack) console.log(`Последняя сборка: ${st.project.lastPack.pakPath} (${st.project.lastPack.strings} строк, проверка ${st.project.lastPack.ok ? "пройдена" : "НЕ пройдена"})`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  const dataRoot = args.data || process.env.ULTIMA_MODPACK_DATA || path.join(process.env.APPDATA || os.homedir(), "ULTIMA", "modpacks");
  const divine = new DivineCliUtils(path.join(REPO_ROOT, "tools", "BG3", "Divine", "Divine.exe"));
  const svc = new ModpackService({ dataRoot, divine });
  const need = (k) => { if (!args[k] || args[k] === true) throw new Error(`Нужен параметр --${k}`); return args[k]; };
  let lastLine = 0;
  const progress = (p) => {
    const now = Date.now();
    if (now - lastLine < 1000 && !p.finished) return;
    lastLine = now;
    if (p.phase === "translate") {
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 100;
      console.log(`[перевод] ${p.done}/${p.total} (${pct}%)  ${p.ratePerMin}/мин  осталось ~${fmtDuration(p.etaSec)}  сбоев: ${p.failed}  с замечаниями: ${p.issues}${p.lastError ? `  ошибка: ${p.lastError}` : ""}`);
      if (p.sample && args.verbose) console.log(`   EN: ${p.sample.source}\n   RU: ${p.sample.translation}`);
    } else {
      console.log(`[${p.phase}] ${p.done ?? ""}/${p.total ?? ""} ${p.pak || ""}`);
    }
  };

  switch (cmd) {
    case "create": {
      const p = svc.createProject({ instanceDir: need("instance"), profile: args.profile, name: args.name, packName: args.pack, gameDir: args.game });
      console.log(`Создан проект ${p.id}\n  профиль: ${p.profile}\n  игра: ${p.gameDir}\n  пак: ${p.pack.folder} (${p.pack.uuid})`);
      break;
    }
    case "list":
      for (const p of svc.listProjects()) console.log(`${p.id}\t${p.name}\t${p.profile}\t${p.updatedAt}`);
      break;
    case "scan": {
      const t = Date.now();
      const st = await svc.scan(need("id"), { onProgress: progress });
      console.log(`Сканирование заняло ${Math.round((Date.now() - t) / 1000)} с`);
      printStatus(st);
      break;
    }
    case "status":
      printStatus(svc.status(need("id")));
      break;
    case "prefill": {
      const r = await svc.prefill(need("id"));
      console.log(`Из официального перевода игры: ${r.fromVanilla}, из памяти переводов: ${r.fromTm}`);
      printStatus(svc.status(args.id));
      break;
    }
    case "translate": {
      const aiManager = require(path.join(REPO_ROOT, "Backend/manager/aiManager"));
      const dictionaryManager = require(path.join(REPO_ROOT, "Backend/manager/dictionaryManager"));
      dictionaryManager.initialize(path.join(dataRoot, "_cli"), path.join(REPO_ROOT, "Glossary", "glossary_default.json"));
      if (args.model) aiManager.ollamaModel = String(args.model);
      console.log(`Модель: ${aiManager.ollamaModel}`);
      const controller = new AbortController();
      process.on("SIGINT", () => { console.log("\nОстанавливаю после текущих пакетов…"); controller.abort(); });
      const r = await svc.translate(need("id"), {
        translateBatch: async (dict, { glossaryPairs, signal }) => {
          try {
            return await aiManager.translateBatchWithRetry(dict, "ru", { glossaryPairs, abortSignal: signal, useDictionary: false });
          } catch (e) {
            if (e?.message === "OLLAMA_MODEL_NOT_FOUND" || /ECONNREFUSED/.test(String(e?.message))) e.fatal = true;
            throw e;
          }
        },
        userGlossary: dictionaryManager.toGlossaryPairs(),
        concurrency: Number(args.concurrency) || 2,
        batchSize: Number(args.batch) || 8,
        limit: args.limit ? Number(args.limit) : undefined,
        mods: args.mods ? String(args.mods).split(",").map((s) => s.trim()) : undefined,
        signal: controller.signal,
        onProgress: progress,
      });
      console.log(`Переведено: ${r.done - r.failed}/${r.total}, сбоев: ${r.failed}, с замечаниями: ${r.issues}${r.aborted ? " (остановлено)" : ""}`);
      break;
    }
    case "pack": {
      const r = await svc.pack(need("id"), { outDir: args.out });
      const s = r.stats;
      console.log(`Пак: ${r.pakPath}\nАрхив: ${r.zipPath}`);
      console.log(`Файлов перевода: ${s.files} из ${s.sourceFiles} исходных (у ${s.skippedNative} уже есть свой перевод по нужному пути, в ${s.skippedUntranslated} ничего не переведено)`);
      console.log(`Строк в файлах: ${s.entries}; переведено: ${s.translated}, перевод из самого мода: ${s.fromMod}, официальный перевод игры: ${s.fromVanilla}, осталось английских: ${s.english}`);
      console.log(`Оставлено на английском из-за сломанной разметки: наши ${r.skippedErrors}, чужие переводы ${s.rejectedBroken}`);
      console.log(`Проверка: ${r.report.ok ? "ПРОЙДЕНА" : "НЕ ПРОЙДЕНА"}  ${JSON.stringify(r.report.stats)}`);
      for (const e of r.report.errors) console.log(`  ошибка [${e.code}] ${e.message}`);
      for (const w of r.report.warnings) console.log(`  предупреждение [${w.code}] ${w.message}`);
      if (!r.report.ok) process.exitCode = 2;
      break;
    }
    case "strings": {
      const r = svc.listStrings(need("id"), { status: args.status, mod: args.mod, search: args.search, limit: Number(args.limit) || 20 });
      console.log(`Всего: ${r.total}`);
      for (const it of r.items) {
        console.log(`\n[${it.status}${it.origin ? `/${it.origin}` : ""}] ${it.uid}  (${it.mod})${it.issues.length ? `  ${it.issues.map((i) => i.code).join(",")}` : ""}`);
        console.log(`  EN: ${it.source}`);
        if (it.translation) console.log(`  RU: ${it.translation}`);
      }
      break;
    }
    default:
      console.log(require("fs").readFileSync(__filename, "utf8").split("\n").slice(1, 18).join("\n"));
  }
}

main().catch((e) => {
  console.error(`Ошибка: ${e.message}`);
  process.exit(1);
});
