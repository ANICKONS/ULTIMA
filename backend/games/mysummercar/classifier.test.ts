import { describe, expect, it } from 'vitest';
import { classifyString, classifyStrings, type StringContext } from './classifier';

// Так MscLocTool `extract` записывает API, в которые уходит строка.
const FIND: StringContext = { sinks: ['UnityEngine.GameObject::Find'] };
const SET_TEXT: StringContext = { sinks: ['UnityEngine.UI.Text::set_text'] };
const BOTH: StringContext = {
  sinks: ['UnityEngine.GameObject::Find', 'UnityEngine.UI.Text::set_text'],
};

const categories = (texts: readonly string[], context?: StringContext) =>
  texts.map((text) => [text, classifyString(text, context).category]);
const all = (texts: readonly string[], category: string) => texts.map((text) => [text, category]);

describe('Классификатор MSC: форма строки', () => {
  it('обычные предложения и фразы — text', () => {
    const texts = [
      'Press E to open the door.',
      'Fuel level',
      'Show available delivery jobs',
      'You need more money!',
    ];
    expect(categories(texts)).toEqual(all(texts, 'text'));
  });

  it('разметка Unity <color=…> — text, даже вокруг одного слова', () => {
    const texts = [
      '<color=red>WARNING</color>',
      '<color=#ff0000>Engine</color> is overheating',
      '<b>Saved</b>',
    ];
    expect(categories(texts)).toEqual(all(texts, 'text'));
  });

  it('GUID, цвет, версия и строки без букв — technical (format)', () => {
    const texts = [
      '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
      '{3F2504E0-4F89-11D3-9A0C-0305E82C3301}',
      '#FF8800',
      '#fff',
      '1.0.3',
      'v2.1',
      '100%',
      '{0}',
    ];
    expect(categories(texts)).toEqual(all(texts, 'technical'));
    for (const text of texts) expect(classifyString(text).reasons).toContain('format');
  });

  it('пути и имена файлов ресурсов — technical', () => {
    const texts = [
      'Assets/Textures/satsuma',
      'ITEMS/',
      'C:\\Mods\\Assets',
      'satsuma_body.png',
      'engine.png',
      'bundle.unity3d',
    ];
    expect(categories(texts)).toEqual(all(texts, 'technical'));
  });

  it('snake_case, camelCase, PascalCase, ЗАГЛАВНЫЕ от 5 букв, одна буква — technical', () => {
    const texts = [
      'fuel_level',
      'MVD_',
      'spannerSetAttach',
      'GameObject',
      'iPhone',
      'DeliveryJobs Canvas',
      'SATSUMA',
      'START',
      'R',
      'm',
      'Hood2',
    ];
    expect(categories(texts)).toEqual(all(texts, 'technical'));
  });

  it('пронумерованные имена объектов — technical', () => {
    const texts = ['State 13', 'light bulb10', 'table_pub 6'];
    expect(categories(texts)).toEqual(all(texts, 'technical'));
  });

  it('«{0} km/h» — uncertain, как в 1.x', () => {
    expect(classifyString('{0} km/h')).toMatchObject({ category: 'uncertain', score: -1 });
  });
});

describe('Классификатор MSC: одиночные слова (отступление от 1.x)', () => {
  it('слово из одних букв без технического контекста — uncertain', () => {
    const texts = ['Open', 'Start', 'OK', 'Ok', 'yes', 'Saturday', 'Trigger', 'ID', 'Открыть'];
    expect(categories(texts)).toEqual(all(texts, 'uncertain'));
    // Причины остаются: подсказка объяснит, почему слово под вопросом.
    expect(classifyString('OK').reasons).toEqual(['allCaps', 'loneWord', 'noSpace']);
  });

  it('технический API делает слово technical, показ — text, оба вместе — uncertain', () => {
    expect(classifyString('Open', FIND).category).toBe('technical');
    expect(classifyString('Open', SET_TEXT).category).toBe('text');
    expect(classifyString('Open', BOTH).category).toBe('uncertain');
  });
});

describe('Классификатор MSC: контекст из MscLocTool', () => {
  it('технический API тянет к technical, показ — к text, вместе гасят друг друга', () => {
    const text = '{0} km/h';
    const plain = classifyString(text);
    expect(classifyString(text, FIND)).toMatchObject({ category: 'technical', score: 7 });
    expect(classifyString(text, FIND).reasons).toContain('ctxTechnical');
    expect(classifyString(text, SET_TEXT)).toMatchObject({ category: 'text', score: -9 });
    expect(classifyString(text, BOTH)).toEqual(plain);
  });

  it('поля: stateName и fsm_state — technical, TooltipText — text', () => {
    expect(classifyString('Trigger', { fields: ['stateName'] }).category).toBe('technical');
    expect(classifyString('Trigger', { fields: ['fsm_state'] }).category).toBe('technical');
    expect(classifyString('Trigger', { fields: ['TooltipText'] }).category).toBe('text');
  });

  it('«Fuel level» с GameObject::Find остаётся text: проза перевешивает', () => {
    expect(classifyString('Fuel level', FIND)).toMatchObject({
      category: 'text',
      score: -5,
      reasons: ['ctxTechnical'],
    });
  });

  it('в причинах — только то, что тянет к technical', () => {
    expect(classifyString('GameObject', FIND).reasons).toEqual([
      'camel',
      'keyword',
      'loneWord',
      'noSpace',
      'ctxTechnical',
    ]);
    expect(classifyString('Fuel level', SET_TEXT).reasons).toEqual([]);
  });
});

describe('Классификатор MSC: проход по префиксам', () => {
  it('uncertain `Prefix_x` — technical, если у префикса в моде ≥2 технических строки', () => {
    expect(classifyString('Tweaks_title', SET_TEXT).category).toBe('uncertain');
    const result = classifyStrings([
      { key: 'fps', text: 'Tweaks_fps' },
      { key: 'vsync', text: 'Tweaks_vsync' },
      { key: 'title', text: 'Tweaks_title', context: SET_TEXT },
      { key: 'fuel', text: 'Fuel level' },
    ]);
    expect([...result.keys()]).toEqual(['fps', 'vsync', 'title', 'fuel']);
    expect(result.get('title')).toMatchObject({ category: 'technical' });
    expect(result.get('title')?.reasons).toContain('cluster');
    expect(result.get('fuel')?.category).toBe('text');
  });

  it('одной технической строки с тем же префиксом мало — остаётся uncertain', () => {
    const result = classifyStrings([
      { key: 'fps', text: 'Tweaks_fps' },
      { key: 'title', text: 'Tweaks_title', context: SET_TEXT },
    ]);
    expect(result.get('title')?.category).toBe('uncertain');
    expect(result.get('title')?.reasons).not.toContain('cluster');
  });
});

describe('Классификатор MSC: язык', () => {
  it('кириллица — foreign', () => {
    expect(classifyString('Открыть дверь')).toMatchObject({ category: 'text', foreign: true });
    expect(classifyString('Открыть').foreign).toBe(true);
  });

  it('английский — не foreign, португальский — foreign, как в 1.x', () => {
    expect(classifyString('Press E to open the door.').foreign).toBe(false);
    expect(classifyString('Desconto para você').foreign).toBe(true);
    expect(classifyString('Aleatório').foreign).toBe(true);
  });
});

describe('Классификатор MSC: имена мест', () => {
  it('Peräjärvi, Loppe, Rykipohja, Kesselinperä — не technical и не foreign', () => {
    for (const text of ['Peräjärvi', 'PERÄJÄRVI', 'Loppe', 'Rykipohja', 'Kesselinperä']) {
      const verdict = classifyString(text);
      expect(verdict.category, text).not.toBe('technical');
      expect(verdict.foreign, text).toBe(false);
    }
    expect(classifyString('Welcome to Peräjärvi')).toMatchObject({
      category: 'text',
      foreign: false,
    });
  });
});
