import { useCallback, useEffect, useEffectEvent, useState } from 'react'

/**
 * Loads async data for a key. A response that arrives after the key changed is dropped, so a
 * slow answer for game A never shows up while game B is selected.
 * @template T
 * @param {string | null} key         null skips loading
 * @param {() => Promise<T>} fetcher  reads the same inputs that `key` describes
 * @returns {{ data: T | undefined, error: unknown, loading: boolean, reload: () => void }}
 */
export function useResource(key, fetcher) {
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState(/** @type {{ key: string, data?: T, error?: unknown } | null} */ (null))
  const requestKey = key === null ? null : `${key}#${nonce}`
  const load = useEffectEvent(() => fetcher())

  useEffect(() => {
    if (requestKey === null) return undefined
    let current = true
    load().then(
      (data) => current && setResult({ key: requestKey, data }),
      (error) => current && setResult({ key: requestKey, error }),
    )
    return () => {
      current = false
    }
  }, [requestKey])

  const reload = useCallback(() => setNonce((value) => value + 1), [])
  const fresh = result !== null && result.key === requestKey
  // While a reload for the same key is in flight, keep showing the previous data.
  const sameKey = result !== null && key !== null && result.key.startsWith(`${key}#`)
  return {
    data: sameKey ? result.data : undefined,
    error: fresh ? result.error : undefined,
    loading: requestKey !== null && !fresh,
    reload,
  }
}
