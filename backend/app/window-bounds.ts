export interface Size {
  width: number;
  height: number;
}

export interface WindowBounds extends Size {
  minWidth: number;
  minHeight: number;
}

export const DEFAULT_WINDOW_SIZE: Readonly<Size> = { width: 1440, height: 900 };
export const MIN_WINDOW_SIZE: Readonly<Size> = { width: 960, height: 600 };

/** Окно по умолчанию занимает не больше 90 % рабочей области. */
const WORK_AREA_SHARE = 0.9;

/**
 * Размер окна по рабочей области экрана.
 *
 * `screen.workAreaSize` уже в CSS-пикселях (DIP), поэтому на масштаб экрана здесь
 * не делим. В 1.x деление было повторным, и на 150 % окно открывалось ~933×587 (UI-10).
 */
export function computeWindowBounds(workArea: Size): WindowBounds {
  const minWidth = Math.min(MIN_WINDOW_SIZE.width, workArea.width);
  const minHeight = Math.min(MIN_WINDOW_SIZE.height, workArea.height);
  const width = Math.round(Math.min(DEFAULT_WINDOW_SIZE.width, workArea.width * WORK_AREA_SHARE));
  const height = Math.round(
    Math.min(DEFAULT_WINDOW_SIZE.height, workArea.height * WORK_AREA_SHARE),
  );

  return {
    width: Math.max(width, minWidth),
    height: Math.max(height, minHeight),
    minWidth,
    minHeight,
  };
}
