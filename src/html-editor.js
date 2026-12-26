import script from 'jodit/es2021/jodit.min.js?url'
import stylesheet from 'jodit/es2021/jodit.min.css?url'
import { lang, t } from './i18n'

// Only bundled assets go into the toolbar frame. User content belongs in
// Jodit's separate, script-disabled editing frame, never in this shell.
const shell = `<!doctype html><html><head>
<meta http-equiv="Content-Security-Policy" content="script-src 'self'; object-src 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<link rel="stylesheet" href="${stylesheet}">
<style>
html,body{height:100%;margin:0;font-family:system-ui,sans-serif}
body{--jd-color-background-default:#f6f9f7;--jd-color-border:#dce6e1;--jd-color-icon:#233a32;--jd-color-background-button-hover:#e2f3ec;--jd-color-background-button-active:#d3eee3;--jd-color-button-background-hover:#e2f3ec;--jd-color-theme:#087653}
body .jodit-container:not(.jodit_inline){border:none;border-radius:0}
body .jodit-wysiwyg_iframe{background:white}
body .jodit-toolbar__box:not(:empty){border-radius:0;padding:3px 6px;background:#f6f9f7}
body .jodit-toolbar-button__button,body .jodit-toolbar-button__trigger{border-radius:5px}
body .jodit-popup__content{max-width:calc(100vw - 20px)}
</style>
<script src="${script}"></script></head><body><textarea></textarea></body></html>`

export function newHtml() {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wikigent</title>
<style>
body { margin: 0 auto; padding: clamp(20px, 4vw, 56px); max-width: 960px; color: #182824; font: 17px/1.7 system-ui, sans-serif; overflow-wrap: anywhere; }
h1, h2, h3 { line-height: 1.3; letter-spacing: -.025em; }
h1:first-child { margin-top: 0; }
a { color: #067652; }
img, video { max-width: 100%; height: auto; }
blockquote { margin-inline: 0; padding-inline-start: 1em; border-left: 3px solid #9dcbb9; }
td, th { padding: 8px 12px; border: 1px solid #cddbd6; }
</style>
</head>
<body><h1>${t('새 페이지')}</h1><p>${t('내용을 입력하세요.')}</p></body>
</html>`
}

const buttons =
  'undo redo | paragraph font fontsize brush | bold italic underline strikethrough eraser | ul ol outdent indent align | link image table hr | subscript superscript find'

// Store the document envelope and active content outside Jodit's body-only
// sanitizer and undo history. Never relax its protections for pasted markup.
function documentModel(text, root, entry, pending) {
  const parsed = new DOMParser().parseFromString(text, 'text/html')
  const marker =
    'data-wc-' + crypto.getRandomValues(new Uint32Array(4)).join('-')
  const saved = []
  const paths = new Map()
  const absolute = (s) => (/^\/(?!\/)/.test(s) ? root + s.slice(1) : s)
  const base = new URL(
    absolute(parsed.querySelector('base[href]')?.getAttribute('href') || ''),
    location.origin + root + entry,
  )
  const css = (value) =>
    value.replace(
      /(url\(\s*["']?|@import\s+["'])\/(?!\/)/gi,
      (_, start) => start + root,
    )
  const forEditor = (s) => {
    if (!s || /^(?:#|[a-z]+:|\/\/)/i.test(s)) return s
    const resolved = new URL(absolute(s), base)
    if (
      resolved.origin === location.origin &&
      resolved.pathname.startsWith(root)
    ) {
      const blob = pending(resolved.pathname.slice(root.length))
      if (blob) {
        paths.set(blob, s)
        return blob
      }
    }
    return absolute(s)
  }
  const scripts = new Set()
  for (const node of parsed.body.querySelectorAll(
    'script,iframe,object,embed,template,noscript,base,meta,link',
  )) {
    if (!parsed.body.contains(node)) continue
    if (node.localName === 'script') scripts.add(node)
    const slot = parsed.createElement('span')
    slot.hidden = true
    slot.setAttribute('contenteditable', 'false')
    slot.setAttribute(marker, saved.push({ node }) - 1)
    slot.textContent = '\u2060'
    node.replaceWith(slot)
  }
  for (const node of parsed.body.querySelectorAll('*')) {
    const attrs = []
    for (const { name, value } of Array.from(node.attributes)) {
      if (
        /^on/i.test(name) ||
        (/^(href|xlink:href|action|formaction)$/i.test(name) &&
          /^\s*javascript:/i.test(value))
      ) {
        attrs.push([name, value])
        node.removeAttribute(name)
      } else if (['src', 'href', 'poster'].includes(name)) {
        node.setAttribute(name, forEditor(value))
      } else if (name === 'style') node.setAttribute(name, css(value))
      else if (name === 'srcset')
        node.setAttribute(
          name,
          value.replace(
            /(^|,)(\s*)\/(?!\/)/g,
            (_, sep, spaces) => sep + spaces + root,
          ),
        )
    }
    if (attrs.length) node.setAttribute(marker, saved.push({ attrs }) - 1)
  }
  const doctype = parsed.doctype
    ? new XMLSerializer().serializeToString(parsed.doctype) + '\n'
    : ''
  return {
    paths,
    body: parsed.body.innerHTML,
    style(d) {
      const ref = d.createElement('base')
      ref.href = base.href
      d.head.prepend(ref)
      for (const node of parsed.head.querySelectorAll(
        'style,link[rel~="stylesheet"]',
      )) {
        const copy = d.importNode(node, true)
        if (copy.localName === 'style') copy.textContent = css(copy.textContent)
        if (copy.hasAttribute('href'))
          copy.setAttribute('href', forEditor(node.getAttribute('href')))
        d.head.append(copy)
      }
      for (const node of [parsed.documentElement, parsed.body]) {
        const target = node === parsed.body ? d.body : d.documentElement
        for (const { name, value } of node.attributes) {
          if (/^(?:lang|dir|class|id|style|data-.+)$/.test(name))
            target.setAttribute(name, name === 'style' ? css(value) : value)
        }
      }
    },
    export(body) {
      // Restore only in an inert document. Preview tickets and blob URLs
      // are temporary and must never enter the saved HTML or exported ZIP.
      if (root !== '/')
        body = body
          .replaceAll(location.origin + root, '/')
          .replaceAll(root, '/')
      parsed.body.innerHTML = body
      if (paths.size) {
        for (const node of parsed.body.querySelectorAll(
          '[src],[href],[poster]',
        )) {
          for (const key of ['src', 'href', 'poster']) {
            const path = paths.get(node.getAttribute(key))
            if (path) node.setAttribute(key, path)
          }
        }
      }
      const missing = new Set(scripts)
      for (const slot of parsed.body.querySelectorAll('[' + marker + ']')) {
        const item = saved[slot.getAttribute(marker)]
        slot.removeAttribute(marker)
        if (item?.node) {
          if (scripts.has(item.node) && !missing.delete(item.node))
            slot.remove()
          else slot.replaceWith(item.node.cloneNode(true))
        } else if (item?.attrs)
          for (const [name, value] of item.attrs) slot.setAttribute(name, value)
      }
      // Replacing all visible text can also delete invisible markers.
      // Script removal belongs to source mode, not a select-all edit.
      for (const node of missing) parsed.body.append(node.cloneNode(true))
      return doctype + parsed.documentElement.outerHTML
    },
  }
}

export async function htmlEditor(frame, text, options) {
  await new Promise((resolve) => {
    frame.onload = () => {
      if (frame.contentDocument.URL === 'about:srcdoc') resolve()
    }
    frame.srcdoc = shell
  })
  if (!frame.isConnected) return
  frame.onload = null
  const model = documentModel(
    text,
    options.root,
    options.entry,
    options.pending,
  )
  const input = frame.contentDocument.querySelector('textarea')
  // Jodit checks the options object's prototype in its own realm.
  const config = frame.contentWindow.structuredClone({
    language: lang,
    height: '100%',
    minHeight: 100,
    toolbarSticky: false,
    statusbar: false,
    allowResizeY: false,
    showPlaceholder: false,
    buttons,
    sizeLG: 1140,
    sizeMD: 780,
    sizeSM: 510,
    buttonsMD:
      'undo redo | paragraph fontsize brush | bold italic underline | ul ol align | link image table dots',
    buttonsSM:
      'undo redo | paragraph bold italic brush | ul link image table dots',
    buttonsXS: 'undo redo paragraph bold link image table dots',
    disablePlugins: [
      'add-new-line',
      'source',
      'wrap-nodes',
      'powered-by-jodit',
    ],
    askBeforePasteHTML: false,
    askBeforePasteFromWord: false,
    createAttributes: {
      td: {
        style: 'padding:8px 12px;border:1px solid #cddbd6;vertical-align:top',
      },
      th: {
        style:
          'padding:8px 12px;border:1px solid #cddbd6;background:#eff5f2;text-align:left',
      },
    },
    link: {
      modeClassName: false,
      noFollowCheckbox: false,
      processVideoLink: false,
    },
    cleanHTML: {
      removeEmptyElements: false,
      fillEmptyParagraph: false,
      replaceOldTags: false,
    },
    iframe: true,
    iframeSandbox: 'allow-same-origin',
    iframeTitle: t('HTML 편집'),
    iframeStyle: 'body{outline:none}:where(img){max-width:100%}',
    uploader: { url: '#' },
  })
  config.uploader.customUploadFunction = async (form) => {
    const items = []
    for (const file of form.values()) {
      if (typeof file === 'string' || !frame.isConnected) continue
      const { url, path } = options.upload(file)
      model.paths.set(url, path)
      items.push({
        file: url,
        name: file.name,
        isImage: file.type.startsWith('image/'),
      })
    }
    return { success: true, data: { baseurl: '', items } }
  }
  const j = frame.contentWindow.Jodit.make(input, config)
  if (j.iframe?.getAttribute('sandbox') !== 'allow-same-origin')
    throw Error('HTML sandbox')
  j.iframe.title = t('HTML 편집')
  const d = j.editor.ownerDocument
  model.style(d)
  j.value = model.body
  j.history.clear()
  d.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault()
      options.save()
    }
  })
  options.trackComposition(d)
  j.e.on('change', options.dirty)
  d.addEventListener('input', options.dirty)
  return {
    body: j.editor,
    getHTML: () => model.export(j.value),
    destroy: () => {
      j.e.off('change', options.dirty)
      d.removeEventListener('input', options.dirty)
      j.destruct()
    },
  }
}
