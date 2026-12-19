// Искра — помощница ULTIMA: четырёхлучевая звезда из знака программы внутри его разомкнутого
// кольца с иглой. Та же, что в окне установки (setup/ui/iskra.js): лица и формы совпадают.
// Анимации (парит, моргает, кольцо вращается) — в styles/iskra.css.
import { useId } from 'react';
import { cx } from '../cx';

export type IskraMood = 'idle' | 'happy' | 'think' | 'wink' | 'wow' | 'sad';

const INK = '#17151f';
const CHEEK = '#f0abfc';

function Cheeks(props: { opacity: number; y?: number }) {
  const y = props.y ?? 66;
  return (
    <>
      <circle cx="47" cy={y} r="2.6" fill={CHEEK} opacity={props.opacity} />
      <circle cx="73" cy={y} r="2.6" fill={CHEEK} opacity={props.opacity} />
    </>
  );
}

const stroke = (width: number) =>
  ({ fill: 'none', stroke: INK, strokeWidth: width, strokeLinecap: 'round' }) as const;

function Face({ mood }: { mood: IskraMood }) {
  switch (mood) {
    case 'happy':
      return (
        <>
          <path d="M50.5 60 Q53.5 55 56.5 60" {...stroke(2.6)} />
          <path d="M63.5 60 Q66.5 55 69.5 60" {...stroke(2.6)} />
          <path d="M56.5 66 Q60 69.5 63.5 66" {...stroke(2.2)} />
          <Cheeks opacity={0.7} y={65} />
        </>
      );
    case 'think':
      return (
        <>
          <rect x="54" y="52" width="5" height="9" rx="2.5" fill={INK} />
          <rect x="65.5" y="52" width="5" height="9" rx="2.5" fill={INK} />
          <path d="M57 67 L63 66" {...stroke(2)} />
          <g className="iskra-dots">
            <circle cx="74" cy="47" r="1.6" fill="#fff" opacity=".85" />
            <circle cx="79" cy="41.5" r="2.2" fill="#fff" opacity=".65" />
            <circle cx="84.5" cy="35.5" r="2.8" fill="#fff" opacity=".45" />
          </g>
        </>
      );
    case 'wink':
      return (
        <>
          <rect x="51" y="53" width="5.5" height="10" rx="2.75" fill={INK} />
          <path d="M63.5 59 Q66.5 56 69.5 59" {...stroke(2.6)} />
          <path d="M55.5 66 Q60 70 64.5 66" {...stroke(2.2)} />
          <Cheeks opacity={0.6} />
        </>
      );
    case 'wow':
      return (
        <>
          <circle cx="53.5" cy="57" r="3.6" fill={INK} />
          <circle cx="66.5" cy="57" r="3.6" fill={INK} />
          <ellipse cx="60" cy="67" rx="2.6" ry="3.2" fill={INK} />
        </>
      );
    case 'sad':
      return (
        <>
          <path d="M50 52.5 L56.5 50.5" {...stroke(1.8)} />
          <path d="M63.5 50.5 L70 52.5" {...stroke(1.8)} />
          <rect x="51.5" y="55" width="5" height="8" rx="2.5" fill={INK} />
          <rect x="63.5" y="55" width="5" height="8" rx="2.5" fill={INK} />
          <path d="M56.5 69 Q60 66 63.5 69" {...stroke(2.2)} />
          <Cheeks opacity={0.4} />
        </>
      );
    default:
      return (
        <>
          <g className="iskra-blink">
            <rect x="51" y="53" width="5.5" height="10" rx="2.75" fill={INK} />
            <rect x="63.5" y="53" width="5.5" height="10" rx="2.75" fill={INK} />
          </g>
          <Cheeks opacity={0.55} />
        </>
      );
  }
}

export function Iskra(props: {
  mood?: IskraMood;
  size?: number;
  /** Без кольца и иглы: маленький значок рядом с текстом. */
  bare?: boolean;
  className?: string;
}) {
  const mood = props.mood ?? 'idle';
  const size = props.size ?? 48;
  // Свои id градиента и свечения у каждой Искры на экране.
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={cx('iskra', props.className)}
      data-mood={mood}
      aria-hidden
    >
      <defs>
        <radialGradient id={`${id}b`} cx="50%" cy="42%" r="60%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#e9e3ff" />
          <stop offset="100%" stopColor="#c4b5fd" />
        </radialGradient>
        <filter id={`${id}g`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" result="b" />
          <feColorMatrix
            in="b"
            type="matrix"
            values="0 0 0 0 0.65  0 0 0 0 0.55  0 0 0 0 0.98  0 0 0 0.9 0"
          />
          <feMerge>
            <feMergeNode />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      {props.bare !== true && (
        <>
          <g className="iskra-ring">
            <circle
              cx="60"
              cy="60"
              r="47"
              fill="none"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="2.2"
              strokeDasharray="232 63"
              strokeLinecap="round"
              transform="rotate(-150 60 60)"
            />
          </g>
          <line
            x1="92"
            y1="28"
            x2="112"
            y2="8"
            stroke="rgba(255,255,255,0.7)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <line
            x1="28"
            y1="92"
            x2="16"
            y2="104"
            stroke="rgba(255,255,255,0.5)"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </>
      )}
      <g className="iskra-float">
        <path
          d="M60 14 C63 40 70 54 104 60 C70 66 63 80 60 106 C57 80 50 66 16 60 C50 54 57 40 60 14 Z"
          fill={`url(#${id}b)`}
          filter={`url(#${id}g)`}
        />
        {/* Новое настроение — новое лицо: оно проявляется (iskra.css). */}
        <g key={mood} className="iskra-face">
          <Face mood={mood} />
        </g>
      </g>
    </svg>
  );
}
