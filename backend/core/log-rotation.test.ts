import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rotateLogFile } from './log-rotation';

let dir: string;
const file = (name: string) => join(dir, name);
const read = (name: string) => readFileSync(file(name), 'utf8');

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ultima-log-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('rotateLogFile', () => {
  it('сдвигает архивы и удаляет самый старый', () => {
    writeFileSync(file('main.log'), 'current');
    writeFileSync(file('main.1.log'), 'one');
    writeFileSync(file('main.2.log'), 'two');
    writeFileSync(file('main.3.log'), 'three');
    writeFileSync(file('main.4.log'), 'four');

    rotateLogFile(file('main.log'), 4);

    expect(existsSync(file('main.log'))).toBe(false);
    expect(read('main.1.log')).toBe('current');
    expect(read('main.2.log')).toBe('one');
    expect(read('main.3.log')).toBe('two');
    expect(read('main.4.log')).toBe('three');
    expect(existsSync(file('main.5.log'))).toBe(false);
  });

  it('работает, когда архивов ещё нет', () => {
    writeFileSync(file('main.log'), 'current');

    rotateLogFile(file('main.log'), 4);

    expect(read('main.1.log')).toBe('current');
  });
});
