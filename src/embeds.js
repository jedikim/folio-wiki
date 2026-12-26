import {
  embedded,
  attachment,
  cellBlock,
  readBlock,
  playerElement,
} from './inline'
import { isPDF, openPDF } from './pdf'
import { boardEmbed } from './whiteboard'
import { inlineChip } from './chips'
import { TextSelection } from '@milkdown/kit/prose/state'
import { closeHistory } from '@milkdown/kit/prose/history'
import { el, btn, pick, refresh, toast, modal, close } from './ui'
import { t } from './i18n'
import { draw } from './draw'
import { chooseLanguage } from './code'

import { diagram, styleDiagram } from './diagram'

function formula(container) {
  let current
  return {
    async render(text) {
      current = text
      const { default: katex } = await import('katex')
      await import('katex/dist/katex.min.css')
      if (current !== text) return
      katex.render(text, container, {
        displayMode: true,
        throwOnError: false,
        trust: false,
        maxSize: 20,
        maxExpand: 500,
      })
    },
  }
}
// Each plugin receives a non-editable host. The Markdown fence is the
// source of truth, so an unknown extension still opens as editable code.
export const embeds = {
  mermaid: {
    label: 'Mermaid',
    icon: 'workflow',
    sample: t('flowchart LR\n  A[시작] --> B[완료]'),
    mount: diagram,
  },
  math: { label: t('수식'), icon: 'sigma', sample: 'E = mc^2', mount: formula },
}
function bar(label) {
  const tools = el('span', null, 'object-tools')
  tools.hidden = true
  tools.contentEditable = 'false'
  tools.setAttribute('role', 'group')
  tools.setAttribute('aria-label', label)
  tools.append(el('b', label))
  tools.onmousedown = (e) => e.preventDefault()
  queueMicrotask(refresh)
  return tools
}
function remove(view, getPos) {
  return btn(
    t('블록 삭제'),
    'trash-2',
    () => {
      const pos = getPos()
      if (pos == null) return
      view.dispatch(
        closeHistory(view.state.tr).delete(
          pos,
          pos + view.state.doc.nodeAt(pos).nodeSize,
        ),
      )
      view.focus()
    },
    'plain danger',
    true,
  )
}
export function fence(node, view, getPos, privateDoc) {
  if (!privateDoc && node.attrs.language === 'whiteboard')
    return boardEmbed(node, view.editable ? remove(view, getPos) : null)
  const dom = el('div', null, 'block')
  const pre = el('pre'),
    contentDOM = el('code')
  pre.spellcheck = false
  pre.append(contentDOM)
  const language = node.attrs.language || ''
  const key = language.toLowerCase()
  const plugin = Object.hasOwn(embeds, key) ? embeds[key] : null
  const preview = el('div', null, 'embed-preview')
  preview.contentEditable = 'false'
  const mounted = plugin?.mount(preview)
  let timer
  let stopListening
  if (view.editable) {
    const tools = bar(plugin?.label || language || t('코드 블록'))
    if (plugin) {
      // Wait for a click. Collapsing on pointerdown would move the paragraph
      // under the pointer before the browser could place its caret.
      function outside(e) {
        if (
          pre.contains(e.target) ||
          tools.contains(e.target) ||
          e.target.closest('dialog')
        )
          return
        setOpen(false)
      }
      stopListening = () => document.removeEventListener('click', outside, true)
      function setOpen(open) {
        pre.hidden = !open
        toggle.title = open ? t('코드 숨기기') : t('코드 편집')
        toggle.setAttribute('aria-label', toggle.title)
        toggle.setAttribute('aria-expanded', String(open))
        toggle.querySelector('span').textContent = toggle.title
        if (open) document.addEventListener('click', outside, true)
        else stopListening()
        const pos = getPos()
        if (pos == null) return
        const { selection, doc, tr } = view.state
        if (!open) {
          // Preserve a new selection in another paragraph or table cell.
          if (selection.head > pos && selection.head < pos + node.nodeSize)
            view.dispatch(
              tr.setSelection(
                TextSelection.near(doc.resolve(pos + node.nodeSize), 1),
              ),
            )
          return
        }
        view.dispatch(tr.setSelection(TextSelection.create(doc, pos + 1)))
        view.focus()
        // Opening a tall diagram from halfway down the preview can
        // otherwise leave the first line behind the sticky controls.
        const top = pre.getBoundingClientRect().top
        const margin = parseFloat(getComputedStyle(pre).scrollMarginTop)
        if (top < margin || top + 48 > innerHeight)
          pre.scrollIntoView({ block: 'start' })
      }
      const toggle = btn(
        t('코드 편집'),
        'code-xml',
        () => setOpen(pre.hidden),
        'plain',
      )
      toggle.setAttribute('aria-expanded', 'false')
      if (key === 'mermaid')
        tools.append(
          btn(
            t('스타일'),
            'palette',
            () =>
              styleDiagram(node.textContent, (value) => {
                const pos = getPos()
                if (pos == null) return
                view.dispatch(
                  closeHistory(view.state.tr).insertText(
                    value,
                    pos + 1,
                    pos + 1 + node.content.size,
                  ),
                )
                view.focus()
              }),
            'plain style-diagram',
          ),
        )
      tools.append(toggle)
      if (mounted?.expand)
        tools.append(
          btn(t('크게 보기'), 'maximize-2', mounted.expand, 'plain', true),
        )
    } else {
      tools.append(
        btn(
          t('언어'),
          'code-xml',
          () =>
            chooseLanguage(language, (name) => {
              const pos = getPos()
              if (pos == null) return
              view.dispatch(
                view.state.tr.setNodeMarkup(pos, null, {
                  ...node.attrs,
                  language: name,
                }),
              )
              view.focus()
            }),
          'plain',
        ),
      )
    }
    tools.append(
      btn(
        t('코드 복사'),
        'copy',
        async () => {
          await navigator.clipboard.writeText(node.textContent)
          toast(t('복사했습니다.'))
        },
        'plain',
        true,
      ),
      remove(view, getPos),
    )
    dom.tabIndex = 0
    dom.append(tools)
  }
  pre.hidden = !!plugin
  if (!plugin) contentDOM.dataset.language = language
  dom.append(pre)
  if (mounted) {
    if (!view.editable && mounted.expand) {
      preview.setAttribute('role', 'button')
      preview.tabIndex = 0
      preview.title = t('크게 보기')
      preview.setAttribute('aria-label', 'Mermaid · ' + preview.title)
      preview.onclick = mounted.expand
      preview.onkeydown = (e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault()
          mounted.expand()
        }
      }
    }
    dom.append(preview)
    mounted.render(node.textContent)
  }
  return {
    dom,
    contentDOM,
    ignoreMutation: (m) =>
      m.type !== 'selection' && !contentDOM.contains(m.target),
    stopEvent: (e) => !!e.target.closest('.object-tools,.embed-preview'),
    update(next) {
      if (!next.sameMarkup(node)) return false
      node = next
      if (mounted) {
        clearTimeout(timer)
        timer = setTimeout(() => mounted.render(node.textContent), 250)
      }
      return true
    },
    destroy() {
      stopListening?.()
      clearTimeout(timer)
      mounted?.destroy?.()
    },
  }
}
function inlineObject(ctx, node, view, getPos) {
  const { src, alt } = node.attrs
  const provider = embedded(node.attrs)
  const block = readBlock(src)
  const file = attachment(node.attrs)
  if (!provider && !block && !file) return
  const del = view.editable ? remove(view, getPos) : null
  if (block?.key === 'whiteboard' && !ctx.private)
    return boardEmbed({ textContent: block.value }, del)
  const dom = el('span', null, 'media-block inline-object')
  dom.contentEditable = 'false'
  const tools = bar(provider?.name || block?.key || t('파일 첨부'))
  let mounted
  if (provider) {
    dom.append(playerElement(provider, src, ctx.private))
    if (del)
      tools.append(
        btn(
          t('링크로 변경'),
          'link',
          () => {
            const pos = getPos()
            if (pos == null) return
            const { schema, tr } = view.state
            view.dispatch(
              tr.replaceWith(
                pos,
                pos + node.nodeSize,
                schema.text(src, [schema.marks.link.create({ href: src })]),
              ),
            )
          },
          'plain',
        ),
      )
  } else if (file) {
    const path = ctx.path(src)
    const button = btn(
      alt || src,
      isPDF(path) ? 'file-text' : 'download',
      async () => {
        if (!path || !ctx.exists(path)) throw Error(t('파일을 열 수 없습니다.'))
        const blob = await ctx.get(path)
        if (!view.isDestroyed) {
          if (isPDF(path)) openPDF(alt || path, blob, ctx.download)
          else ctx.download(alt || path.split('/').pop(), blob)
        }
      },
      'file-chip',
    )
    button.title = isPDF(path) ? t('PDF 열기') : t('다운로드')
    dom.append(button)
  } else {
    const { key, value } = block
    const plugin = embeds[key]
    const stage = el('span', null, 'embed-preview')
    dom.classList.add('cell-block')
    dom.append(stage)
    if (plugin) {
      mounted = plugin.mount(stage)
      mounted.render(value)
    } else stage.append(el('code', value))
    const replace = (text) => {
      if (view.isDestroyed || !text || text === value) return
      const pos = getPos()
      if (pos == null) return
      view.dispatch(
        closeHistory(view.state.tr).setNodeMarkup(
          pos,
          null,
          cellBlock(key, text),
        ),
      )
    }
    if (del) {
      if (key === 'mermaid')
        tools.append(
          btn(
            t('스타일'),
            'palette',
            () => styleDiagram(value, replace),
            'plain',
          ),
        )
      const edit = () => {
        const body = modal(plugin?.label || t('셀 안의 코드'))
        const input = el('textarea', null, 'cell-source')
        input.rows = 10
        input.value = value
        input.spellcheck = false
        input.setAttribute('aria-label', t('코드 편집'))
        const apply = btn(
          t('적용'),
          'check',
          () => {
            replace(input.value)
            close()
          },
          'primary',
        )
        body.append(input, apply)
        refresh()
        input.focus()
      }
      tools.append(btn(t('코드 편집'), 'code-xml', edit, 'plain'))
      stage.ondblclick = edit
      if (mounted?.expand)
        tools.append(
          btn(t('크게 보기'), 'maximize-2', mounted.expand, 'plain', true),
        )
    } else if (mounted?.expand) {
      stage.tabIndex = 0
      stage.setAttribute('role', 'button')
      stage.setAttribute('aria-label', t('크게 보기'))
      stage.onclick = mounted.expand
      stage.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          mounted.expand()
        }
      }
    }
  }
  if (del) {
    dom.tabIndex = 0
    tools.append(del)
    dom.prepend(tools)
  }
  return {
    dom,
    stopEvent: (e) => !!e.target.closest('button,a,iframe,.embed-preview'),
    ignoreMutation: () => true,
    destroy: () => mounted?.destroy?.(),
  }
}
export function media(ctx, node, view, getPos) {
  const chip = inlineChip(node, view, getPos)
  if (chip) return chip
  const object = inlineObject(ctx, node, view, getPos)
  if (object) return object
  const { src, alt, title } = node.attrs
  const video = /\.(mp4|mov|webm|ogv|m4v)([?#]|$)/i.test(src) || alt === 'video'
  const audio =
    /\.(mp3|m4a|aac|wav|flac|ogg|opus)([?#]|$)/i.test(src) || alt === 'audio'
  const drawing = src.endsWith('.drawio.png') && ctx.path(src)
  const asset = el(video ? 'video' : audio ? 'audio' : 'img')
  const dom = el('span', null, 'media-block')
  dom.contentEditable = 'false'
  asset.alt = alt || ''
  if (title) asset.title = title
  if (video || audio) {
    if (video) asset.playsInline = true
    asset.controls = true
    asset.preload = 'metadata'
  }
  const url = ctx.url(src)
  if (url) asset.src = url
  if (view.editable) {
    const tools = bar(
      drawing ? 'draw.io' : audio ? 'Audio' : video ? t('동영상') : t('이미지'),
    )
    const edit = (attrs) => {
      const pos = getPos()
      if (pos != null && !view.isDestroyed)
        view.dispatch(
          closeHistory(view.state.tr).setNodeMarkup(pos, null, {
            ...node.attrs,
            ...attrs,
          }),
        )
    }
    if (drawing) {
      const reopen = () => draw(ctx, drawing.slice(0, -4))
      asset.title = t('두 번 눌러 draw.io 편집')
      asset.ondblclick = reopen
      tools.append(btn(t('편집'), 'pencil', reopen, 'plain'))
    } else {
      tools.append(
        btn(
          t('교체'),
          'upload',
          () =>
            pick(
              { accept: audio ? 'audio/*' : video ? 'video/*' : 'image/*' },
              ([file]) => {
                if (!file || view.isDestroyed || getPos() == null) return
                const path = ctx.unique(file.name)
                ctx.put(path, file)
                edit({ src: ctx.relative(path) })
              },
            ),
          'plain',
        ),
      )
    }
    tools.append(
      btn(
        t('설명'),
        'type',
        () => {
          const caption = prompt(t('설명'), title || '')
          if (caption != null) edit({ title: caption.trim() || null })
        },
        'plain',
      ),
      remove(view, getPos),
    )
    dom.tabIndex = 0
    dom.append(tools)
  }
  dom.append(asset)
  if (title) dom.append(el('span', title, 'caption'))
  return {
    dom,
    stopEvent: (e) => !!e.target.closest('.object-tools,video,audio'),
    ignoreMutation: () => true,
  }
}
