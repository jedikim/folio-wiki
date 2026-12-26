import { compatible } from './compat.mjs'
// Shared matching rules for the server and unlocked browser-only attachments.
export const fold = (value) => value.normalize('NFC').toLowerCase()
export function parseTags(text) {
  const tags = new Map()
  for (const item of text.normalize('NFC').split(/[\s,#＃]+/u)) {
    if (item && !tags.has(fold(item))) tags.set(fold(item), item)
  }
  return [...tags.values()]
}
export const byTag = (query, tags) => tags || /^[#＃]/u.test(query.trim())
export function matchesTags(doc, terms) {
  const tags = doc.tags.map(fold)
  return tags.length > 0 && terms.every((term) => tags.includes(fold(term)))
}
export const byTitle = (d, q) =>
  [d.title, d.owner, d.ownerDisplayName || ''].some((value) =>
    fold(value).includes(q),
  )
export function fileHit(path, bytes, q) {
  // Name matches include binary files. Never turn binary bytes into previews.
  const name = fold(path).includes(q)
  if (!bytes.includes(0)) {
    let text
    try {
      text = new TextDecoder('utf-8', { fatal: true })
        .decode(bytes)
        .normalize('NFC')
    } catch {}
    if (text) {
      if (/\.md(?:own|x)?$|\.markdown$/i.test(path))
        text = text.replace(
          compatible(
            /!\[Encrypted\]\(#wikigent-encrypted-[^\s)]*\)|WC1:[A-Za-z0-9+/=:]+/gi,
          ),
          '',
        )
      const at = fold(text).indexOf(q)
      if (at >= 0) {
        const start = Math.max(0, at - 42),
          end = at + q.length + 72
        return {
          path,
          snippet:
            (start ? '…' : '') +
            text.slice(start, end).replace(/\s+/gu, ' ') +
            (end < text.length ? '…' : ''),
        }
      }
    }
  }
  return name ? { path } : null
}
