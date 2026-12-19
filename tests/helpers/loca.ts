/** Двоичный `.loca` для тестов: тот же формат, что пишет LSLib. */
export function buildLocaBinary(
  entries: readonly { uid: string; version?: number; text: string }[],
): Buffer {
  const texts = entries.map((entry) =>
    Buffer.concat([Buffer.from(entry.text, 'utf8'), Buffer.from([0])]),
  );
  const header = Buffer.alloc(12 + entries.length * 70);
  header.write('LOCA', 0, 'latin1');
  header.writeUInt32LE(entries.length, 4);
  header.writeUInt32LE(header.length, 8);
  entries.forEach((entry, index) => {
    const at = 12 + index * 70;
    header.write(entry.uid, at, 64, 'utf8');
    header.writeUInt16LE(entry.version ?? 1, at + 64);
    header.writeUInt32LE(texts[index]?.length ?? 1, at + 66);
  });
  return Buffer.concat([header, ...texts]);
}
