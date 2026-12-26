import { el, btn, refresh, $ } from './ui'
import { t } from './i18n'
export const isPDF = (path) => /\.pdf$/i.test(path)

// The viewer has its own dialog, so opening a search result does not discard
// the query, selected sources, or the cursor in the document underneath.
export async function openPDF(path, blob, download) {
  const name = path.split('/').pop()
  const dialog = el('dialog', null, 'wide pdf-viewer')
  dialog.setAttribute('aria-label', name)
  const head = el('div', null, 'row')
  const tools = el('div', null, 'pdf-toolbar')
  const stage = el('div', null, 'pdf-stage')
  const status = el('div', '…', 'pdf-status')
  status.setAttribute('role', 'status')
  const canvas = el('canvas')
  const number = el('input')
  number.type = 'number'
  number.min = 1
  number.setAttribute('aria-label', t('페이지 번호'))
  const count = el('span')
  let pdf,
    job,
    rendering,
    page = 1,
    scale = 1,
    revision = 0
  const prev = btn(
    t('이전 페이지'),
    'arrow-left',
    () => go(page - 1),
    'plain',
    true,
  )
  const next = btn(
    t('다음 페이지'),
    'arrow-right',
    () => go(page + 1),
    'plain',
    true,
  )
  const fit = btn(t('화면에 맞춤'), null, () => zoom(1), 'plain')
  function go(p) {
    if (!pdf) return
    page = Math.min(pdf.numPages, Math.max(1, Math.round(p) || 1))
    number.value = page
    prev.disabled = page <= 1
    next.disabled = page >= pdf.numPages
    stage.scrollTop = 0
    paint()
  }
  function zoom(v) {
    scale = Math.min(4, Math.max(0.5, v))
    paint()
  }
  function error() {
    if (!dialog.open) return
    status.textContent = t('PDF를 열 수 없습니다. 원본을 내려받아 확인하세요.')
    status.hidden = false
  }
  async function paint() {
    if (!pdf || !dialog.open) return
    const id = ++revision
    rendering?.cancel()
    try {
      const sheet = await pdf.getPage(page)
      if (revision !== id) return
      const base = sheet.getViewport({ scale: 1 })
      const width = Math.max(100, stage.clientWidth - 28) * scale
      const height = (width * base.height) / base.width
      const pixelRatio = Math.min(
        devicePixelRatio || 1,
        2,
        Math.sqrt(8e6 / (width * height)),
        8192 / Math.max(width, height),
      )
      const viewport = sheet.getViewport({
        scale: (width * pixelRatio) / base.width,
      })
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      canvas.style.width = width + 'px'
      canvas.setAttribute(
        'aria-label',
        name + ' · ' + page + '/' + pdf.numPages,
      )
      rendering = sheet.render({ canvas, viewport })
      await rendering.promise
      if (revision === id) {
        status.hidden = true
        canvas.dataset.page = page
        sheet.cleanup()
      }
    } catch (e) {
      if (id === revision && e.name !== 'RenderingCancelledException') error()
    }
  }
  number.onchange = () => go(+number.value)
  number.onkeydown = (e) => {
    if (e.key === 'Enter') go(+number.value)
  }
  dialog.onkeydown = (e) => {
    if (e.target === number) return
    if (e.key === 'ArrowRight') go(page + 1)
    if (e.key === 'ArrowLeft') go(page - 1)
  }
  head.append(
    el('strong', name),
    btn(t('다운로드'), 'download', () => download(name, blob), 'plain', true),
    btn(t('닫기'), 'x', () => dialog.close(), 'plain', true),
  )
  tools.append(
    prev,
    number,
    count,
    next,
    btn(t('축소'), 'zoom-out', () => zoom(scale / 1.25), 'plain', true),
    fit,
    btn(t('확대'), 'zoom-in', () => zoom(scale * 1.25), 'plain', true),
  )
  stage.append(status, canvas)
  dialog.append(head, tools, stage)
  $('#app').append(dialog)
  tools.inert = true
  dialog.showModal()
  refresh()
  const resize = new ResizeObserver(() => paint())
  resize.observe(stage)
  dialog.onclose = () => {
    revision++
    resize.disconnect()
    rendering?.cancel()
    job?.destroy()
    canvas.width = canvas.height = 0
    dialog.remove()
  }
  try {
    const root = '/pdf/'
    const lib = await import(/* @vite-ignore */ root + 'pdf.min.mjs')
    lib.GlobalWorkerOptions.workerSrc = root + 'pdf.worker.min.mjs'
    const data = new Uint8Array(await blob.arrayBuffer())
    if (!dialog.open) return
    job = lib.getDocument({
      data,
      cMapUrl: root + 'cmaps/',
      cMapPacked: true,
      standardFontDataUrl: root + 'standard_fonts/',
      wasmUrl: root + 'wasm/',
      iccUrl: root + 'iccs/',
      enableXfa: false,
      isEvalSupported: false,
    })
    job.onPassword = (apply) => {
      const input = el('input')
      input.type = 'password'
      input.autocomplete = 'off'
      input.placeholder = t('PDF 비밀번호')
      const send = btn(
        t('확인'),
        null,
        () => {
          const value = input.value
          input.value = ''
          status.textContent = '…'
          apply(value)
        },
        'primary',
      )
      input.onkeydown = (e) => {
        if (e.key === 'Enter') send.click()
      }
      status.replaceChildren(input, send)
      input.focus()
    }
    pdf = await job.promise
    if (!dialog.open) return
    tools.inert = false
    number.max = pdf.numPages
    count.textContent = '/ ' + pdf.numPages
    go(1)
  } catch {
    error()
  }
}
