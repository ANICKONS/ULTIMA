import { useResource } from '@shared/useResource.js'
import { getAppInfo } from './api/app.js'

let request = null

/** One `app:info` request per session; a failure is retried on the next call. */
function loadOnce() {
  request ??= getAppInfo().catch((error) => {
    request = null
    throw error
  })
  return request
}

/**
 * App info with the build-time version as a fallback until `app:info` answers.
 * @returns {{ version: string, info: import('./api/app.js').AppInfo | undefined }}
 */
export function useAppInfo() {
  const { data } = useResource('app:info', loadOnce)
  return { version: data?.version ?? __APP_VERSION__, info: data }
}
