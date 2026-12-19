// Id строки мода для MSCLoc API. Должен совпадать байт в байт с MakeId() в MscLocTool
// (репозиторий ULTIMA_TOOLS): по нему таблица перевода находит строку из DLL.
import { createHash } from 'node:crypto';

/** MSCLoc API id of a source string: 'u' + first 16 hex chars of SHA-256(UTF-8). */
export function stringId(text: string): string {
  return `u${createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)}`;
}
