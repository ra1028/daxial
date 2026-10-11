import { useCallback, useEffect, useState } from 'react'
import type { KeyboardStore } from '../app/keyboard-store'
import type { DeviceSession } from '../device/session'

/**
 * Data a feature screen reads from the keyboard. It is read again whenever the
 * store's revision changes, which is how a shared Save or Discard reaches it.
 */
export function useDeviceData<T>(
  store: KeyboardStore,
  revision: number,
  load: (session: DeviceSession) => Promise<T>,
): { data: T | undefined; reload(): Promise<void> } {
  const [data, setData] = useState<T>()
  // `load` is expected to be a stable module-level function.
  const reload = useCallback(async () => {
    const next = await store.use(load)
    if (next !== undefined) setData(next)
  }, [store, load])

  useEffect(() => {
    let stale = false
    void store.use(load).then((next) => {
      if (!stale && next !== undefined) setData(next)
    })
    return () => {
      stale = true
    }
  }, [store, load, revision])

  return { data, reload }
}
