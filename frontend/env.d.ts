/// <reference types="vite/client" />

/** `true` в сборке для браузера (`npm run dev:web`): вместо моста preload работает заглушка. */
declare const __ULTIMA_WEB__: boolean;

declare module '*.webp' {
  const src: string;
  export default src;
}
