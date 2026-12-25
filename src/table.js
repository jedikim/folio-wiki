import { Extension } from '@tiptap/core'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { TableMap, isInTable, selectedRect } from '@tiptap/pm/tables'
import { closeHistory } from '@tiptap/pm/history'
import { t } from './i18n'
import { $, btn, el } from './ui'

// Keep the selected cell visible even when a toolbar button has keyboard focus.
export const CurrentCell = Extension.create({
  name: 'currentCell',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          decorations(state) {
            if (!isInTable(state) || state.selection.$anchorCell) return null
            const { tableStart, map, top, left } = selectedRect(state)
            const pos = tableStart + map.map[top * map.width + left]
            const cell = state.doc.nodeAt(pos)
            return DecorationSet.create(state.doc, [
              Decoration.node(pos, pos + cell.nodeSize, {
                class: 'current-cell',
              }),
            ])
          },
        },
      }),
    ]
  },
})

// Pipe tables have exactly one header. Without this, removing the first row
// or inserting above it causes an extra empty row to appear after saving.
function finishEdit(tr, rect, action) {
  const { tableStart, top, left, bottom, right } = rect
  const table = tr.doc.nodeAt(tableStart - 1)
  const map = TableMap.get(table)
  const { tableHeader, tableCell } = tr.doc.type.schema.nodes
  table.forEach((row, offset, index) => {
    const type = index === 0 ? tableHeader : tableCell
    row.forEach((cell, colOffset) => {
      if (cell.type !== type)
        tr.setNodeMarkup(tableStart + offset + 1 + colOffset, type, cell.attrs)
    })
  })
  const row = Math.min(action === 'addRowAfter' ? bottom : top, map.height - 1)
  const col = Math.min(
    action === 'addColumnAfter' ? right : left,
    map.width - 1,
  )
  const target = tableStart + map.map[row * map.width + col]
  tr.setSelection(
    TextSelection.near(tr.doc.resolve(target + 1)),
  ).scrollIntoView()
  return true
}

export function tableControls(editor) {
  const bar = el('div')
  bar.id = 'tableTools'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', t('표 편집'))
  const controls = new Map()
  const tools = $('#tools')
  tools.after(bar)
  // Mouse clicks should preserve the range. Touch users can also scroll the bar.
  bar.onmousedown = (event) => event.preventDefault()
  function apply(action) {
    if (!isInTable(editor.state)) return
    const rect = selectedRect(editor.state)
    if (action === 'deleteTable' && !confirm(t('표 전체를 삭제할까요?'))) return
    const chain = editor
      .chain()
      .command(({ tr }) => {
        closeHistory(tr)
        return true
      })
      [action]()
    if (action !== 'deleteTable')
      chain.command(({ tr }) => finishEdit(tr, rect, action))
    chain.run()
    editor.view.focus()
  }
  for (const [action, label, icon] of [
    ['addRowBefore', t('위에 행 추가'), 'arrow-up'],
    ['addRowAfter', t('아래에 행 추가'), 'arrow-down'],
    ['deleteRow', t('행 삭제')],
    ['addColumnBefore', t('왼쪽에 열 추가'), 'arrow-left'],
    ['addColumnAfter', t('오른쪽에 열 추가'), 'arrow-right'],
    ['deleteColumn', t('열 삭제')],
    ['deleteTable', t('표 삭제'), 'trash-2'],
  ]) {
    const control = btn(
      label,
      icon,
      () => apply(action),
      action.startsWith('delete') ? 'plain danger' : 'plain',
    )
    control.dataset.action = action
    bar.append(control)
    controls.set(action, control)
  }
  const undo = btn(
    t('실행 취소'),
    'undo-2',
    () => editor.chain().focus().undo().run(),
    'plain',
    true,
  )
  const redo = btn(
    t('다시 실행'),
    'redo-2',
    () => editor.chain().focus().redo().run(),
    'plain',
    true,
  )
  tools.append(undo, redo)
  const insert = tools.querySelector('[title="' + t('표') + '"]')
  const update = () => {
    const state = editor.state
    const rect = isInTable(state) ? selectedRect(state) : null
    bar.hidden = !rect && !editor.view.dom.querySelector('table')
    insert.disabled = !!rect
    for (const [action, control] of controls) {
      control.disabled =
        !rect ||
        (action === 'deleteRow' &&
          rect.bottom - rect.top === rect.map.height) ||
        (action === 'deleteColumn' && rect.right - rect.left === rect.map.width)
    }
    undo.disabled = !editor.can().undo()
    redo.disabled = !editor.can().redo()
  }
  editor.on('transaction', update)
  editor.on('destroy', () => bar.remove())
  update()
}
