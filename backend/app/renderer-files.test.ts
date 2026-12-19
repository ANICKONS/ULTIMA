import { join, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveRendererFile } from './renderer-files';

const rendererDir = resolve('/ultima/out/renderer');

describe('resolveRendererFile', () => {
  it('отдаёт index.html для корня', () => {
    expect(resolveRendererFile(rendererDir, 'app://ultima/')).toBe(join(rendererDir, 'index.html'));
  });

  it('отдаёт файлы сборки', () => {
    expect(resolveRendererFile(rendererDir, 'app://ultima/assets/index-abc.js')).toBe(
      join(rendererDir, 'assets', 'index-abc.js'),
    );
  });

  it('декодирует пробелы и кириллицу в имени файла', () => {
    expect(
      resolveRendererFile(rendererDir, 'app://ultima/assets/%D1%88%D1%80%D0%B8%D1%84%D1%82.woff2'),
    ).toBe(join(rendererDir, 'assets', 'шрифт.woff2'));
  });

  it.each([
    'app://ultima/../secret.txt',
    'app://ultima/%2e%2e/secret.txt',
    'app://ultima/assets/%2F..%2F..%2Fsecret.txt',
    'app://ultima/assets/..%5C..%5Csecret.txt',
    'app://ultima/index.html%00.js',
    'app://ultima/%E0%A4%A',
    'app://evil/index.html',
    'https://ultima/index.html',
    'not a url',
  ])('не выпускает за пределы папки frontend: %s', (url) => {
    // Парсер URL сам схлопывает `..` и `%2e%2e`, поэтому допустимы два исхода:
    // отказ или файл внутри папки сборки.
    const file = resolveRendererFile(rendererDir, url);
    expect(file === null || file.startsWith(rendererDir + sep)).toBe(true);
  });

  it('блокирует чужой хост, нулевой байт и обратный слэш', () => {
    expect(resolveRendererFile(rendererDir, 'app://evil/index.html')).toBeNull();
    expect(resolveRendererFile(rendererDir, 'app://ultima/index.html%00.js')).toBeNull();
    expect(resolveRendererFile(rendererDir, 'app://ultima/assets/..%5C..%5Csecret.txt')).toBeNull();
    expect(
      resolveRendererFile(rendererDir, 'app://ultima/assets/%2F..%2F..%2Fsecret.txt'),
    ).toBeNull();
  });
});
