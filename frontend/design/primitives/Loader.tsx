// Загрузка как в 1.x: тонкое кольцо, которое бежит по кругу, заголовок, этап и три точки.
import type { ReactNode } from 'react';

export function Loader(props: { title: ReactNode; text: ReactNode; children?: ReactNode }) {
  return (
    <div
      className="flex flex-col items-center px-4 pt-4 pb-2 text-center"
      role="status"
      aria-live="polite"
    >
      <span className="loader-ring" aria-hidden />
      <p className="mt-6 text-title font-semibold text-fg">{props.title}</p>
      {/* Этап меняется с проявлением: ключ пересоздаёт строку. */}
      <p
        key={String(props.text)}
        className="loader-text mt-2 min-h-[1lh] max-w-[300px] text-body text-fg-2"
      >
        {props.text}
      </p>
      <span className="loader-dots mt-5" aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {props.children}
    </div>
  );
}
