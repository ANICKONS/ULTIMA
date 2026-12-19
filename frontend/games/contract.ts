// Плагин игры во frontend: то, что backend не знает, — арт и палитра. Возможности игры
// (разделы, поля мода, фильтры редактора) frontend берёт из GameDescriptor.features, а
// компоненты-слоты для особых случаев (UUID мода BG3, режимы сборки MSC) добавятся сюда
// на этапах «Редактор» и «Сборка».
import type { GameId } from '@shared/games';

export interface GamePlugin {
  id: GameId;
  /** Значение `data-game`: цвет игры в токенах (styles/tokens.css). */
  palette: string;
  /** Короткое имя для хлебных крошек и узких мест. */
  shortName: string;
  art: {
    /** Капсула 2:3. */
    poster: string;
    /** Арт шапки игры. */
    backdrop: string;
    /** Маленькая размытая копия арта: фон «Жидкого стекла». */
    scene: string;
  };
}
