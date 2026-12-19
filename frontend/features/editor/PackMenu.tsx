// «Упаковать» в шапке редактора. У игры с установкой (`features.install`) кнопка открывает меню:
// собрать архивом или сразу в игру; у MSC (`packModes`) ещё — перевод внутри копии DLL. Идея окна сборки MSC из 1.x, но короче:
// два пункта по строке пояснения, без отдельного окна. Стрелки переключают пункты, Enter
// выбирает, Esc закрывает. Последний выбор в этом сеансе получает фокус первым.
import { ChevronDown, FileArchive, FileCode2, Gamepad2, PackageCheck } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cx, ICON, ICON_SM, toneClass, type Tone } from '../../design/cx';
import { Popover } from '../../design/layers/Popover';
import { Button } from '../../design/primitives/Button';
import { useT } from '../../locales/i18n';
import { lessonAnchor } from '../lessons/anchors';

export type PackTarget = 'zip' | 'replace' | 'game';

let lastTarget: PackTarget = 'zip';

export function PackMenu(props: {
  /** У игры есть установка в игру; нет — кнопка сразу собирает архив. */
  install: boolean;
  /** Способы сборки игры (MSC: таблица и копия DLL); пусто — один способ. */
  modes: readonly string[];
  /** Сборка недоступна (нет инструментов): вместо меню — панель интеграции. */
  onBlocked?: () => void;
  /** Свои подписи пунктов (экран сборки: «В MO2» вместо «В игру»). */
  labels?: Partial<Record<'zip' | 'game', { title: string; text: string }>>;
  disabled?: boolean;
  onPick: (target: PackTarget) => void;
}) {
  const t = useT();
  const anchor = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // MSC: основной способ — таблица для патчера MSCLoc API.
  const table = props.modes.includes('patch');

  // Фокус на последний выбор, когда меню появилось.
  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => {
      menu.current?.querySelector<HTMLButtonElement>(`[data-target="${lastTarget}"]`)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const pick = (target: PackTarget) => {
    lastTarget = target;
    setOpen(false);
    props.onPick(target);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const items = [
      ...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? at + 1 : at - 1;
    items[(next + items.length) % items.length]?.focus();
  };

  return (
    <>
      <Button
        ref={anchor}
        variant="tinted"
        tone="info"
        className={cx('h-10', props.install ? 'pr-3.5 pl-5' : 'px-5')}
        icon={<PackageCheck {...ICON_SM} />}
        iconRight={
          props.install ? (
            <ChevronDown
              {...ICON_SM}
              className={cx(
                '-mr-0.5 opacity-70 transition-transform duration-200',
                open && 'rotate-180',
              )}
            />
          ) : undefined
        }
        disabled={props.disabled}
        {...lessonAnchor('editor.pack')}
        aria-haspopup={props.install ? 'menu' : undefined}
        aria-expanded={props.install ? open : undefined}
        onClick={() => {
          if (props.onBlocked !== undefined) props.onBlocked();
          else if (props.install) setOpen((value) => !value);
          else props.onPick('zip');
        }}
      >
        {t.editor.pack}
      </Button>
      {props.install && (
        <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} width={296}>
          <div
            ref={menu}
            role="menu"
            aria-label={t.editor.pack}
            {...lessonAnchor('editor.packMenu')}
            className="space-y-0.5 p-1.5"
            onKeyDown={onKeyDown}
          >
            <PackOption
              target="zip"
              tone="info"
              icon={<FileArchive {...ICON} />}
              title={props.labels?.zip?.title ?? (table ? t.editor.packTable : t.editor.packZip)}
              text={
                props.labels?.zip?.text ?? (table ? t.editor.packTableText : t.editor.packZipText)
              }
              onPick={pick}
            />
            {props.modes.includes('replace') && (
              <PackOption
                target="replace"
                tone="warning"
                icon={<FileCode2 {...ICON} />}
                title={t.editor.packReplace}
                text={t.editor.packReplaceText}
                onPick={pick}
              />
            )}
            <PackOption
              target="game"
              tone="success"
              icon={<Gamepad2 {...ICON} />}
              title={props.labels?.game?.title ?? t.editor.packGame}
              text={
                props.labels?.game?.text ??
                (table ? t.editor.packGameTableText : t.editor.packGameText)
              }
              onPick={pick}
            />
          </div>
        </Popover>
      )}
    </>
  );
}

function PackOption(props: {
  target: PackTarget;
  tone: Tone;
  icon: ReactNode;
  title: string;
  text: string;
  onPick: (target: PackTarget) => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-target={props.target}
      className={cx('menu-choice', toneClass(props.tone))}
      onClick={() => props.onPick(props.target)}
    >
      <span className="menu-choice-icon">{props.icon}</span>
      <span className="min-w-0">
        <span className="block text-body font-medium text-fg">{props.title}</span>
        <span className="block truncate text-caption text-fg-3">{props.text}</span>
      </span>
    </button>
  );
}
