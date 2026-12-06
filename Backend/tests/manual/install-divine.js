/**
 * Manual end-to-end check (needs network, not part of the test suite):
 * download LSLib Divine with the real manifest into a temporary Tools folder,
 * verify SHA-256, extract Packed/Tools/, then run the installed Divine.exe.
 *
 *   node Backend/tests/manual/install-divine.js [--keep]
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createToolManager } = require('../../core/tools/toolManager');
const { runTool } = require('../../core/process');
const { checkDotnet } = require('../../core/tools/runtimes/dotnet');
const { DIVINE, DOTNET8 } = require('../../games/bg3/toolConfig');
const { getDivine } = require('../../games/bg3/divine');

function folderStats(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    files += 1;
    bytes += fs.statSync(path.join(entry.parentPath, entry.name)).size;
  }
  return { files, bytes };
}

async function main() {
  const keep = process.argv.includes('--keep');
  const toolsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ultima-divine-'));
  console.log(`toolsRoot: ${toolsRoot}`);
  try {
    const manager = createToolManager({ toolsRoot });
    console.log(`status before: ${(await manager.status(DIVINE)).state}`);

    const started = Date.now();
    let phase = null;
    const status = await manager.install(DIVINE, {
      onProgress: (p) => {
        if (p.phase !== phase) {
          phase = p.phase;
          console.log(`  phase ${p.phase}`);
        }
      },
    });
    console.log(`install: ${status.state} ${status.installedVersion} in ${Date.now() - started} ms`);

    const exe = await manager.resolve(DIVINE);
    const record = JSON.parse(fs.readFileSync(path.join(toolsRoot, DIVINE.id, 'installed.json'), 'utf8'));
    const stats = folderStats(path.dirname(exe));
    console.log(`entry: ${exe}`);
    console.log(`installed.json: version=${record.version} sha256=${record.sha256} files=${record.files.length}`);
    console.log(`on disk: ${stats.files} files, ${stats.bytes} bytes`);

    const dotnet = await checkDotnet(DOTNET8);
    console.log(`.NET 8: ${dotnet.state} ${dotnet.installedVersion ?? ''}`);

    try {
      const help = await runTool(exe, ['--help'], { cwd: path.dirname(exe), timeoutMs: 60_000 });
      console.log(`Divine.exe --help (exit 0):\n${help.stdout.split(/\r?\n/).slice(0, 8).join('\n')}`);
    } catch (err) {
      // CommandLineArgumentsParser may exit non-zero after printing usage; the output is what matters.
      console.log(`Divine.exe --help -> ${err.code}:\n${String(err.details?.stdout || err.details?.stderr || err.message).split(/\r?\n/).slice(0, 8).join('\n')}`);
    }

    // Real round trip through DivineCli (runTool-based DivineCliUtils): create + list a package.
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ultima-divine-pak-'));
    try {
      const src = path.join(work, 'src');
      fs.mkdirSync(path.join(src, 'Mods', 'E2E'), { recursive: true });
      fs.writeFileSync(path.join(src, 'Mods', 'E2E', 'hello.txt'), 'hello from ULTIMA');
      const divine = await getDivine({ toolManager: manager, env: {} });
      const pak = path.join(work, 'E2E.pak');
      await divine.createPackage(src, pak);
      const entries = await divine.listPackage(pak);
      console.log(`create-package + list-package: ${JSON.stringify(entries)}`);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  } finally {
    if (!keep) fs.rmSync(toolsRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`FAILED: ${err.code || ''} ${err.message}`);
  if (err.details) console.error(JSON.stringify(err.details, null, 2));
  process.exitCode = 1;
});
