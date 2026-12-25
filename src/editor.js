import { t, lang } from './i18n'
import { DragHandle } from '@tiptap/extension-drag-handle'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Image } from '@tiptap/extension-image'
import { CodeBlock } from '@tiptap/extension-code-block'
import { CurrentCell, tableControls } from './table'
import { TableKit } from '@tiptap/extension-table'
import { $, el, btn, refresh, pick, modal, close, toast, guard } from './ui'

// The stock paragraph unwraps a lone Markdown image as a block. Our media nodes are inline.
const MediaParagraph = Paragraph.extend({
  parseMarkdown(token, helpers) {
    if (token.tokens?.length === 1 && token.tokens[0].type === 'image') {
      return helpers.createNode(
        'paragraph',
        undefined,
        helpers.parseInline(token.tokens),
      )
    }
    return this.parent(token, helpers)
  },
})
const diagrams = new Map()
window.addEventListener('message', (e) => {
  const item = diagrams.get(e.source)
  if (!item) return
  if (e.data === 'ready') item.send()
  else if (Number.isFinite(e.data?.height))
    item.frame.height = String(Math.min(4000, Math.max(40, e.data.height + 6)))
})
const Fences = CodeBlock.extend({
  addNodeView() {
    return ({ node, editor }) => {
      const dom = el('div', null, 'block'),
        pre = el('pre'),
        contentDOM = el('code')
      pre.append(contentDOM)
      dom.append(pre)
      const isGraph = node.attrs.language === 'mermaid'
      const frame = el('iframe')
      let timer, win
      function send() {
        win?.postMessage(node.textContent, '*')
      }
      if (isGraph) {
        frame.setAttribute('sandbox', 'allow-scripts')
        frame.contentEditable = 'false'
        frame.title = 'Mermaid'
        frame.src = '/diagram.html#' + lang
        dom.append(frame)
        pre.hidden = !editor.isEditable
        queueMicrotask(() => {
          win = frame.contentWindow
          if (win) diagrams.set(win, { frame, send })
        })
      }
      return {
        dom,
        contentDOM,
        ignoreMutation: (m) =>
          m.type !== 'selection' && !contentDOM.contains(m.target),
        update(next) {
          if (
            next.type !== node.type ||
            node.attrs.language !== next.attrs.language
          )
            return false
          node = next
          if (isGraph) {
            clearTimeout(timer)
            timer = setTimeout(send, 350)
          }
          return true
        },
        destroy() {
          clearTimeout(timer)
          diagrams.delete(win)
        },
      }
    }
  },
})
// Each row is also a slash command. Add one here to extend both keyboard and touch menus.
export const commands = [
  [
    t('제목'),
    'heading-2',
    (c) => c.toggleHeading({ level: 2 }).run(),
    'heading',
  ],
  [t('굵게'), 'bold', (c) => c.toggleBold().run(), 'bold'],
  [t('기울임'), 'italic', (c) => c.toggleItalic().run(), 'italic'],
  [t('목록'), 'list', (c) => c.toggleBulletList().run(), 'list'],
  [
    t('체크리스트'),
    'list-checks',
    (c) => c.toggleTaskList().run(),
    'task checklist',
  ],
  [
    t('표'),
    'table-2',
    (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    'table',
  ],
  [t('문서 연결'), 'file-plus', (_, ctx) => ctx.link(ctx.editor), 'page wiki'],
  [t('이미지'), 'image', (_, ctx) => ctx.media('image/*'), 'image'],
  [t('동영상'), 'film', (_, ctx) => ctx.media('video/*'), 'video'],
  [
    'Mermaid',
    'workflow',
    (c) =>
      c
        .insertContent([
          {
            type: 'codeBlock',
            attrs: { language: 'mermaid' },
            content: [
              { type: 'text', text: t('flowchart LR\n  A[시작] --> B[완료]') },
            ],
          },
          { type: 'paragraph' },
        ])
        .run(),
    'diagram',
  ],
  ['draw.io', null, (_, ctx) => draw(ctx), 'drawio'],
  [t('인용문'), null, (c) => c.toggleBlockquote().run(), 'quote'],
  [t('코드 블록'), null, (c) => c.toggleCodeBlock().run(), 'code'],
  [t('구분선'), null, (c) => c.setHorizontalRule().run(), 'divider'],
  [
    t('링크'),
    'link',
    (c) => {
      const href = prompt(t('링크 주소'))
      if (href) c.extendMarkRange('link').setLink({ href }).run()
    },
    'link',
  ],
]
function draw(ctx, existing) {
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
export function markdown(ctx, content, editable) {
  const menu = $('#slash')
  let range,
    active = 0,
    rows = []
  function hide() {
    menu.hidden = true
    range = null
  }
  function execute(row) {
    if (row[3] === 'table' && editor.isActive('table')) return
    if (range) editor.commands.deleteRange(range)
    hide()
    // Give keyboard input a target synchronously, even on the first keystroke
    // after the user pressed a toolbar button.
    editor.view.focus()
    row[2](editor.chain(), ctx)
  }
  function show(from, to, term = '') {
    const inTable = editor.isActive('table')
    rows = commands.filter(
      (row) =>
        (!inTable || row[3] !== 'table') &&
        (row[0] + ' ' + row[3]).toLowerCase().includes(term.toLowerCase()),
    )
    if (!rows.length) return hide()
    range = { from, to }
    active = 0
    menu.replaceChildren(
      ...rows.map((row) => btn(row[0], row[1], () => execute(row), 'plain')),
    )
    menu.children[0].classList.add('chosen')
    menu.hidden = false
    menu.scrollTop = 0
    const { left, bottom, top } = editor.view.coordsAtPos(to)
    menu.style.left = Math.max(5, Math.min(innerWidth - 210, left)) + 'px'
    menu.style.top =
      (bottom + 260 < innerHeight ? bottom + 5 : Math.max(5, top - 255)) + 'px'
    refresh()
  }
  function update() {
    ctx.dirty()
    const { $from, empty } = editor.state.selection
    const m =
      empty &&
      $from.parent.isTextblock &&
      !$from.parent.type.spec.code &&
      /(?:^|\s)\/([^\s/]*)$/.exec(
        $from.parent.textBetween(0, $from.parentOffset),
      )
    if (m) show($from.pos - m[1].length - 1, $from.pos, m[1])
    else hide()
  }
  const Media = Image.extend({
    addNodeView() {
      return ({ node }) => {
        const src = node.attrs.src || ''
        const video =
          /\.(mp4|mov|webm|ogv|m4v)([?#]|$)/i.test(src) ||
          node.attrs.alt === 'video'
        const dom = el(video ? 'video' : 'img')
        dom.alt = node.attrs.alt || ''
        dom.controls = true
        dom.src = ctx.url(src)
        if (editable && src.endsWith('.drawio.png')) {
          dom.title = t('두 번 눌러 draw.io 편집')
          dom.ondblclick = () => draw(ctx, ctx.path(src).slice(0, -4))
        }
        return { dom }
      }
    },
  })
  const editor = new Editor({
    element: $('#surface'),
    editable,
    content,
    contentType: 'markdown',
    extensions: [
      ...(editable
        ? [
            CurrentCell,
            DragHandle.configure({
              render: () => {
                const handle = el('div', '⠿', 'drag-block')
                handle.title = t('블록 이동')
                // The plugin only positions the handle on first hover. Until
                // then the top-left corner belongs to the first block.
                handle.style.visibility = 'hidden'
                return handle
              },
            }),
          ]
        : []),
      TaskList,
      TaskItem.configure({
        nested: true,
        a11y: {
          checkboxLabel: (node) =>
            node.firstChild?.textContent || t('체크리스트'),
        },
      }),
      MediaParagraph,
      StarterKit.configure({
        paragraph: false,
        codeBlock: false,
        link: {
          openOnClick: !editable,
          HTMLAttributes: { rel: 'noreferrer noopener', target: '_blank' },
        },
      }),
      Fences,
      Markdown,
      Media.configure({ inline: true }),
      TableKit.configure({ table: { cellMinWidth: 100 } }),
    ],
    onUpdate: update,
    onSelectionUpdate: ({ editor: e }) => {
      if (range && e.state.selection.from !== range.to) hide()
    },
    editorProps: {
      handleKeyDown(view, e) {
        if (menu.hidden || e.isComposing) return false
        if (e.key === 'Escape') {
          hide()
          return true
        }
        if (e.key === 'Enter') {
          execute(rows[active])
          return true
        }
        if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return false
        menu.children[active].classList.remove('chosen')
        active =
          (active + rows.length + (e.key === 'ArrowDown' ? 1 : -1)) %
          rows.length
        menu.children[active].classList.add('chosen')
        menu.children[active].scrollIntoView({ block: 'nearest' })
        return true
      },
      handlePaste(view, e) {
        const files = [...e.clipboardData.files].filter((f) =>
          /^(image|video)\//.test(f.type),
        )
        if (!editable || !files.length) return false
        files.forEach((f) => ctx.attach(f))
        return true
      },
    },
  })
  ctx.insert = (path, alt) =>
    editor
      .chain()
      .focus()
      .setImage({ src: ctx.relative(path), alt })
      .run()
  ctx.attach = (file) => {
    const path = ctx.unique(file.name)
    ctx.put(path, file)
    ctx.insert(path, file.type.startsWith('video/') ? 'video' : 'image')
  }
  ctx.editor = editor
  editor.attachMedia = ctx.attach
  ctx.media = (accept) => pick({ accept }, (files) => files.forEach(ctx.attach))
  if (editable) {
    $('#tools').append(
      btn(
        t('블록 추가'),
        'plus',
        () => show(editor.state.selection.from, editor.state.selection.to),
        'plain',
        true,
      ),
      ...commands
        .filter((r) => r[1])
        .map((row) => btn(row[0], row[1], () => execute(row), 'plain', true)),
      btn('draw.io', null, () => draw(ctx), 'plain'),
    )
    tableControls(editor)
    menu.onmousedown = (e) => e.preventDefault()
  }
  return editor
}
