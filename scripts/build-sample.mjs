// Пробные моды для обучения (лежат в репозитории; пересобирать — только после правки исходников):
// - BG3: assets-src/samples/bg3/UltimaSample → resources/samples/bg3/UltimaSample.pak. Нужен
//   Divine (LSLib, Norbyte); ULTIMA скачивает его сама: `%APPDATA%\ULTIMA\Tools\BG3\divine\<версия>`.
// - My Summer Car: assets-src/samples/mysummercar/UltimaSample.cs →
//   resources/samples/mysummercar/UltimaSample.dll. Компилятор — csc из .NET Framework 4.
//   node scripts/build-sample.mjs ["<путь к Divine.exe>"]
// Без Divine собирается только пробный мод My Summer Car.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const samples = join(root, 'resources', 'samples');

function build(output, run) {
  mkdirSync(dirname(output), { recursive: true });
  rmSync(output, { force: true });
  run();
  console.log(`${output}: ${statSync(output).size} bytes`);
}

const divine = process.argv[2];
if (divine !== undefined) {
  const output = join(samples, 'bg3', 'UltimaSample.pak');
  const source = join(root, 'assets-src', 'samples', 'bg3', 'UltimaSample');
  build(output, () =>
    execFileSync(divine, ['-g', 'bg3', '-a', 'create-package', '-s', source, '-d', output], {
      cwd: dirname(divine),
      stdio: 'inherit',
    }),
  );
}

const csc = join(
  process.env.WINDIR ?? 'C:\\Windows',
  'Microsoft.NET',
  'Framework64',
  'v4.0.30319',
  'csc.exe',
);
if (!existsSync(csc)) {
  console.error(`${csc} not found: the My Summer Car sample needs .NET Framework 4`);
  process.exit(1);
}
const dll = join(samples, 'mysummercar', 'UltimaSample.dll');
build(dll, () =>
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:library',
      '/optimize+',
      `/out:${dll}`,
      join(root, 'assets-src', 'samples', 'mysummercar', 'UltimaSample.cs'),
    ],
    { stdio: 'inherit' },
  ),
);
