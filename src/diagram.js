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
