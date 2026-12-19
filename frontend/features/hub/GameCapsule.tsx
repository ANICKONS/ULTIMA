// Капсула игры в хабе (как в библиотеке Steam): обложка 2:3 с наклоном за курсором,
// проезжающей полосой блика и свечением цвета игры. При открытии игры обложка перелетает
// в шапку игры (view-transition-name) и обратно.
import type { CSSProperties } from 'react';
import type { Game } from '../../app/games';
import { GAME_ART_TRANSITION } from '../../app/navigation';
import { sceneStore } from '../../app/scene';
import { cx } from '../../design/cx';
import { usePointerTilt } from '../../design/motion/usePointerTilt';
import { Badge, StatusDot } from '../../design/primitives/Controls';
import { useT } from '../../locales/i18n';

export const CAPSULE_WIDTH =
  'w-[176px] [@media(min-height:700px)]:w-[200px] [@media(min-height:820px)]:w-[228px]';

export function GameCapsule(props: {
  game: Game;
  index: number;
  last: boolean;
  /** Обложка этой игры участвует в переходе экрана (возврат из игры). */
  morph: boolean;
  /** Каскад появления — только при первом входе в хаб, не при возврате из игры. */
  cascade: boolean;
  onOpen: (element: HTMLElement) => void;
}) {
  const t = useT();
  const { descriptor, plugin } = props.game;
  const tilt = usePointerTilt({ maxTilt: 9, lift: 12, scale: 1.035, perspective: 900 });

  return (
    <li
      className={cx(props.cascade && 'cascade')}
      style={{ '--i': props.index + 2, '--step': '80ms' } as CSSProperties}
    >
      <button
        ref={tilt}
        type="button"
        data-game={plugin.palette}
        className={cx(
          'capsule-host tilt-host group flex flex-col text-left outline-none',
          CAPSULE_WIDTH,
        )}
        onPointerEnter={() => sceneStore.set(descriptor.id)}
        onFocus={() => sceneStore.set(descriptor.id)}
        onClick={(event) => props.onOpen(event.currentTarget)}
      >
        {/* В переходе экрана летит вся рамка капсулы со скруглением, обводкой и тенью.
            Если лететь одной картинкой, она была квадратной, а на месте назначения
            до конца анимации оставалась пустая рамка. */}
        <span
          data-tilt-frame
          data-vt-morph
          className="tilt capsule block aspect-[2/3] w-full"
          style={props.morph ? { viewTransitionName: GAME_ART_TRANSITION } : undefined}
        >
          <img
            src={plugin.art.poster}
            alt=""
            draggable={false}
            className="capsule-art absolute inset-0 size-full rounded-card object-cover"
          />
          <span className="capsule-sweep" aria-hidden />
          {props.last && (
            <span className="absolute top-2.5 left-2.5">
              <Badge tone="game" solid icon={<StatusDot tone="game" />}>
                {t.hub.last}
              </Badge>
            </span>
          )}
        </span>
        <span className="mt-3.5 block truncate px-0.5 text-body-lg font-semibold text-fg transition-colors group-hover:text-white">
          {descriptor.name}
        </span>
      </button>
    </li>
  );
}
