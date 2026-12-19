// Флаги языков перевода (как в 1.x), упрощённые до 20×14: в Windows эмодзи-флаги
// показываются буквами, а картинки ради 13 значков тянуть незачем.
import type { ReactNode } from 'react';

const W = 20;
const H = 14;

const stripes = (colors: readonly string[], vertical = false): ReactNode =>
  colors.map((color, index) =>
    vertical ? (
      <rect
        key={index}
        x={(W / colors.length) * index}
        y={0}
        width={W / colors.length}
        height={H}
        fill={color}
      />
    ) : (
      <rect
        key={index}
        x={0}
        y={(H / colors.length) * index}
        width={W}
        height={H / colors.length}
        fill={color}
      />
    ),
  );

const FLAGS: Record<string, ReactNode> = {
  ru: stripes(['#ffffff', '#1c57a7', '#d52b1e']),
  uk: stripes(['#1f63c6', '#f8d000']),
  de: stripes(['#141414', '#dd0000', '#ffce00']),
  fr: stripes(['#1d4fa3', '#ffffff', '#e1243b'], true),
  it: stripes(['#169b4f', '#ffffff', '#d72a35'], true),
  pl: stripes(['#ffffff', '#dc143c']),
  es: (
    <>
      <rect width={W} height={H} fill="#c60b1e" />
      <rect y={3.5} width={W} height={7} fill="#ffc400" />
    </>
  ),
  pt: (
    <>
      <rect width={W} height={H} fill="#e42518" />
      <rect width={8} height={H} fill="#046a38" />
      <circle cx={8} cy={7} r={2.6} fill="#ffcc29" />
    </>
  ),
  en: (
    <>
      <rect width={W} height={H} fill="#1f3c88" />
      <path d="M0 0L20 14M20 0L0 14" stroke="#ffffff" strokeWidth={2.6} />
      <path d="M0 0L20 14M20 0L0 14" stroke="#cf142b" strokeWidth={1} />
      <path d="M10 0V14M0 7H20" stroke="#ffffff" strokeWidth={4.2} />
      <path d="M10 0V14M0 7H20" stroke="#cf142b" strokeWidth={2.4} />
    </>
  ),
  tr: (
    <>
      <rect width={W} height={H} fill="#e30a17" />
      <circle cx={7.6} cy={7} r={3.6} fill="#ffffff" />
      <circle cx={8.6} cy={7} r={2.9} fill="#e30a17" />
      <circle cx={12.4} cy={7} r={1.2} fill="#ffffff" />
    </>
  ),
  ja: (
    <>
      <rect width={W} height={H} fill="#ffffff" />
      <circle cx={10} cy={7} r={4} fill="#bc002d" />
    </>
  ),
  ko: (
    <>
      <rect width={W} height={H} fill="#ffffff" />
      <path d="M6.6 7a3.4 3.4 0 0 1 6.8 0z" fill="#cd2e3a" />
      <path d="M6.6 7a3.4 3.4 0 0 0 6.8 0z" fill="#0047a0" />
    </>
  ),
  zh: (
    <>
      <rect width={W} height={H} fill="#de2910" />
      <path
        d="M4.5 2.2l.9 2.6h2.7L5.9 6.4l.8 2.6-2.2-1.6-2.2 1.6.8-2.6L.9 4.8h2.7z"
        fill="#ffde00"
      />
    </>
  ),
};

export function Flag(props: { code: string; className?: string }) {
  const flag = FLAGS[props.code];
  return (
    <svg
      width={W}
      height={H}
      viewBox={`0 0 ${W} ${H}`}
      className={props.className}
      aria-hidden
      style={{ borderRadius: 3, flex: 'none', boxShadow: '0 0 0 1px rgb(255 255 255 / 0.12)' }}
    >
      <clipPath id={`flag-${props.code}`}>
        <rect width={W} height={H} rx={3} />
      </clipPath>
      <g clipPath={`url(#flag-${props.code})`}>
        {flag ?? <rect width={W} height={H} fill="rgb(255 255 255 / 0.15)" />}
      </g>
    </svg>
  );
}
