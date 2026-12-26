import { t } from './i18n'
import { el, btn } from './ui'

// Keep Insert outside the scrolling area. Measure against the whole space
// available to the strip so the arrows never cause their own overflow.
export function editorToolbar(root, insert) {
  const area = el('div', null, 'tool-window')
  const strip = el('div', null, 'tool-strip')
  const track = el('div', null, 'tool-track')
  let unit, slots
  function arrow(direction, label) {
    const button = btn(
      label,
      'chevron-right',
      () => {
        const start = Math.round(strip.scrollLeft / unit)
        strip.scrollLeft = (start + direction * (slots - 2)) * unit
        sync()
      },
      'plain tool-step',
      true,
    )
    button.dataset.direction = direction < 0 ? 'left' : 'right'
    button.setAttribute('aria-controls', 'tool-strip')
    button.onmousedown = (e) => e.preventDefault()
    button.hidden = true
    return button
  }
  const left = arrow(-1, t('왼쪽 도구 보기'))
  const right = arrow(1, t('오른쪽 도구 보기'))
  strip.id = 'tool-strip'
  strip.append(track)
  area.append(left, strip, right)
  root.append(insert, area)
  function sync() {
    const overflow = track.scrollWidth > area.clientWidth
    left.hidden = !overflow || strip.scrollLeft <= 1
    right.hidden =
      !overflow ||
      strip.scrollLeft + area.clientWidth - unit >= track.scrollWidth - 1
  }
  function reveal({ target }) {
    if (!target.matches('button:focus-visible')) return
    // Tab may leave only a fraction of a pixel of the focused tool visible.
    const bounds = strip.getBoundingClientRect()
    const tool = target.getBoundingClientRect()
    if (tool.left < bounds.left - 1 || tool.right > bounds.right + 1) {
      strip.scrollLeft +=
        tool.left - bounds.left - (bounds.width - tool.width) / 2
      sync()
    }
  }
  function layout() {
    const width = area.clientWidth
    if (!width) return
    // When paging, use icon-only buttons and whole slots for the arrows.
    const buttons = track.childElementCount
    const labeled = buttons + track.querySelectorAll('button > span').length
    const compact = width < labeled * 34
    track.classList.toggle('compact', compact)
    const count = compact ? buttons : labeled
    slots = width >= count * 34 ? count : Math.max(3, Math.floor(width / 38))
    unit = width / slots
    track.style.width = count * unit + 'px'
    left.style.width = right.style.width = unit + 'px'
    sync()
  }
  strip.addEventListener('scroll', sync, { passive: true })
  strip.addEventListener('focusin', reveal)
  const observer = new ResizeObserver(layout)
  observer.observe(area)
  return {
    track,
    destroy() {
      observer.disconnect()
      strip.removeEventListener('scroll', sync)
      strip.removeEventListener('focusin', reveal)
    },
  }
}
