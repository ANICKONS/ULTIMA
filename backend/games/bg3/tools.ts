import type { ToolPackage } from '../../services/tools/tool-manager';

/**
 * LSLib Divine 1.20.4 — официальный релиз Norbyte. Размер и SHA-256 сверены с digest
 * ассета в GitHub API. Обновлять только вручную, с прогоном тестов BG3: вывод
 * `list-package` разбирается построчно.
 *
 * Второй источник — тот же архив в выпуске ULTIMA 2.0.0 (рядом лицензия MIT LSLib): если
 * релиз Norbyte недоступен. Хэш общий, поэтому доверие не меняется.
 */
export const DIVINE: ToolPackage = {
  id: 'divine',
  name: 'LSLib Divine',
  version: '1.20.4',
  sources: [
    'https://github.com/Norbyte/lslib/releases/download/v1.20.4/ExportTool-v1.20.4.zip',
    'https://github.com/ANICKONS/ULTIMA/releases/download/v2.0.0/ExportTool-v1.20.4.zip',
  ],
  sha256: '5e02368fb8acafda9b45acba37a3f3bf507fc3d65a083a159abbeab06337190e',
  sizeBytes: 5_792_327,
  archive: { type: 'zip', subdir: 'Packed/Tools' },
  entry: 'Divine.exe',
};
