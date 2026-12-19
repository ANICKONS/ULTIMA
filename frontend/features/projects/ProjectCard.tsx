// Карточка проекта (1.x): иконка-сквиркл, имя, исходный файл, прогресс, дата.
// В «Жидком стекле» наклоняется за курсором, блик следует за мышью. Меню «⋯» — собрать
// перевод, установить в игру (BG3) и удалить проект; во время сборки внизу карточки — этап, прогресс и отмена.
import {
  Clock,
  Ellipsis,
  FileArchive,
  Gamepad2,
  Layers,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ProjectSummary } from '@shared/projects';
import { cx, ICON, ICON_SM } from '../../design/cx';
import { FloatingWindow } from '../../design/layers/FloatingWindow';
import { Popover } from '../../design/layers/Popover';
import { usePointerTilt } from '../../design/motion/usePointerTilt';
import { Button } from '../../design/primitives/Button';
import { ProgressBar } from '../../design/primitives/Controls';
import { IconButton } from '../../design/primitives/IconButton';
import { Tooltip } from '../../design/primitives/Tooltip';
import { useLocale } from '../../locales/i18n';
import { formatDateTime, relativeTime } from '../../shared/format';
import { lessonAnchor } from '../lessons/anchors';
import { cancelOp, usePacking } from './project-ops';

export function ProjectCard(props: {
  project: ProjectSummary;
  index: number;
  onOpen: () => void;
  onPack: () => void;
  /** Собрать и установить в игру; нет — у игры нет установки. */
  onInstall?: () => void;
  onRemove: () => void;
}) {
  const { t, language } = useLocale();
  const tilt = usePointerTilt({ maxTilt: 6, lift: 4, scale: 1.015 });
  const { project } = props;
  const packing = usePacking(project.id);
  const menuAnchor = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fraction = project.total > 0 ? project.translated / project.total : null;
  const complete = fraction === 1;

  return (
    // Каскад — только сдвигом: внутри матовая пластина, opacity на <li> отрезала бы её
    // размытие до конца анимации. Проявление даёт переход экрана или раздела.
    <li
      className="cascade-move"
      style={{ '--i': Math.min(props.index, 12), '--step': '40ms' } as CSSProperties}
      // Первая карточка — вместе с заголовком списка её обводит урок «Экран игры».
      {...(props.index === 0 ? lessonAnchor('game.projects') : {})}
    >
      <div ref={tilt} className="tilt-host h-full">
        <div className="tilt mat-plate mat-interactive group relative flex h-full w-full flex-col overflow-hidden p-5 text-left">
          <span className="frost-layer frost-blur" aria-hidden />
          <span className="glare" aria-hidden />
          {/* Вся карточка — одна кнопка открытия; меню и отмена лежат поверх неё. */}
          <button
            type="button"
            aria-label={project.name}
            onClick={props.onOpen}
            className="absolute inset-0 z-[1] rounded-[inherit] outline-none focus-visible:shadow-[inset_0_0_0_2px_rgb(255_255_255/0.45)]"
          />
          <span className="relative flex items-start justify-between gap-3">
            <span className="squircle mat-raised size-11 transition-[color,box-shadow,border-color] duration-300 group-hover:border-line-strong group-hover:text-fg group-hover:shadow-[0_0_18px_-6px_rgb(255_255_255/0.35)]">
              <Layers size={20} strokeWidth={1.6} />
            </span>
            <span className="relative z-[2] flex items-center gap-1.5">
              <span className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-caption text-fg-3 uppercase">
                {project.targetLanguage}
              </span>
              <IconButton
                ref={menuAnchor}
                size="sm"
                label={t.projects.actions}
                icon={<Ellipsis {...ICON} />}
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((value) => !value)}
              />
            </span>
          </span>
          <span className="relative mt-4 line-clamp-2 text-title font-semibold text-fg">
            {project.name}
          </span>
          <span className="relative mt-1 flex min-w-0 items-center gap-1.5 text-label text-fg-3">
            {project.sourceMissing ? (
              <Tooltip label={t.projects.sourceMissing}>
                <TriangleAlert {...ICON_SM} className="relative z-[2] flex-none text-warning" />
              </Tooltip>
            ) : (
              <FileArchive {...ICON_SM} className="flex-none" />
            )}
            <span className="truncate font-mono">{project.sourceName}</span>
          </span>
          <span className="relative mt-auto pt-5">
            {packing !== undefined ? (
              <span className="block" role="status" aria-live="polite">
                <span className="mb-1.5 flex items-center justify-between gap-2 text-label">
                  <span className="truncate text-fg-2">
                    {packing.phase === null
                      ? packing.kind === 'install'
                        ? t.projects.installing
                        : t.projects.packing
                      : (t.projects.phases[packing.phase] ?? packing.phase)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="relative z-[2] -my-1"
                    icon={<X {...ICON_SM} />}
                    onClick={() => void cancelOp(packing.opId)}
                  >
                    {t.projects.cancel}
                  </Button>
                </span>
                <ProgressBar
                  value={packing.total > 0 ? packing.done / packing.total : null}
                  label={t.projects.packing}
                />
              </span>
            ) : fraction === null ? (
              <span className="text-label text-fg-3">
                {t.projects.translatedOnly(project.translated)}
              </span>
            ) : (
              <>
                <span className="mb-1.5 flex justify-between text-label">
                  <span className={cx(complete ? 'text-success' : 'text-fg-2')}>
                    {complete
                      ? t.projects.complete
                      : t.projects.progress(project.translated, project.total)}
                  </span>
                  <span className="tabular text-fg-3">{Math.round(fraction * 100)}%</span>
                </span>
                <ProgressBar value={fraction} tone={complete ? 'success' : 'neutral'} />
              </>
            )}
          </span>
          <span className="relative mt-4 flex items-center gap-1.5 border-t border-line-subtle pt-3 text-caption text-fg-4">
            <Clock size={12} strokeWidth={1.8} />
            <span title={formatDateTime(project.updatedAt, language)}>
              {t.projects.updated(relativeTime(project.updatedAt, language))}
            </span>
          </span>
        </div>
      </div>

      <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchor={menuAnchor} width={232}>
        <div className="p-1.5">
          <MenuItem
            icon={<FileArchive {...ICON} />}
            label={t.projects.pack}
            disabled={packing !== undefined}
            onClick={() => {
              setMenuOpen(false);
              props.onPack();
            }}
          />
          {props.onInstall !== undefined && (
            <MenuItem
              icon={<Gamepad2 {...ICON} />}
              label={t.projects.install}
              disabled={packing !== undefined}
              onClick={() => {
                setMenuOpen(false);
                props.onInstall?.();
              }}
            />
          )}
          <MenuItem
            icon={<Trash2 {...ICON} />}
            label={t.projects.remove}
            danger
            disabled={packing !== undefined}
            onClick={() => {
              setMenuOpen(false);
              setConfirming(true);
            }}
          />
        </div>
      </Popover>

      <FloatingWindow
        open={confirming}
        onClose={() => setConfirming(false)}
        size="sm"
        icon={<Trash2 size={20} strokeWidth={1.6} />}
        title={t.projects.removeTitle}
        footer={
          <>
            <Button onClick={() => setConfirming(false)}>{t.common.cancel}</Button>
            <Button
              variant="tinted"
              tone="danger"
              icon={<Trash2 {...ICON_SM} />}
              onClick={() => {
                setConfirming(false);
                props.onRemove();
              }}
            >
              {t.projects.removeConfirm}
            </Button>
          </>
        }
      >
        <p className="text-body text-fg-2">{t.projects.removeText(project.name)}</p>
      </FloatingWindow>
    </li>
  );
}

function MenuItem(props: {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className={cx(
        'flex h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-body transition-colors duration-150 disabled:pointer-events-none disabled:opacity-40',
        props.danger === true
          ? 'text-fg-2 hover:bg-danger/12 hover:text-danger'
          : 'text-fg-2 hover:bg-white/6 hover:text-fg',
      )}
    >
      {props.icon}
      {props.label}
    </button>
  );
}
