import type { GamePlugin } from '../contract';
import backdrop from './assets/backdrop.webp';
import poster from './assets/poster.webp';
import scene from './assets/scene.webp';

export const mysummercar: GamePlugin = {
  id: 'mysummercar',
  palette: 'mysummercar',
  shortName: 'MSC',
  art: { poster, backdrop, scene },
};
