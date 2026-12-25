import { t, lang } from './i18n'
import { $, el, btn, refresh, modal, close, guard } from './ui'

export function draw(ctx, existing) {
  const body = modal('draw.io')
  const frame = el('iframe')
  frame.setAttribute('sandbox', 'allow-scripts allow-modals')
  $('#modal').className = 'wide'
  frame.title = 'draw.io'
  frame.src =
    '/draw/?offline=1&pwa=0&embed=1&proto=json&spin=1&noSaveBtn=1&saveAndExit=1&lang=' +
    lang
  body.append(frame)
  let savedXML
  const post = (msg) =>
    frame.contentWindow.postMessage(JSON.stringify(msg), '*')
  const insert = btn(
    t('다이어그램 저장'),
    'save',
    () => post({ action: 'export', format: 'png', spin: 'PNG' }),
    'primary',
  )
  insert.disabled = true
  $('#close').before(insert)
  refresh()
  const listener = guard(async (e) => {
    if (e.origin !== 'null' || e.source !== frame.contentWindow) return
    let msg
    try {
      msg = JSON.parse(e.data)
    } catch {
      return
    }
    if (msg.event === 'init') {
      const xml = existing ? await (await ctx.get(existing)).text() : ''
      post({ action: 'load', xml, autosave: 0 })
    }
    if (msg.event === 'load') insert.disabled = false
    if (msg.event === 'exit') close()
    if (msg.event === 'save') {
      savedXML = msg.xml
      post({ action: 'export', format: 'png', xml: msg.xml, spin: 'PNG' })
    }
    if (msg.event === 'export') {
      const path = existing || ctx.unique('drawing.drawio')
      const image = path + '.png'
      if (!/^data:image\/png;base64,/.test(msg.data) || !(savedXML || msg.xml))
        throw Error(t('다이어그램을 저장할 수 없습니다.'))
      const blob = await (await fetch(msg.data)).blob()
      ctx.put(path, new Blob([savedXML || msg.xml]))
      ctx.put(image, blob)
      if (!existing) ctx.insert(image, 'draw.io')
      else ctx.redraw()
      close()
    }
  })
  window.addEventListener('message', listener)
  $('#modal').addEventListener(
    'close',
    () => {
      window.removeEventListener('message', listener)
      frame.remove()
      insert.remove()
    },
    { once: true },
  )
}
