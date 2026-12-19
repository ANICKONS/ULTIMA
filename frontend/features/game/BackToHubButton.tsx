// «Вернуться в хаб» в шапке игры: стеклянный сквиркл с закрытой дверью, в пару к кнопке
// интеграции справа. При наведении (и фокусе с клавиатуры) он плавно раскрывается в
// кнопку с подписью, а дверь открывается.
import { DoorClosed, DoorOpen } from 'lucide-react';
import { navigate } from '../../app/navigation';
import { ICON_LG } from '../../design/cx';
import { useT } from '../../locales/i18n';
import { lessonAnchor } from '../lessons/anchors';

export function BackToHubButton() {
  const t = useT();
  return (
    <button
      type="button"
      {...lessonAnchor('game.hub')}
      aria-label={t.game.backToHub}
      className="chip-glass chip-expand flex h-11 items-center rounded-[14px] text-body font-medium text-fg-2 transition-colors duration-300 hover:text-fg focus-visible:text-fg"
      onClick={() => navigate({ name: 'hub' })}
    >
      {/* Размытый слой шире раскрытой кнопки и не меняется; раскрытие — это обрезка
          краёв кнопки (правило «призрака», materials.css). */}
      <span className="chip-glass-layer" aria-hidden />
      <span className="chip-glass-hover" aria-hidden />
      <span className="chip-expand-ring" aria-hidden />
      {/* Значки сменяются на месте, без сдвига: только прозрачность и лёгкий масштаб. */}
      <span className="relative grid size-11 flex-none place-items-center">
        <DoorClosed {...ICON_LG} className="chip-expand-icon" data-icon="rest" />
        <DoorOpen {...ICON_LG} className="chip-expand-icon" data-icon="active" />
      </span>
      {/* Отступ справа — внутри обрезаемой колонки, иначе свёрнутая кнопка была бы шире. */}
      <span className="chip-expand-label" aria-hidden>
        <span>
          <span className="block pr-[18px]">{t.game.backToHub}</span>
        </span>
      </span>
    </button>
  );
}
