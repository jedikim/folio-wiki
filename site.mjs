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
  // Mount the runtime ahead of user scripts, leaving doctype and source offsets intact.
  const html = tree.childNodes.find((n) => n.tagName === 'html')
  const head = html?.childNodes.find((n) => n.tagName === 'head')
  const start =
    head?.sourceCodeLocation?.startTag?.endOffset ??
    html?.sourceCodeLocation?.startTag?.endOffset ??
    tree.childNodes.find((n) => n.nodeName === '#documentType')
      ?.sourceCodeLocation?.endOffset ??
    0
  const imports = { '/': base, [base]: base }
  const init =
    '<script type="importmap">' +
    JSON.stringify({ imports }) +
    '</script><script>(' +
    siteRuntime.toString() +
    ')(' +
    JSON.stringify(base) +
    ');</script>'
  const edits = [[start, start, init]]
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

// This function runs inside the opaque iframe. Keep all dependencies local.
function siteRuntime(base) {
  const resolve = (value) =>
    typeof value === 'string' &&
    /^\/(?![\/\\])/.test(value) &&
    !value.startsWith(base)
      ? base + value.slice(1)
      : value
  const fetch = window.fetch
  window.fetch = function (resource, ...rest) {
    return fetch.call(window, resolve(resource), ...rest)
  }
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    return open.call(this, method, resolve(url), ...args)
  }
  const setAttribute = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name, value) {
    return setAttribute.call(
      this,
      name,
      /^(src|href|poster)$/i.test(name) ? resolve(value) : value,
    )
  }
  for (const [ctor, name] of [
    [HTMLImageElement, 'src'],
    [HTMLScriptElement, 'src'],
    [HTMLLinkElement, 'href'],
    [HTMLMediaElement, 'src'],
    [HTMLVideoElement, 'poster'],
    [HTMLSourceElement, 'src'],
    [HTMLAnchorElement, 'href'],
    [HTMLIFrameElement, 'src'],
  ]) {
    const descriptor = Object.getOwnPropertyDescriptor(ctor.prototype, name)
    if (!descriptor?.set || !descriptor.configurable) continue
    Object.defineProperty(ctor.prototype, name, {
      ...descriptor,
      set(value) {
        descriptor.set.call(this, resolve(value))
      },
    })
  }
  document.currentScript?.remove()
}
