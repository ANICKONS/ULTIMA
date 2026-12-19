// Окно установки и удаления (setup/): C# + WebView2 поверх установщика NSIS от electron-builder.
//   node scripts/build-setup.mjs uninstaller — out/setup/uninstall/ULTIMA-Uninstall.exe. До
//     electron-builder: файл уходит в resources\uninstall (electron-builder.yml, extraResources).
//   node scripts/build-setup.mjs setup — release/ULTIMA-Setup-<версия>.exe. После electron-builder:
//     внутри лежит release/ULTIMA-Update-<версия>.exe, его же скачивает автообновление.
//   node scripts/build-setup.mjs test — проверочная сборка для своей машины: отдельный appId,
//     установка для текущего пользователя (без UAC), данные в %APPDATA%\ULTIMA-SetupTest, кэш
//     обновлений свой. Результат — out/setup-test/ULTIMA-Setup-Test.exe. Нужен собранный out/
//     (npx electron-vite build). Настоящую ULTIMA и её данные проверочная сборка не трогает.
// Компилятор — csc из .NET Framework 4 (C# 5). WebView2 SDK (NuGet Microsoft.Web.WebView2,
// BSD-3) скачивается один раз в node_modules/.cache и сверяется по SHA-256.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yauzl from 'yauzl';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEBVIEW2 = {
  version: '1.0.4402.50',
  sha256: 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b',
  files: {
    'lib/net462/Microsoft.Web.WebView2.Core.dll': 'Microsoft.Web.WebView2.Core.dll',
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll': 'Microsoft.Web.WebView2.WinForms.dll',
    'runtimes/win-x64/native/WebView2Loader.dll': 'WebView2Loader.dll',
    'LICENSE.txt': 'LICENSE.txt',
  },
};
/** Пространство имён UUID v5, из которого electron-builder считает GUID записи в реестре. */
const ELECTRON_BUILDER_NS = '50e065bc-3134-11e6-9bab-38c9862bdaf3';
const UNINSTALLER = join(root, 'out', 'setup', 'uninstall', 'ULTIMA-Uninstall.exe');

function uuidV5(name, namespace) {
  const hash = createHash('sha1')
    .update(Buffer.from(namespace.replace(/-/g, ''), 'hex'))
    .update(name, 'utf8')
    .digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** То, что окно должно знать о программе: из package.json, electron-builder.yml и shared/app.ts. */
function identity(test) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const yml = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
  const field = (pattern, label) => {
    const match = yml.match(pattern);
    if (match === null) throw new Error(`electron-builder.yml: no ${label}`);
    return match[1].trim();
  };
  const app = readFileSync(join(root, 'shared', 'app.ts'), 'utf8').match(/APP_NAME = '([^']+)'/);
  if (app === null) throw new Error('shared/app.ts: no APP_NAME');
  let id = {
    version: pkg.version,
    packageName: pkg.name,
    appId: field(/^appId:\s*(\S+)/m, 'appId'),
    productName: field(/^productName:\s*(.+)$/m, 'productName'),
    copyright: field(/^copyright:\s*(.+)$/m, 'copyright'),
    artifactName: field(/^\s+artifactName:\s*(\S+)/m, 'win.artifactName'),
    perMachine: /^\s+perMachine:\s*true\b/m.test(yml),
    dataDir: app[1],
  };
  if (test) {
    id = {
      ...id,
      appId: 'com.anickon.ultima.setuptest',
      productName: 'ULTIMA Setup Test',
      packageName: 'ultima-setup-test',
      perMachine: false,
      dataDir: 'ULTIMA-SetupTest',
    };
  }
  if (!/^[\w .-]+$/.test(id.productName))
    throw new Error(`Unexpected productName ${id.productName}`);
  const artifact = id.artifactName
    .replace('${version}', id.version)
    .replace('${ext}', 'exe')
    .replace('${productName}', id.productName);
  return { ...id, guid: uuidV5(id.appId, ELECTRON_BUILDER_NS), artifact };
}

function unzip(buffer, wanted, target) {
  return new Promise((done, fail) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return fail(error);
      const found = new Set();
      zip.on('entry', (entry) => {
        const name = wanted[entry.fileName];
        if (name === undefined) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return fail(streamError);
          const chunks = [];
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.on('end', () => {
            writeFileSync(join(target, name), Buffer.concat(chunks));
            found.add(entry.fileName);
            zip.readEntry();
          });
          stream.on('error', fail);
        });
      });
      zip.on('end', () => {
        const missing = Object.keys(wanted).filter((name) => !found.has(name));
        if (missing.length > 0) fail(new Error(`WebView2 package has no ${missing.join(', ')}`));
        else done();
      });
      zip.on('error', fail);
      zip.readEntry();
    });
  });
}

async function webView2() {
  const dir = join(root, 'node_modules', '.cache', 'ultima-setup', `webview2-${WEBVIEW2.version}`);
  const names = Object.values(WEBVIEW2.files);
  if (names.every((name) => existsSync(join(dir, name)))) return dir;
  const url = `https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${WEBVIEW2.version}/microsoft.web.webview2.${WEBVIEW2.version}.nupkg`;
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`WebView2 SDK: HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  if (sha256 !== WEBVIEW2.sha256) throw new Error(`WebView2 SDK: SHA-256 ${sha256} does not match`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  await unzip(buffer, WEBVIEW2.files, dir);
  return dir;
}

function dirSize(dir) {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(path) : statSync(path).size;
  }
  return total;
}

function listFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? listFiles(join(dir, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

const cs = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

function buildInfo(id, kind, sizes) {
  const numeric = `${id.version.split('-')[0]}.0`;
  const title = kind === 'setup' ? `${id.productName} Setup` : `${id.productName} Uninstall`;
  return `// Создан scripts/build-setup.mjs, не править.
using System.Reflection;
using System.Runtime.Versioning;

[assembly: AssemblyTitle(${cs(title)})]
[assembly: AssemblyDescription(${cs(title)})]
[assembly: AssemblyCompany("ANICKON")]
[assembly: AssemblyProduct(${cs(id.productName)})]
[assembly: AssemblyCopyright(${cs(id.copyright)})]
[assembly: AssemblyVersion(${cs(numeric)})]
[assembly: AssemblyFileVersion(${cs(numeric)})]
[assembly: AssemblyInformationalVersion(${cs(id.version)})]
[assembly: TargetFramework(".NETFramework,Version=v4.7.2", FrameworkDisplayName = ".NET Framework 4.7.2")]

namespace UltimaSetup
{
    internal static class BuildInfo
    {
        public const string Version = ${cs(id.version)};
        public const string AppGuid = ${cs(id.guid)};
        public const string ProductFilename = ${cs(id.productName)};
        public const string InstallDirName = ${cs(id.productName)};
        public const string ExeName = ${cs(`${id.productName}.exe`)};
        public const string PackageName = ${cs(id.packageName)};
        public const string DataDirName = ${cs(id.dataDir)};
        public const string PayloadName = ${cs(id.artifact)};
        public static readonly bool PerMachine = ${id.perMachine};
        public static readonly long UnpackedBytes = ${sizes.unpacked};
        public static readonly long PackageBytes = ${sizes.package};
    }
}
`;
}

/** Страница окна: setup/ui, логотип, шрифт Onest, лицензии. */
function stageUi(target, wv2) {
  mkdirSync(join(target, 'fonts'), { recursive: true });
  for (const name of ['index.html', 'setup.css', 'setup.js', 'iskra.js']) {
    copyFileSync(join(root, 'setup', 'ui', name), join(target, name));
  }
  copyFileSync(join(root, 'frontend', 'assets', 'brand', 'logo.webp'), join(target, 'logo.webp'));
  const onest = join(root, 'node_modules', '@fontsource-variable', 'onest');
  for (const subset of ['cyrillic', 'latin']) {
    copyFileSync(
      join(onest, 'files', `onest-${subset}-wght-normal.woff2`),
      join(target, 'fonts', `onest-${subset}.woff2`),
    );
  }
  copyFileSync(join(root, 'build', 'license_ru_RU.txt'), join(target, 'license-ru.txt'));
  copyFileSync(join(root, 'build', 'license_en_US.txt'), join(target, 'license-en.txt'));
  const notices = [
    'ULTIMA Setup uses the following third-party components.',
    '',
    `Microsoft WebView2 SDK ${WEBVIEW2.version} (Microsoft.Web.WebView2)`,
    '',
    readFileSync(join(wv2, 'LICENSE.txt'), 'utf8').trim(),
    '',
    '',
    'Onest font (@fontsource-variable/onest)',
    '',
    readFileSync(join(onest, 'LICENSE'), 'utf8').trim(),
    '',
  ];
  writeFileSync(join(target, 'notices.txt'), notices.join('\n'));
}

function compile(id, kind, { output, payload, wv2 }) {
  const csc = join(
    process.env.WINDIR ?? 'C:\\Windows',
    'Microsoft.NET',
    'Framework64',
    'v4.0.30319',
    'csc.exe',
  );
  if (!existsSync(csc))
    throw new Error(`${csc} not found: the setup window needs .NET Framework 4`);
  const obj = join(root, 'out', 'setup', 'obj', kind);
  rmSync(obj, { recursive: true, force: true });
  const ui = join(obj, 'ui');
  stageUi(ui, wv2);
  const sizes = { unpacked: 0, package: 0 };
  if (payload !== undefined) {
    sizes.package = statSync(payload).size;
    sizes.unpacked = dirSize(join(dirname(payload), 'win-unpacked'));
  }
  writeFileSync(join(obj, 'BuildInfo.cs'), buildInfo(id, kind, sizes));
  const resources = listFiles(ui).map((name) => `/resource:${join(ui, name)},ui/${name}`);
  for (const name of [
    'Microsoft.Web.WebView2.Core.dll',
    'Microsoft.Web.WebView2.WinForms.dll',
    'WebView2Loader.dll',
  ]) {
    resources.push(`/resource:${join(wv2, name)},wv2/${name}`);
  }
  if (payload !== undefined) resources.push(`/resource:${payload},payload/core.exe`);
  const sources = readdirSync(join(root, 'setup', 'src'))
    .filter((name) => name.endsWith('.cs'))
    .map((name) => join(root, 'setup', 'src', name));
  mkdirSync(dirname(output), { recursive: true });
  rmSync(output, { force: true });
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:winexe',
      '/platform:x64',
      '/optimize+',
      '/warnaserror+',
      '/nowarn:1701,1702',
      '/codepage:65001',
      `/out:${output}`,
      `/win32icon:${join(root, 'build', 'icon.ico')}`,
      `/win32manifest:${join(root, 'setup', 'app.manifest')}`,
      '/r:System.dll',
      '/r:System.Core.dll',
      '/r:System.Drawing.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Web.Extensions.dll',
      `/r:${join(wv2, 'Microsoft.Web.WebView2.Core.dll')}`,
      `/r:${join(wv2, 'Microsoft.Web.WebView2.WinForms.dll')}`,
      ...resources,
      ...sources,
      join(obj, 'BuildInfo.cs'),
    ],
    { stdio: 'inherit', maxBuffer: 16 << 20 },
  );
  console.log(`${relative(root, output)}: ${statSync(output).size} bytes (${id.guid})`);
}

function electronBuilder(args) {
  execFileSync(
    process.execPath,
    [join(root, 'node_modules', 'electron-builder', 'cli.js'), '--win', '--x64', ...args],
    { stdio: 'inherit', cwd: root },
  );
}

async function main() {
  const command = process.argv[2];
  const wv2 = await webView2();
  if (command === 'uninstaller') {
    compile(identity(false), 'uninstall', { output: UNINSTALLER, wv2 });
    return;
  }
  if (command === 'setup') {
    const id = identity(false);
    const payload = join(root, 'release', id.artifact);
    if (!existsSync(payload)) throw new Error(`${payload} not found: run electron-builder first`);
    compile(id, 'setup', {
      output: join(root, 'release', `${id.productName}-Setup-${id.version}.exe`),
      payload,
      wv2,
    });
    return;
  }
  if (command === 'test') {
    if (!existsSync(join(root, 'out', 'main', 'index.js'))) {
      throw new Error('out/ is not built: run `npx electron-vite build` first');
    }
    const id = identity(true);
    const output = join(root, 'out', 'setup-test');
    compile(id, 'uninstall', { output: UNINSTALLER, wv2 });
    electronBuilder([
      '--publish',
      'never',
      `-c.appId=${id.appId}`,
      `-c.productName=${id.productName}`,
      '-c.nsis.perMachine=false',
      `-c.extraMetadata.name=${id.packageName}`,
      `-c.directories.output=${relative(root, join(output, 'release'))}`,
    ]);
    compile(id, 'setup', {
      output: join(output, 'ULTIMA-Setup-Test.exe'),
      payload: join(output, 'release', id.artifact),
      wv2,
    });
    console.log(`Test identity: ${basename(output)}, data %APPDATA%\\${id.dataDir}`);
    return;
  }
  console.error('Usage: node scripts/build-setup.mjs uninstaller|setup|test');
  process.exit(1);
}

await main();
