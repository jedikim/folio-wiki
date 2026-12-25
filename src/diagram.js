import { t, lang } from './i18n'
import { $, el, btn, modal, refresh } from './ui'

// Only a registered sandbox can request its own source or report its layout.
// Use the viewBox in the parent too. Browsers can throttle ResizeObserver
// in an off-screen cross-origin frame after rotating a phone.
const diagrams = new Map()
window.addEventListener('message', (e) => {
  const item = diagrams.get(e.source)
  if (!item || e.origin !== 'null') return
  if (e.data === 'ready') item.send()
  else if (Number.isFinite(e.data?.height)) item.size(e.data)
})

export function diagram(container, large = false) {
  const frame = el('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('scrolling', 'no')
  frame.tabIndex = -1
  frame.title = large ? 'Mermaid · ' + t('크게 보기') : 'Mermaid'
  frame.src = '/diagram.html' + (large ? '?expand' : '') + '#' + lang
  let src,
    win,
    disposed = false
  const send = () => win?.postMessage(src, '*')
  function size({ width, height }) {
    if (large) return
    if (Number.isFinite(width) && width > 0 && height > 0) {
      frame.style.maxWidth = width + 'px'
      frame.style.aspectRatio = width + '/' + height
      frame.style.height = 'auto'
    } else {
      frame.style.maxWidth = ''
      frame.style.aspectRatio = ''
      frame.style.height = Math.max(1, Math.ceil(height)) + 'px'
    }
  }
  function connect() {
    if (disposed) return
    if (win !== frame.contentWindow) diagrams.delete(win)
    win = frame.contentWindow
    if (win) diagrams.set(win, { size, send })
  }
  frame.onload = () => {
    connect()
    send()
  }
  container.append(frame)
  queueMicrotask(connect)
  return {
    render(text) {
      src = text
      send()
    },
    expand: () => expand(src),
    zoom: (action) => win?.postMessage({ action }, '*'),
    destroy() {
      disposed = true
      frame.onload = null
      diagrams.delete(win)
    },
  }
}

function expand(src) {
  const body = modal('Mermaid')
  const dialog = $('#modal')
  dialog.className = 'wide diagram-viewer'
  const controls = el('div', null, 'row')
  const stage = el('div')
  body.append(controls, stage)
  const viewer = diagram(stage, true)
  viewer.render(src)
  controls.append(
    btn(t('축소'), 'zoom-out', () => viewer.zoom('out'), 'plain', true),
    btn(t('화면에 맞춤'), null, () => viewer.zoom('fit'), 'plain'),
    btn(t('확대'), 'zoom-in', () => viewer.zoom('in'), 'plain', true),
    el('small', t('드래그하여 이동')),
  )
  refresh()
  dialog.addEventListener(
    'close',
    () => {
      viewer.destroy()
      stage.remove()
    },
    { once: true },
  )
}

// Styles live in standard Mermaid YAML so exported fences are portable.
export async function styleDiagram(source, apply) {
  const { parseDocument, isMap } = await import('yaml')
  const front = source.match(/^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m)
  const header = front?.index === 0 ? front : null
  const doc = parseDocument(header?.[1] || '')
  if (
    doc.errors.length ||
    (doc.contents && !isMap(doc.contents)) ||
    (doc.has('config') && !isMap(doc.get('config', true))) ||
    (!header && source.startsWith('---'))
  )
    throw Error(t('Mermaid 설정을 원문에서 확인하세요.'))
  const rest = source.slice(header?.[0].length || 0)
  const value = () => '---\n' + doc.toString({ lineWidth: 0 }) + '---\n' + rest
  const original = value()
  const body = modal(t('Mermaid 스타일'))
  const stage = el('div', null, 'style-preview')
  const preview = diagram(stage, true)
  preview.render(source)
  $('#modal').addEventListener('close', () => preview.destroy(), { once: true })
  function choose(key, options, fallback) {
    const group = el('div', null, 'diagram-options')
    const current =
      key === 'look' && doc.getIn(['config', 'handDrawn'])
        ? 'handDrawn'
        : (doc.getIn(['config', key]) ?? fallback)
    for (const [name, label] of options) {
      const choice = btn(label, null, () => {
        if (key === 'look') {
          doc.deleteIn(['config', 'look'])
          if (doc.hasIn(['config', 'flowchart', 'look']))
            doc.deleteIn(['config', 'flowchart', 'look'])
          doc.setIn(['config', 'handDrawn'], name === 'handDrawn')
        } else doc.setIn(['config', key], name)
        if (name === 'handDrawn' && !doc.hasIn(['config', 'handDrawnSeed']))
          doc.setIn(['config', 'handDrawnSeed'], 17)
        for (const item of group.children)
          item.setAttribute('aria-pressed', String(item === choice))
        preview.render(value())
      })
      choice.dataset[key] = name
      choice.setAttribute('aria-pressed', String(current === name))
      group.append(choice)
    }
    return group
  }
  const themes = choose(
    'theme',
    [
      ['neutral', t('모노')],
      ['default', t('라벤더')],
      ['forest', t('포레스트')],
      ['dark', t('다크')],
    ],
    'neutral',
  )
  const looks = choose(
    'look',
    [
      ['classic', t('클래식')],
      ['handDrawn', t('손그림')],
    ],
    'classic',
  )
  body.append(
    stage,
    themes,
    looks,
    btn(
      t('적용'),
      'check',
      () => {
        const next = value()
        $('#modal').close()
        if (next !== original) apply(next)
      },
      'primary',
    ),
  )
  refresh()
}
