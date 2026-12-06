const test = require('node:test');
const assert = require('node:assert/strict');
const { runTool } = require('../../core/process');
const { parseListRuntimes } = require('../../core/tools/runtimes/dotnet');
const { parseSteamLibraries } = require('../../core/steam');

const NODE = process.execPath;
const script = (code) => ['-e', code];

test('runTool returns stdout/stderr', async () => {
  const { stdout, stderr } = await runTool(NODE, script('process.stdout.write("out"); process.stderr.write("err")'));
  assert.equal(stdout, 'out');
  assert.equal(stderr, 'err');
});

test('non-zero exit → TOOL_FAILED with output in details', async () => {
  await assert.rejects(runTool(NODE, script('console.log("hello"); console.error("boom"); process.exit(3)')), (e) => (
    e.code === 'TOOL_FAILED' && e.details.exitCode === 3 && e.details.stdout.includes('hello') && e.details.stderr.includes('boom')
  ));
});

test('.NET host failure → RUNTIME_MISSING', async () => {
  const msg = 'You must install or update .NET to run this application.';
  await assert.rejects(runTool(NODE, script(`console.error(${JSON.stringify(msg)}); process.exit(-2147450730)`)), (e) => e.code === 'RUNTIME_MISSING');
});

test('missing executable → TOOL_MISSING', async () => {
  await assert.rejects(runTool('C:\\definitely\\missing\\tool.exe', []), (e) => e.code === 'TOOL_MISSING');
});

test('timeout → TOOL_FAILED (timeout); abort → ABORTED', async () => {
  await assert.rejects(runTool(NODE, script('setTimeout(() => {}, 10000)'), { timeoutMs: 200 }), (e) => e.code === 'TOOL_FAILED' && e.details.reason === 'timeout');
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(runTool(NODE, script('setTimeout(() => {}, 10000)'), { signal: controller.signal }), (e) => e.code === 'ABORTED');
});

test('arguments are passed verbatim, no shell', async () => {
  const tricky = 'a & echo injected | "quoted" %PATH%';
  const { stdout } = await runTool(NODE, ['-e', 'process.stdout.write(process.argv[1])', tricky]);
  assert.equal(stdout, tricky);
});

test('parseListRuntimes', () => {
  const text = [
    'Microsoft.AspNetCore.App 8.0.11 [C:\\Program Files\\dotnet\\shared\\Microsoft.AspNetCore.App]',
    'Microsoft.NETCore.App 8.0.11 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
    'Microsoft.NETCore.App 9.0.0-rc.1.24431.7 [C:\\Program Files\\dotnet\\shared\\Microsoft.NETCore.App]',
    'garbage line',
  ].join('\r\n');
  assert.deepEqual(parseListRuntimes(text).map((r) => `${r.framework}@${r.version}`), [
    'Microsoft.AspNetCore.App@8.0.11', 'Microsoft.NETCore.App@8.0.11', 'Microsoft.NETCore.App@9.0.0-rc.1.24431.7',
  ]);
});

test('parseSteamLibraries', () => {
  const vdf = '"libraryfolders"\n{\n "0" { "path" "C:\\\\Program Files (x86)\\\\Steam" }\n "1" { "path"\t\t"D:\\\\SteamLibrary" }\n}';
  assert.deepEqual(parseSteamLibraries(vdf), ['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary']);
  assert.deepEqual(parseSteamLibraries(''), []);
});
