type Entry = { expires: number; value: Promise<unknown> };
const entries = new Map<string, Entry>();
let revision = 0;

export function invalidateReadCache() {
  revision++;
  entries.clear();
}

export function readCacheRevision() {
  return revision;
}

export function cachedRead<T>(key: string, read: () => Promise<T>, lifetime = 30_000): Promise<T> {
  const existing = entries.get(key);
  if (existing && existing.expires > Date.now()) return existing.value as Promise<T>;

  const generation = revision;
  const entry: Entry = { expires: Infinity, value: Promise.resolve() };
  entry.value = Promise.resolve()
    .then(read)
    .then((value) => {
      if (revision === generation && entries.get(key) === entry)
        entry.expires = value == null ? 0 : Date.now() + lifetime;
      return value;
    })
    .catch((error) => {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    });
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > 40) entries.delete(entries.keys().next().value!);
  return entry.value as Promise<T>;
}
