import { v1 } from '../compat.mjs'
// Migrate sessions, language, navigation and unsynced whiteboard drafts
// on this origin only. Do not overwrite state from a newer tab.
for (const key of Object.keys(localStorage)) {
  if (
    !key.startsWith(v1) ||
    !/^(?:$|Language$|-(?:sidebar|section|tree|draft):)/.test(
      key.slice(v1.length),
    )
  )
    continue
  const next = 'wikigent' + key.slice(v1.length)
  try {
    const value = localStorage.getItem(key)
    if (value === null) continue
    if (localStorage.getItem(next) === null) localStorage.setItem(next, value)
    if (!key.startsWith(v1 + '-draft:') || localStorage.getItem(next) === value)
      localStorage.removeItem(key)
  } catch {
    // Preserve the original entry if the browser rejects the write.
  }
}
