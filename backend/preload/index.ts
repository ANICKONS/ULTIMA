// Preload работает в sandbox: доступны только `electron` (contextBridge, ipcRenderer,
// webUtils) и урезанный `process`. Наружу выходит только мост `window.ultima`.

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { createBridge } from './bridge';

contextBridge.exposeInMainWorld(
  'ultima',
  createBridge(ipcRenderer, (file) =>
    // frontend передаёт настоящий File из события drop.
    webUtils.getPathForFile(file as File),
  ),
);
