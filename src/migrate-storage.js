// Migrate sessions, language, navigation and unsynced whiteboard drafts
// on this origin only. Do not overwrite state from a newer tab.
for (const key of Object.keys(localStorage)) {
  if (!/^wikicrew(?:$|Language$|-(?:sidebar|section|tree|draft):)/.test(key))
    continue
  const next = 'wikigent' + key.slice('wikicrew'.length)
  try {
    const value = localStorage.getItem(key)
    if (value === null) continue
    if (localStorage.getItem(next) === null) localStorage.setItem(next, value)
    if (!key.startsWith('wikicrew-draft:') || localStorage.getItem(next) === value)
      localStorage.removeItem(key)
  } catch {
    // Preserve the original entry if the browser rejects the write.
  }
}
