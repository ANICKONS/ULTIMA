// ─────────────────────────────────────────────────────────────────────────────
//  core/ipc/contract.js — the IPC contract between renderer and main.
//
//  Pure data, no requires: the sandboxed preload bundles this file, and main
//  uses it to validate every payload (core/ipc/validate.js).
//
//  Field schema: a type name ('gameId' | 'toolId' | 'string' | 'bool' | 'url')
//  or { type, optional?, nullable?, values?, keys?, partial?, pattern?, maxLength? }.
//  An invoke channel maps to the schema of its payload object's keys, or null
//  when it takes no payload.
// ─────────────────────────────────────────────────────────────────────────────

const GAME = 'gameId';
const TOOL = 'toolId';

/** Patch accepted by settings:update (deep-merged; known keys only). */
const SETTINGS_PATCH = {
  type: 'object',
  partial: true,
  keys: {
    general: {
      type: 'object',
      partial: true,
      keys: {
        appLanguage: { type: 'enum', values: ['ru', 'en'] },
        selectedGame: { type: 'gameId', nullable: true },
        sidebarCollapsed: 'bool',
        dock: { type: 'object', partial: true, keys: { projects: 'bool', editor: 'bool' } },
        autoUpdateEnabled: 'bool',
      },
    },
  },
};

const invoke = {
  'app:info': null,
  'shell:openExternal': { url: 'url' },
  'settings:get': null,
  'settings:update': { patch: SETTINGS_PATCH },
  'games:list': null,
  'integration:status': { gameId: GAME },
  'integration:detectGamePath': { gameId: GAME },
  'integration:pickGamePath': { gameId: GAME },
  'integration:clearGamePath': { gameId: GAME },
  'integration:pickModOrganizer': { gameId: GAME },
  'tools:install': { gameId: GAME, toolId: TOOL },
  'tools:cancel': { gameId: GAME, toolId: TOOL },
  'tools:remove': { gameId: GAME, toolId: TOOL },
  'projects:list': { gameId: GAME },
};

/** Fire-and-forget renderer → main messages (no payload). */
const send = ['window:minimize', 'window:toggleMaximize', 'window:close'];

/** Main → renderer events. */
const events = ['tools:progress', 'window:closeRequested', 'window:maximizedChanged'];

/** Hosts shell:openExternal may open (https only). */
const EXTERNAL_URL_HOSTS = [
  'github.com',
  'discord.gg',
  'discord.com',
  'boosty.to',
  'nexusmods.com',
  'www.nexusmods.com',
  'ko-fi.com',
];

module.exports = { invoke, send, events, EXTERNAL_URL_HOSTS, SETTINGS_PATCH };
