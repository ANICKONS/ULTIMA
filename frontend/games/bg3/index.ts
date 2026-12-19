import type { GamePlugin } from '../contract';
import backdrop from './assets/backdrop.webp';
import poster from './assets/poster.webp';
import scene from './assets/scene.webp';

export const bg3: GamePlugin = {
  id: 'bg3',
  palette: 'bg3',
  shortName: 'BG3',
  art: { poster, backdrop, scene },
};
