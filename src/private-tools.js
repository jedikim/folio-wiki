import { t, lang } from './i18n'
import { el, btn, modal, refresh } from './ui'
import { loadVersion } from './vault'

// Build an inert document without loading the original HTML in the main page.
// A sandboxed, network-disabled frame gets only local image data and CSS.
export async function protectedPreview(doc) {
  const { parse, serialize } = await import('parse5')
  const files = doc.vault.files
  const tree = parse(await files.get(doc.entry).text())
  const lookup = (src) => {
    try {
      const url = new URL(src, 'https://vault.invalid/' + doc.entry)
      if (url.origin === 'https://vault.invalid')
        return decodeURIComponent(url.pathname.slice(1))
    } catch {}
  }
  const todo = [tree]
  while (todo.length) {
    const parent = todo.pop()
    if (!parent.childNodes) continue
    parent.childNodes = parent.childNodes.filter(
      (node) =>
        ![
          'script',
          'meta',
          'base',
          'iframe',
          'frame',
          'object',
          'embed',
          'audio',
          'video',
          'source',
          'svg',
          'math',
          'template',
          'noscript',
        ].includes(node.tagName),
    )
    for (const node of parent.childNodes) {
      if (!node.attrs) continue
      const attr = (name) => node.attrs.find((a) => a.name === name)?.value
      if (node.tagName === 'link' && attr('rel') === 'stylesheet') {
        const css = files.get(lookup(attr('href')))
        if (css) {
          node.tagName = node.nodeName = 'style'
          node.childNodes = [
            {
              nodeName: '#text',
              value: (await css.text()).replace(/<\/style/gi, '<\\/style'),
              parentNode: node,
            },
          ]
        }
      }
      if (node.tagName === 'img') {
        const p = lookup(attr('src')),
          ext = p?.split('.').pop().toLowerCase()
        if (
          files.has(p) &&
          ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'].includes(ext)
        ) {
          const r = new FileReader()
          const src = await new Promise((resolve, reject) => {
            r.onload = () => resolve(r.result)
            r.onerror = reject
            r.readAsDataURL(
              new Blob([files.get(p)], {
                type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext),
              }),
            )
          })
          node.attrs.find((a) => a.name === 'src').value = src
        }
      }
      node.attrs = node.attrs.filter(
        (a) =>
          /^(id|title|class|alt|lang|style|width|height|colspan|rowspan|dir)$/i.test(
            a.name,
          ) ||
          (node.tagName === 'img' &&
            a.name === 'src' &&
            /^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(a.value)),
      )
      todo.push(node)
    }
  }
  return (
    "<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\">" +
    serialize(tree)
  )
}
export function historyDialog(api, doc, me, restore) {
  const box = modal(t('버전 기록'))
  const { versions, comments } = doc.vault.history
  const preview = el('pre', null, 'secure-preview')
  const list = el('div', null, 'filelist')
  const actions = el('div')
  if (comments.length) {
    const archive = el('details')
    archive.append(el('summary', t('보관된 댓글') + ' · ' + comments.length))
    for (const note of comments) {
      const line = el('p')
      const quote = JSON.parse(note.anchor)?.quote
      line.append(
        el('b', note.author + ' '),
        el('span', quote ? '“' + quote + '” ' : ''),
        el('span', note.message),
      )
      archive.append(line)
    }
    box.append(archive)
  }
  let seq = 0
  for (const v of [...versions].reverse()) {
    list.append(
      btn(
        'v' + v.revision + ' · ' + new Date(v.modified).toLocaleString(lang),
        'history',
        async () => {
          const id = ++seq
          actions.replaceChildren()
          const files = await loadVersion(api, doc.vault, v)
          const content = await files.get(v.entry).text()
          if (!box.contains(preview) || seq !== id) return
          preview.textContent = content
          if (me.name === doc.owner && v !== versions.at(-1))
            actions.append(
              btn(
                t('이 버전 복원'),
                'history',
                () => {
                  if (confirm(t('선택한 버전을 새 버전으로 복원할까요?')))
                    return restore(v, files)
                },
                'primary',
              ),
            )
          refresh()
        },
        'plain',
      ),
    )
  }
  box.append(list, preview, actions)
  refresh()
}
