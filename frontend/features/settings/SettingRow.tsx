import type { ReactNode } from 'react';
import { cx } from '../../design/cx';
import { lessonAnchor, type LessonAnchor } from '../lessons/anchors';

/** Строка настройки: иконка, подпись и пояснение слева, элемент управления справа. */
export function SettingRow(props: {
  icon: ReactNode;
  title: string;
  hint?: string;
  className?: string;
  /** Якорь урока. */
  lesson?: LessonAnchor;
  children: ReactNode;
}) {
  return (
    <div
      className={cx('mat-plate flex items-center gap-4 rounded-plate px-4 py-3.5', props.className)}
      {...(props.lesson === undefined ? {} : lessonAnchor(props.lesson))}
    >
      <span className="squircle mat-raised size-9 text-fg-2">{props.icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-body font-semibold text-fg">{props.title}</p>
        {props.hint !== undefined && <p className="mt-0.5 text-label text-fg-3">{props.hint}</p>}
      </div>
      <div className="flex-none">{props.children}</div>
    </div>
  );
}
