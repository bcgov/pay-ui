interface Entry<T> {
  at: number
  promise: Promise<T>
}

const entries = new Map<string, Entry<unknown>>()

/**
 * Caches the result of a slow build (warehouse queries, CAS calls) per key, in this server instance.
 * Callers arriving while a build runs share it. A failed build is not cached. `refresh` rebuilds now.
 */
export function cachedBuild<T>(key: string, ttlMs: number, build: () => Promise<T>, refresh = false): Promise<T> {
  const cached = entries.get(key) as Entry<T> | undefined
  if (cached && !refresh && Date.now() - cached.at < ttlMs) {
    return cached.promise
  }
  const promise = build()
  entries.set(key, { at: Date.now(), promise })
  promise.catch(() => {
    if (entries.get(key)?.promise === promise) {
      entries.delete(key)
    }
  })
  return promise
}
