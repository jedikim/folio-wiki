import { parse } from 'parse5'

// Only adjust root paths in the HTTP representation. Do not reserialize user scripts or exports.
const css = (s, base) =>
  s.replace(
    /(url\(\s*["']?|@import\s+["'])\/(?!\/)/gi,
    (_, before) => before + base,
  )
const urlAttrs = new Set([
  'href',
  'src',
  'poster',
  'action',
  'data',
  'xlink:href',
])
export function mount(source, filename, base) {
  if (/\.css$/i.test(filename)) return css(source, base)
  const tree = parse(source, {
    sourceCodeLocationInfo: true,
    scriptingEnabled: true,
  })
  const edits = []
  const todo = [tree]
  while (todo.length) {
    const node = todo.pop()
    if (node.childNodes) for (const child of node.childNodes) todo.push(child)
    if (node.content) todo.push(node.content)
    const loc = node.sourceCodeLocation
    if (!loc) continue
    if (node.nodeName === '#text' && node.parentNode?.tagName === 'style') {
      edits.push([loc.startOffset, loc.endOffset, css(node.value, base)])
    }
    for (const [name, { startOffset, endOffset }] of Object.entries(
      loc.attrs || {},
    )) {
      const original = source.slice(startOffset, endOffset)
      let value = original
      if (urlAttrs.has(name))
        value = value.replace(
          /(=\s*["']?\s*)\/(?!\/)/,
          (_, before) => before + base,
        )
      if (name === 'srcset')
        value = value.replace(
          /(=\s*["']?\s*|,\s*)\/(?!\/)/g,
          (_, before) => before + base,
        )
      if (name === 'style') value = css(value, base)
      if (value !== original) edits.push([startOffset, endOffset, value])
    }
  }
  let result = '',
    cursor = 0
  for (const [start, end, value] of edits.sort((a, b) => a[0] - b[0])) {
    result += source.slice(cursor, start) + value
    cursor = end
  }
  return result + source.slice(cursor)
}
