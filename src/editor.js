import {
  atomToLink,
  linkToAtom,
  cellBlock,
  linkAtom,
  urlDialog,
} from './inline'
import { player } from './players'
import { editorDrop, transferURL, movable } from './editor-drop'
import { pickBoard } from './whiteboard'
import { pickDate, pickStatus } from './chips'
import { CrepeBuilder } from '@milkdown/crepe/builder'
import { table } from '@milkdown/crepe/feature/table'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { cursor } from '@milkdown/crepe/feature/cursor'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
import { blockEdit } from '@milkdown/crepe/feature/block-edit'
import '@milkdown/crepe/theme/classic.css'
import '@milkdown/crepe/theme/common/prosemirror.css'
import '@milkdown/crepe/theme/common/table.css'
import '@milkdown/crepe/theme/common/block-edit.css'
import '@milkdown/crepe/theme/common/toolbar.css'
import '@milkdown/crepe/theme/common/cursor.css'
import '@milkdown/crepe/theme/common/link-tooltip.css'
import {
  editorViewCtx,
  parserCtx,
  serializerCtx,
  editorViewOptionsCtx,
  commandsCtx,
} from '@milkdown/kit/core'
import { $view, $prose } from '@milkdown/kit/utils'
import { TextSelection, Plugin } from '@milkdown/kit/prose/state'
import { toggleMark, setBlockType } from '@milkdown/kit/prose/commands'
import { wrapInList, liftListItem } from '@milkdown/kit/prose/schema-list'
import { isInTable, selectedRect } from '@milkdown/kit/prose/tables'
import {
  imageSchema,
  listItemSchema,
  codeBlockSchema,
  clearTextInCurrentBlockCommand,
} from '@milkdown/kit/preset/commonmark'
import { createTable } from '@milkdown/kit/preset/gfm'
import { t, lang } from './i18n'
import { $, el, btn, pick, refresh, menuIcon, modal, close } from './ui'
import { draw } from './draw'
import { fence, media, embeds } from './embeds'
import { floatingTools } from './floating'
import { editorToolbar } from './toolbar'
import { commandLabel, slashLabel, slashGroups } from './slash-label'
import {
  encryptSelection,
  lockedBlock,
  isLocked,
  lockPrefix,
} from './locked-block'
import { listCommands } from './list-commands'
import { syntax, chooseLanguage } from './code'
import {
  currentCell,
  headerOnly,
  tableControls,
  tabCell,
  inlineBreaks,
  cellLines,
} from './table'

const korean = {
  'common.confirm': '확인',
  'format.bold': '굵게',
  'format.italic': '기울임',
  'format.strikethrough': '취소선',
  'format.inlineCode': '인라인 코드',
  'format.link': '링크',
  'format.footnote': '각주',
  'block.paragraph': '문단',
  'block.quote': '인용문',
  'block.divider': '구분선',
  'block.table': '표 · Table',
  'slashMenu.textGroup': '텍스트',
  'slashMenu.listGroup': '목록',
  'slashMenu.advancedGroup': '고급',
  'slashMenu.text': '일반 텍스트',
  'slashMenu.bulletList': '글머리 목록',
  'slashMenu.orderedList': '번호 목록',
  'slashMenu.taskList': '체크리스트 · Task',
  'slashMenu.codeBlock': '코드 블록 · Code',
  'blockHandle.add': '블록 추가',
  'link.placeholder': '링크 붙여넣기',
  'link.copy': '링크 복사',
  'link.edit': '링크 편집',
  'link.remove': '링크 삭제',
  'table.addRow': '행 추가',
  'table.addColumn': '열 추가',
  'table.deleteRow': '행 삭제',
  'table.deleteColumn': '열 삭제',
  'table.alignLeft': '왼쪽 정렬',
  'table.alignCenter': '가운데 정렬',
  'table.alignRight': '오른쪽 정렬',
  'footnote.goToDefinition': '각주로 이동',
  'footnote.goToReference': '본문으로 이동',
  'footnote.addDefinition': '각주 추가',
  'footnote.removeReference': '참조 삭제',
  'footnote.removeDefinition': '사용하지 않는 각주 삭제',
  'footnote.missing': '각주가 비었습니다.',
  'footnote.content': '각주 내용',
  'footnote.menu': '각주',
}
for (let i = 1; i <= 6; i++) korean['block.heading' + i] = '제목 ' + i

const editorLocale = Object.fromEntries(
  Object.entries(korean).map(([id, label]) => [
    id,
    lang === 'ko'
      ? label
      : id.startsWith('block.heading')
        ? '見出し ' + id.slice(-1)
        : t(label.split(' · ')[0]),
  ]),
)

function listItem(node, view, getPos) {
  const dom = el('li')
  if (node.attrs.checked == null) return { dom, contentDOM: dom }
  const label = el('label'),
    input = el('input'),
    contentDOM = el('div')
  input.type = 'checkbox'
  input.checked = node.attrs.checked
  input.disabled = !view.editable
  input.setAttribute(
    'aria-label',
    node.firstChild?.textContent || t('체크리스트'),
  )
  dom.dataset.checked = String(input.checked)
  label.contentEditable = 'false'
  label.append(input)
  dom.append(label, contentDOM)
  input.onchange = () => {
    const pos = getPos()
    const current = view.state.doc.nodeAt(pos)
    view.dispatch(
      view.state.tr.setNodeMarkup(pos, null, {
        ...current.attrs,
        checked: input.checked,
      }),
    )
  }
  return {
    dom,
    contentDOM,
    stopEvent: (e) => label.contains(e.target),
    ignoreMutation: (m) => m.type !== 'selection' && label.contains(m.target),
  }
}
function list(view, task) {
  const { state, dispatch } = view
  const { list_item, bullet_list } = state.schema.nodes
  const { $from } = state.selection
  for (let d = $from.depth; d > 0; d--) {
    const item = $from.node(d)
    if (item.type !== list_item) continue
    if (!task && item.attrs.checked == null)
      return liftListItem(list_item)(state, dispatch)
    const checked = task && item.attrs.checked == null ? false : null
    dispatch(
      state.tr.setNodeMarkup($from.before(d), null, { ...item.attrs, checked }),
    )
    return
  }
  wrapInList(bullet_list)(state, (tr) => {
    if (task) {
      const { $from, $to } = tr.selection
      tr.doc.nodesBetween($from.pos, $to.pos, (item, pos) => {
        if (item.type === list_item)
          tr.setNodeMarkup(pos, null, { ...item.attrs, checked: false })
      })
    }
    dispatch(tr)
  })
}
export async function markdown(ctx, content, editable) {
  const ios =
    /Apple Computer/.test(navigator.vendor) &&
    (/Mobile\//.test(navigator.userAgent) || navigator.maxTouchPoints > 2)
  const host = el('div')
  $('#surface').append(host)
  let view, update, floating, commands, controls
  const crepe = new CrepeBuilder({
    root: host,
    defaultValue: content,
    preserveSource: true,
    ariaLabel: 'Markdown',
    locale: lang === 'en' ? {} : editorLocale,
  })
  const insert = (node, focusInside = false) => {
    const { state } = view
    const tr = state.tr
    if (node.isBlock && isInTable(state)) {
      const { tableStart, table } = selectedRect(state)
      tr.insert(tableStart - 1 + table.nodeSize, node)
    } else tr.replaceSelectionWith(node, false)
    if (node.isBlock) {
      // A folded code block must never receive the next keystroke.
      // Resolve the caret before dispatch, including on an empty last line.
      tr.doc.descendants((child, pos) => {
        if (child !== node) return true
        if (node.type === state.schema.nodes.table) {
          tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)))
        } else {
          const end = pos + child.nodeSize
          if (tr.doc.nodeAt(end)?.type !== state.schema.nodes.paragraph)
            tr.insert(end, state.schema.nodes.paragraph.create())
          tr.setSelection(
            TextSelection.near(tr.doc.resolve(focusInside ? pos + 1 : end + 1)),
          )
        }
        return false
      })
    }
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }
  const insertLink = (label, href, range) => {
    const { schema, selection, tr } = view.state
    const info = !label && player(href)
    if (info && !range && selection.empty)
      return insert(schema.nodes.image.create(linkAtom(href, info.name, true)))
    const link = schema.marks.link.create({ href })
    if (range)
      view.dispatch(
        tr
          .replaceWith(range.from, range.to, schema.text(label || href, [link]))
          .scrollIntoView(),
      )
    else if (selection.empty) insert(schema.text(label || href, [link]))
    else view.dispatch(tr.addMark(selection.from, selection.to, link))
    view.focus()
  }
  const insertFence = (name, plugin) => {
    const { schema } = view.state
    const { $from } = view.state.selection
    if (
      isInTable(view.state) ||
      ($from.node(-1)?.type.name === 'list_item' &&
        (!$from.parent.content.size ||
          $from.parentOffset < $from.parent.content.size))
    )
      return chip(cellBlock(name, plugin.sample))
    insert(
      schema.nodes.code_block.create(
        { language: name },
        schema.text(plugin.sample),
      ),
    )
  }
  const mediaNode = (file) => {
    const type = /^(image|video|audio)\//.exec(file.type)?.[1]
    const path = ctx.unique(file.name, type ? 'media' : 'attachments')
    ctx.put(path, file)
    const src = ctx.relative(path)
    return view.state.schema.nodes.image.create(
      type ? { src, alt: type } : linkAtom(src, file.name),
    )
  }
  const attachMedia = (file) => {
    if (!view.isDestroyed) insert(mediaNode(file))
  }
  ctx.insert = (path, alt) =>
    insert(
      view.state.schema.nodes.image.create({ src: ctx.relative(path), alt }),
    )
  const upload = (accept) =>
    pick({ accept, multiple: true }, (files) => files.forEach(attachMedia))
  const chip = (attrs) => insert(view.state.schema.nodes.image.create(attrs))
  const encrypt = () =>
    encryptSelection(
      view,
      crepe.editor.action((c) => c.get(serializerCtx)),
      insert,
    )
  const objects = [
    [
      t('화이트보드'),
      'presentation',
      () =>
        pickBoard(
          ctx.api,
          (id) => insertFence('whiteboard', { sample: id }),
          ctx.visibility,
        ),
      'whiteboard',
    ],
    [t('날짜 및 시간'), 'calendar-days', () => pickDate(chip), 'date time'],
    [t('상태'), 'circle-dot', () => pickStatus(chip), 'status'],
    [t('문서 연결'), 'file-plus', () => ctx.link({ insertLink }), 'page'],
    [t('이미지'), 'image', () => upload('image/*'), 'image'],
    [t('동영상'), 'film', () => upload('video/*'), 'video'],
    [t('파일 첨부'), 'files', () => upload(''), 'file'],
    [t('임베드 URL'), 'external-link', () => urlDialog(insertLink), 'embed'],
    [t('링크'), 'link', () => ctx.link({ insertLink }), 'link'],
    ...Object.entries(embeds).map(([key, plugin]) => [
      plugin.label,
      plugin.icon,
      () => insertFence(key, plugin),
      key,
    ]),
    [t('암호화'), 'lock-keyhole', encrypt, 'encrypt'],
    ['draw.io', null, () => draw(ctx), 'drawio'],
  ].filter((item) => !ctx.private || item[3] !== 'whiteboard')
  const run = (command) => command(view.state, view.dispatch)
  const toggleHeading = () => {
    const { nodes } = view.state.schema
    run(
      view.state.selection.$from.parent.type === nodes.heading
        ? setBlockType(nodes.paragraph)
        : setBlockType(nodes.heading, { level: 2 }),
    )
  }
  const cellCode = () => {
    const b = modal(t('셀 안의 코드'))
    const input = el('textarea', null, 'cell-source')
    input.rows = 7
    input.spellcheck = false
    b.append(
      input,
      btn(
        t('삽입'),
        'check',
        () => {
          if (!input.value) return
          close()
          chip(cellBlock('code', input.value))
        },
        'primary',
      ),
    )
    refresh()
    input.focus()
  }
  const buttons = [
    [t('제목'), 'heading-2', toggleHeading],
    [t('굵게'), 'bold', () => run(toggleMark(view.state.schema.marks.strong))],
    [
      t('기울임'),
      'italic',
      () => run(toggleMark(view.state.schema.marks.emphasis)),
    ],
    [t('목록'), 'list', () => list(view, false)],
    [t('체크리스트'), 'list-checks', () => list(view, true)],
    [
      t('표'),
      'table-2',
      () => insert(crepe.editor.action((c) => createTable(c, 3, 3))),
    ],
    [
      t('코드 블록'),
      'code-xml',
      () =>
        isInTable(view.state)
          ? cellCode()
          : chooseLanguage('', (language) =>
              insert(
                view.state.schema.nodes.code_block.create({ language }),
                true,
              ),
            ),
    ],
    ...objects,
  ]
  crepe.addFeature(table, { selectCellOnClick: false })
  if (editable) {
    crepe
      .addFeature(cursor)
      .addFeature(linkTooltip)
      .addFeature(toolbar)
      .addFeature(blockEdit, {
        blockHandle: { getOffset: () => 8 },
        ...slashGroups(),
        buildMenu(builder) {
          const group = builder.addGroup(
            'wikigent',
            slashLabel('Insert', t('삽입')),
          )
          for (const [label, icon, action, id] of objects) {
            group.addItem(id, {
              label: commandLabel(label, id),
              icon: menuIcon(icon || 'pencil'),
              onRun: (c) => {
                c.get(commandsCtx).call(clearTextInCurrentBlockCommand.key)
                action()
              },
            })
          }
        },
      })
  }
  crepe.setReadonly(!editable)
  crepe.editor
    .use(atomToLink)
    .use(linkToAtom)
    .use(syntax)
    .use(headerOnly)
    .use(inlineBreaks)
    .use($view(listItemSchema.node, () => listItem))
    .use(
      $view(
        codeBlockSchema.node,
        (c) => (node, v, pos) =>
          movable(
            v,
            pos,
            isLocked(node.attrs.language)
              ? lockedBlock(node, v, pos, () => c.get(parserCtx))
              : fence(node, v, pos, ctx.private),
          ),
      ),
    )
    .use(
      $view(
        imageSchema.node,
        (c) => (node, v, pos) =>
          movable(
            v,
            pos,
            lockPrefix.test(node.attrs.src)
              ? lockedBlock(node, v, pos, () => c.get(parserCtx))
              : media(ctx, node, v, pos),
          ),
      ),
    )
  if (editable)
    crepe.editor
      .use(currentCell)
      .use(
        $prose(
          () =>
            new Plugin({
              view: () => ({
                update(v, prev) {
                  if (!update) return
                  if (v.state.doc !== prev.doc) ctx.dirty()
                  if (
                    v.state.doc !== prev.doc ||
                    !v.state.selection.eq(prev.selection)
                  )
                    commands?.update()
                  update()
                },
              }),
            }),
        ),
      )
      .config((c) =>
        c.update(editorViewOptionsCtx, (options) => ({
          ...options,
          handleKeyDown(v, e) {
            if (commands?.key(e)) return true
            if (
              e.key === 'Enter' &&
              !e.isComposing &&
              !v.composing &&
              !e.shiftKey &&
              !e.metaKey &&
              !e.ctrlKey
            ) {
              const { empty, $from } = v.state.selection
              const raw = $from.parent.textContent
              const info = player(raw)
              if (
                info &&
                empty &&
                $from.parent.type.name === 'paragraph' &&
                $from.parent.childCount === 1 &&
                $from.parent.firstChild.isText &&
                !$from.parent.firstChild.marks.some(
                  (m) => m.type.name !== 'link',
                ) &&
                $from.parentOffset === raw.length
              ) {
                const atom = v.state.schema.nodes.image.create(
                  linkAtom(raw, info.name, true),
                )
                v.dispatch(
                  v.state.tr.replaceWith($from.start(), $from.end(), atom),
                )
                return true
              }
            }
            if (
              e.key === 'Enter' &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              !e.isComposing &&
              e.keyCode !== 229 &&
              !v.composing &&
              cellLines(v)
            )
              return true
            return tabCell(v, e)
          },
          handleDOMEvents: {
            ...options.handleDOMEvents,
            keydown(v, e) {
              // iOS defers ProseMirror's Enter handler for up to 200 ms.
              // Handle a cell break once, before that timer can put the
              // break after the next word. Other browsers sync pending
              // selection changes in the regular key handler.
              if (
                ios &&
                e.key === 'Enter' &&
                e.cancelable &&
                e.keyCode !== 229 &&
                !e.isComposing &&
                !v.composing &&
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                isInTable(v.state) &&
                v.props.handleKeyDown(v, e)
              ) {
                e.preventDefault()
                return true
              }
              return options.handleDOMEvents?.keydown?.(v, e) ?? false
            },
            beforeinput(v, e) {
              if (
                e.cancelable &&
                !e.isComposing &&
                !v.composing &&
                (e.inputType === 'insertParagraph' ||
                  e.inputType === 'insertLineBreak' ||
                  (e.inputType === 'insertText' &&
                    /[\r\n]/.test(e.data || ''))) &&
                cellLines(v, e.inputType === 'insertText' ? e.data : '\n')
              ) {
                e.preventDefault()
                return true
              }
              // WebKit can split a single multiline insertion into paragraphs
              // outside the code node, even though both lines appear on screen.
              const { $from, $to } = v.state.selection
              if (
                e.cancelable &&
                !e.isComposing &&
                e.inputType === 'insertText' &&
                /[\r\n]/.test(e.data || '') &&
                $from.parent.type.spec.code &&
                $from.sameParent($to)
              ) {
                e.preventDefault()
                v.dispatch(
                  v.state.tr
                    .insertText(e.data.replace(/\r\n?/g, '\n'))
                    .scrollIntoView(),
                )
                return true
              }
              return options.handleDOMEvents?.beforeinput?.(v, e) ?? false
            },
          },
          handleTextInput(v, from, to, text) {
            const at = v.state.doc.resolve(from)
            if (
              from !== to ||
              at.parent.type.spec.code ||
              at.marks().some((m) => m.type.spec.code)
            )
              return false
            const previous = at.nodeBefore?.text || ''
            if (text !== '[[' && !(text === '[' && previous.endsWith('[')))
              return false
            const range = {
              from: from - (2 - text.length),
              to: from + text.length,
            }
            v.dispatch(v.state.tr.insertText(text, from, to))
            ctx.link({
              insertLink: (label, href) => insertLink(label, href, range),
            })
            return true
          },
          handlePaste(v, e) {
            const files = [...e.clipboardData.files]
            const text = e.clipboardData.getData('text/plain')
            if (
              !files.length &&
              /[\r\n]/.test(text) &&
              !text.includes('\t') &&
              !/<table\b/i.test(e.clipboardData.getData('text/html')) &&
              cellLines(v, text)
            )
              return true
            const raw = transferURL(e.clipboardData)
            if (!files.length || player(raw)) {
              const { empty, $from } = v.state.selection
              if (
                !empty ||
                !/^https?:\/\/[^\s]+$/i.test(raw) ||
                !URL.canParse(raw) ||
                new URL(raw).username ||
                new URL(raw).password ||
                $from.parent.type.spec.code ||
                $from
                  .marks()
                  .some((m) => m.type.spec.code || m.type.name === 'link')
              )
                return false
              insertLink(null, raw)
              return true
            }
            files.forEach(attachMedia)
            return true
          },
        })),
      )
  await crepe.create()
  view = crepe.editor.action((c) => c.get(editorViewCtx))
  view.dom.classList.add('wikigent-md')
  if (editable && host.isConnected) {
    const more = btn(
      t('삽입'),
      'plus',
      () => {
        const body = modal(t('삽입'))
        const grid = el('div', null, 'insert-grid')
        for (const [label, icon, action] of buttons.slice(3)) {
          const control = btn(
            label,
            icon || 'pencil',
            () => {
              close()
              view.focus()
              action()
            },
            'plain',
          )
          if (icon === 'table-2') control.disabled = isInTable(view.state)
          grid.append(control)
        }
        body.append(grid)
        refresh()
      },
      'plain insert-menu',
      true,
    )
    controls = editorToolbar($('#tools'), more)
    controls.track.append(
      ...buttons.map(([label, icon, action]) =>
        btn(
          label,
          icon || 'pencil',
          () => {
            view.focus()
            if (icon === 'table-2' && isInTable(view.state)) return
            action()
          },
          'plain',
          !!icon,
        ),
      ),
    )
    const syncTable = tableControls(view, controls.track)
    floating = floatingTools(view)
    const { nodes } = view.state.schema
    commands = listCommands(view, [
      ...objects,
      [
        t('표'),
        'table-2',
        () => insert(crepe.editor.action((c) => createTable(c, 3, 3))),
        'table',
      ],
      [
        t('코드 블록'),
        'code-xml',
        () =>
          isInTable(view.state)
            ? cellCode()
            : insert(nodes.code_block.create(), true),
        'code',
      ],
      [
        t('인용문'),
        'quote',
        () =>
          insert(nodes.blockquote.create(null, nodes.paragraph.create()), true),
        'quote',
      ],
      ...Array.from({ length: 6 }, (_, i) => [
        t('제목') + ' ' + (i + 1),
        'heading-2',
        () => insert(nodes.heading.create({ level: i + 1 }), true),
        'h' + (i + 1) + ' heading',
      ]),
      [t('구분선'), 'minus', () => insert(nodes.hr.create()), 'divider'],
    ])
    update = () => {
      host.classList.toggle('editing-cell', isInTable(view.state))
      floating.update(syncTable())
    }
    update()
    refresh()
  }
  const drop = editable ? editorDrop(view, mediaNode) : null
  return {
    view,
    drop,
    link: () => ctx.link({ insertLink }),
    select(pos) {
      const { doc, tr } = view.state
      const next = TextSelection.near(
        doc.resolve(pos),
        pos === doc.content.size ? -1 : 1,
      )
      view.dispatch(tr.setSelection(next))
    },
    getMarkdown: () => crepe.getMarkdown(),
    destroy() {
      drop?.destroy()
      controls?.destroy()
      commands?.destroy()
      floating?.destroy()
      update = null
      host.remove()
      crepe.destroy()
    },
  }
}
