import { $, icon, refresh } from './ui'
import { t } from './i18n'
import './document-view.css'

export function documentView() {
  const workspace = $('#workspace')
  const button = $('#fullView')
  const root = document.documentElement
  const mast = $('#mast')
  // The same header can have a second row (phone, edit tools) or none
  // (full canvas). Give previews and the review drawer the remaining height.
  const observer = new ResizeObserver(() => {
    $('#app').style.setProperty('--mast-height', mast.offsetHeight + 'px')
  })
  observer.observe(mast)

  const active = () => workspace.classList.contains('full-view')
  function setView(full) {
    if (active() === full) return
    // Reflow in place. Recreating a frame here would reset the HTML app
    // or interrupt the board session, and would discard the editor selection.
    const anchor =
      scrollY > mast.offsetHeight &&
      document
        .elementFromPoint(innerWidth / 2, mast.offsetHeight + 24)
        ?.closest('.wikigent-md > *')
    const y = anchor && anchor.getBoundingClientRect().top
    workspace.classList.toggle('full-view', full)
    button.title = t(full ? '전체 보기 종료' : '전체 보기')
    button.setAttribute('aria-label', button.title)
    button.setAttribute('aria-pressed', String(full))
    button.replaceChildren(icon(full ? 'shrink' : 'expand'))
    refresh()
    if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - y)
  }
  function exit() {
    if (!active()) return
    setView(false)
    if (document.fullscreenElement === root)
      document.exitFullscreen().catch(() => {})
  }
  button.onmousedown = (e) => e.preventDefault()
  button.onclick = async () => {
    if (active()) return exit()
    $('#relations [aria-expanded="true"]')?.click()
    setView(true)
    // The in-page layout also works on phones without native fullscreen.
    if (document.fullscreenEnabled && !document.fullscreenElement) {
      try {
        await root.requestFullscreen()
        if (!active() && document.fullscreenElement === root)
          await document.exitFullscreen()
      } catch {
        // Stay in the expanded layout if the browser denies the request.
      }
    }
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setView(false)
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !e.isComposing &&
        active() &&
        !$(
          'dialog[open], #desk.review-open, .milkdown-slash-menu[data-show="true"]',
        )
      )
        exit()
    },
    { capture: true },
  )
  return { exit }
}
