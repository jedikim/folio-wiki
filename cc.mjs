import { compatible, v1 } from './compat.mjs'
import { anchorOffset, occurrence } from './anchors.mjs'
import { fromMarkdown } from 'mdast-util-from-markdown'

// Only the web review API serves the internal Markdown representation.
// A single HTML comment holds the entire conversation as a tree.
const markers = ['wikigent', v1, 'folio'].map(
  (brand) => '<!-- [CC] {"' + brand + '":1,',
)
export function stripPrivate(bytes, check) {
  if (!markers.some((marker) => bytes.includes(marker))) return bytes
  const text = bytes
    .toString('utf8')
    .replace(
      compatible(
        /<!-- \[CC\] \{"(?:wikigent|folio)":1,[^<>\r\n]*?\} \[\/CC\] -->/g,
      ),
      '',
    )
  check(
    !markers.some((marker) => text.includes(marker)),
    400,
    '손상된 CC 주석을 확인하세요.',
  )
  return Buffer.from(text)
}
function serialize(data) {
  const json = JSON.stringify({ wikigent: 1, ...data })
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('--', '\\u002d\\u002d')
    .replaceAll('|', '\\u007c')
  return '<!-- [CC] ' + json + ' [/CC] -->'
}
export const mentions = (text, users) => {
  const result = new Set()
  for (const m of text.matchAll(
    /(?:^|[^a-zA-Z0-9_@.+-])@([a-zA-Z0-9_-]{1,32})(?![a-zA-Z0-9_-])/g,
  ))
    if (users.has(m[1])) result.add(m[1])
  return [...result]
}
export function positions(markdown) {
  let text = ''
  const spans = []
  function visit(n, outer) {
    if (n.type === 'code' || n.type === 'html') return
    if (n.children) {
      const enclosing = ['strong', 'emphasis', 'link'].includes(n.type)
        ? n.position.end.offset
        : outer
      for (const child of n.children) visit(child, enclosing)
    } else if (n.type === 'text' || n.type === 'inlineCode') {
      const from = n.position.start.offset,
        to = n.position.end.offset
      spans.push({
        start: text.length,
        from,
        to,
        outer,
        verbatim: markdown.slice(from, to) === n.value,
      })
      text += n.value
    }
  }
  if (markdown.length <= 2 * 1024 * 1024) {
    try {
      visit(fromMarkdown(markdown))
    } catch {
      return () => null
    }
  } else {
    text = markdown
    spans.push({ start: 0, from: 0, to: text.length, verbatim: true })
  }
  return (anchor) => {
    const { quote } = anchor
    const offset = anchorOffset(text, anchor)
    if (offset < 0) return null
    const end = offset + quote.length
    const span = spans.findLast((s) => s.start < end)
    if (!span) return null
    const point = span.verbatim ? span.from + end - span.start : span.to
    const insert =
      point === span.to &&
      span.outer &&
      /^[*_]+$/.test(markdown.slice(point, span.outer))
        ? span.outer
        : point
    // An insertion point is safe for CC even if an edit across markup isn't.
    if (
      markdown.length > 2 * 1024 * 1024 ||
      !span.verbatim ||
      span.start > offset
    )
      return { insert }
    const start = point - quote.length
    if (markdown.slice(start, point) !== quote) return { insert }
    return {
      insert,
      range: {
        start,
        end: point,
        context: markdown.slice(Math.max(0, start - 100), point + 100),
      },
      reanchor(replacement) {
        const before = text.slice(Math.max(0, offset - 48), offset)
        const after = text.slice(end, end + 48)
        const next = text.slice(0, offset) + replacement + text.slice(end)
        return {
          quote: replacement,
          before,
          after,
          offset,
          ...occurrence(next, replacement, offset),
        }
      },
    }
  }
}
export function annotateSource(markdown, rows) {
  const tree = new Map(
    rows.map((i) => [
      i.id,
      {
        id: i.id,
        author: i.author,
        created: i.created,
        edited: i.edited,
        message: i.message,
        mentions: i.mentions,
        replies: [],
      },
    ]),
  )
  for (const i of rows)
    if (i.parent) tree.get(i.parent)?.replies.push(tree.get(i.id))
  const find = rows.some((i) => i.anchor) ? positions(markdown) : null
  const marks = []
  for (const root of rows)
    if (!root.parent) {
      const offset = root.anchor
        ? (find(root.anchor)?.insert ?? -1)
        : markdown.length
      marks.push({
        index: offset === -1 ? markdown.length : offset,
        body: serialize({
          ...tree.get(root.id),
          anchor: root.anchor,
          resolved: root.resolved,
          detached: offset === -1,
        }),
      })
    }
  let result = '',
    start = 0
  for (const mark of marks.sort((a, b) => a.index - b.index)) {
    result += markdown.slice(start, mark.index) + mark.body
    start = mark.index
  }
  return result + markdown.slice(start)
}
