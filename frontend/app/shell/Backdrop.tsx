// Фон под всем приложением. Все сцены смонтированы сразу и переключаются кроссфейдом.
// По умолчанию «Жидкое стекло» — графит с нейтральным светом; с настройкой «Арт игры
// на фоне» за панелями появляется размытый арт открытой (или наведённой в хабе) игры.
import type { CSSProperties } from 'react';
import type { GameId } from '@shared/games';
import { GAME_PLUGINS } from '../../games/registry';
import { useStore } from '../../shared/store';
import { sceneStore } from '../scene';
import { useSettings } from '../settings';

type Glow = GameId | 'ultima' | 'graphite';

/** Цвета пятен света (тройки RGB) и их сила. */
const GLOWS: Record<Glow, { tint: string; tint2: string; strength: number }> = {
  graphite: { tint: '255 255 255', tint2: '200 205 220', strength: 0.2 },
  ultima: { tint: '139 92 246', tint2: '79 70 229', strength: 1 },
  bg3: { tint: '214 150 72', tint2: '120 80 200', strength: 1 },
  mysummercar: { tint: '120 200 60', tint2: '230 120 40', strength: 1 },
};

export function Backdrop() {
  const scene = useStore(sceneStore);
  const sceneArt = useSettings().appearance.sceneArt;
  const active: Glow = sceneArt ? (scene ?? 'ultima') : 'graphite';

  return (
    <div className="backdrop" aria-hidden>
      {sceneArt &&
        Object.values(GAME_PLUGINS).map((plugin) => (
          <img
            key={plugin.id}
            src={plugin.art.scene}
            alt=""
            className="backdrop-scene"
            data-active={scene === plugin.id ? '' : undefined}
          />
        ))}
      {(Object.keys(GLOWS) as Glow[]).map((key) => (
        <div
          key={key}
          className="backdrop-glow"
          data-active={key === active ? '' : undefined}
          style={
            {
              '--scene-tint': GLOWS[key].tint,
              '--scene-tint-2': GLOWS[key].tint2,
              '--glow-k': GLOWS[key].strength,
            } as CSSProperties
          }
        />
      ))}
      <div className="backdrop-vignette" />
    </div>
  );
}
