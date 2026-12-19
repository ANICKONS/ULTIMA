// Зона открытия мода (как в 1.x): небольшая матовая карточка по центру рабочей зоны —
// перетащить файл или нажать. Подсвечивается белым при наведении и перетаскивании,
// с мягким свечением. Пока мод открывается, поверх экрана — окно загрузки.
import { FolderOpen } from 'lucide-react';
import { useState } from 'react';
import { cx } from '../../design/cx';
import { useT } from '../../locales/i18n';

const SHELL =
  'mat-well relative isolate mx-auto flex min-h-[220px] w-full max-w-[300px] flex-col items-center justify-center rounded-card bg-transparent px-6 py-6 text-center';

export function DropZone(props: {
  extensions: readonly string[];
  onOpen: (file: File | null) => void;
}) {
  const t = useT();
  const [over, setOver] = useState(false);

  return (
    <button
      type="button"
      onClick={() => props.onOpen(null)}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        props.onOpen(event.dataTransfer.files[0] ?? null);
      }}
      className={cx(
        'group transition-[border-color,box-shadow] duration-300',
        SHELL,
        'hover:border-white/30',
        over && 'border-white/60 shadow-[0_0_32px_rgb(255_255_255/0.07)]',
      )}
    >
      {/* Размытие — на неподвижном слое; наведение и перетаскивание подсвечивают слой над
          ним (только прозрачность), а рамку и свечение рисует сама кнопка. */}
      <span className="frost-layer mat-frost" aria-hidden />
      <span
        aria-hidden
        className={cx(
          'frost-layer bg-white/4 opacity-0 transition-opacity duration-300 group-hover:opacity-100',
          over && 'bg-white/6 opacity-100 shadow-[inset_0_0_24px_rgb(255_255_255/0.05)]',
        )}
      />
      <span
        className={cx(
          'squircle mat-raised size-12 text-fg-2 transition-[transform,color] duration-300 ease-spring group-hover:-translate-y-0.5 group-hover:text-fg',
          over && 'scale-110 text-fg',
        )}
      >
        <FolderOpen size={22} strokeWidth={1.6} />
      </span>
      <span className="mt-4 block text-body-lg font-semibold text-fg">
        {over ? t.projects.dropActive : t.projects.dropTitle}
      </span>
      <span className="mt-1 block text-label text-fg-3">{t.projects.dropHint}</span>
      <span className="mt-4 flex gap-1.5">
        {props.extensions.map((extension) => (
          <span
            key={extension}
            className="mat-raised rounded-sm px-2 py-0.5 font-mono text-caption tracking-wider text-fg-3 uppercase"
          >
            {extension.slice(1)}
          </span>
        ))}
      </span>
    </button>
  );
}
