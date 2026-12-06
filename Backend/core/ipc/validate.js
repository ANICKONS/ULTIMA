// ─────────────────────────────────────────────────────────────────────────────
//  core/ipc/validate.js — tiny schema validators for IPC payloads.
//
//  Interprets the field schemas of core/ipc/contract.js. Every failure is an
//  AppError('VALIDATION') whose details name the offending path.
// ─────────────────────────────────────────────────────────────────────────────
const { AppError } = require('../errors');
const { EXTERNAL_URL_HOSTS } = require('./contract');

const DEFAULT_MAX_LENGTH = 4096;
const TOOL_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const URL_MAX_LENGTH = 2048;
const ALLOWED_HOSTS = new Set(EXTERNAL_URL_HOSTS);

/**
 * @typedef {Object} ValidationContext
 * @property {(id: string) => boolean} isGameId  registry lookup
 */

function reject(where, reason) {
  return new AppError('VALIDATION', `Invalid ${where || 'payload'}: ${reason}`, { path: where || '', reason });
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function normalizeSchema(schema) {
  return typeof schema === 'string' ? { type: schema } : schema;
}

function checkString(value, schema, where) {
  if (typeof value !== 'string') throw reject(where, 'expected a string');
  if (value.length > (schema.maxLength ?? DEFAULT_MAX_LENGTH)) throw reject(where, 'string too long');
  if (schema.pattern && !schema.pattern.test(value)) throw reject(where, 'bad format');
  return value;
}

/** https URL whose host is on the allowlist. @returns {string} normalized href */
function checkUrl(value, where) {
  if (typeof value !== 'string' || value.length > URL_MAX_LENGTH) throw reject(where, 'expected a URL');
  let url;
  try {
    url = new URL(value);
  } catch {
    throw reject(where, 'expected a URL');
  }
  if (url.protocol !== 'https:') throw reject(where, 'only https URLs are allowed');
  if (url.username || url.password) throw reject(where, 'credentials in URL are not allowed');
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) throw reject(where, `host ${url.hostname} is not allowed`);
  return url.href;
}

function checkObject(value, schema, ctx, where) {
  if (!isPlainObject(value)) throw reject(where, 'expected an object');
  const keys = schema.keys || {};
  for (const key of Object.keys(value)) {
    if (!Object.prototype.hasOwnProperty.call(keys, key)) throw reject(where ? `${where}.${key}` : key, 'unknown key');
  }
  const out = {};
  for (const [key, fieldSchema] of Object.entries(keys)) {
    const field = normalizeSchema(fieldSchema);
    const childPath = where ? `${where}.${key}` : key;
    if (value[key] === undefined) {
      if (schema.partial || field.optional) continue;
      throw reject(childPath, 'required');
    }
    out[key] = validateValue(field, value[key], ctx, childPath);
  }
  return out;
}

/**
 * Validate one value against a field schema; returns the normalized value.
 * @param {string|object} schema
 * @param {unknown} value
 * @param {ValidationContext} ctx
 * @param {string} [where] dotted path for error messages
 */
function validateValue(schema, value, ctx, where = '') {
  const s = normalizeSchema(schema);
  if (value === null && s.nullable) return null;
  switch (s.type) {
    case 'string': return checkString(value, s, where);
    case 'bool':
      if (typeof value !== 'boolean') throw reject(where, 'expected a boolean');
      return value;
    case 'enum':
      if (!s.values.includes(value)) throw reject(where, `expected one of ${s.values.join(', ')}`);
      return value;
    case 'gameId':
      if (typeof value !== 'string' || !ctx?.isGameId?.(value)) throw reject(where, 'unknown game');
      return value;
    case 'toolId': return checkString(value, { pattern: TOOL_ID_PATTERN }, where);
    case 'url': return checkUrl(value, where);
    case 'object': return checkObject(value, s, ctx, where);
    default: throw new AppError('INTERNAL', `Unknown schema type ${s.type}`);
  }
}

/**
 * Validate an invoke payload against its channel schema (contract.invoke[ch]).
 * `null` schema: payload must be absent (undefined/null) or an empty object.
 * @param {object|null} argsSchema
 * @param {unknown} payload
 * @param {ValidationContext} ctx
 * @returns {object|null}
 */
function validatePayload(argsSchema, payload, ctx) {
  if (argsSchema === null) {
    if (payload === undefined || payload === null) return null;
    if (isPlainObject(payload) && Object.keys(payload).length === 0) return null;
    throw reject('', 'this channel takes no payload');
  }
  return checkObject(payload, { type: 'object', keys: argsSchema }, ctx, '');
}

module.exports = { validateValue, validatePayload, checkUrl, isPlainObject };
