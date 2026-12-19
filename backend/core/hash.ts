import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { throwIfAborted } from './errors';

export interface FileDigest {
  sha256: string;
  size: number;
}

/** SHA-256 файла потоком, без чтения целиком в память. */
export async function hashFile(
  path: string,
  options: { signal?: AbortSignal; onProgress?: (bytes: number) => void } = {},
): Promise<FileDigest> {
  throwIfAborted(options.signal);
  const hash = createHash('sha256');
  let size = 0;
  const stream = createReadStream(path, {
    highWaterMark: 1024 * 1024,
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  });
  try {
    for await (const chunk of stream) {
      const buffer = chunk as Buffer;
      hash.update(buffer);
      size += buffer.length;
      options.onProgress?.(size);
    }
  } catch (error) {
    throwIfAborted(options.signal);
    throw error;
  }
  return { sha256: hash.digest('hex'), size };
}
