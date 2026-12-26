import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import {
  TableMap,
  isInTable,
  selectedRect,
  goToNextCell,
} from '@milkdown/kit/prose/tables'
import {
  closeHistory,
  undo,
  redo,
  undoDepth,
  redoDepth,
} from '@milkdown/kit/prose/history'
import { htmlSchema } from '@milkdown/kit/preset/commonmark'
import { tableSchema } from '@milkdown/kit/preset/gfm'
import { $prose } from '@milkdown/kit/utils'
import { t } from './i18n'
import { btn, el, refresh } from './ui'

// A pipe-table cell serializes one paragraph. A literal <br> survives
// the GFM writer, including consecutive breaks and a final empty line.
// Render only this exact tag as a break. All other HTML stays inert.
export const inlineBreaks = htmlSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx)
  return {
    ...base,
    toDOM: (node) =>
      /^<br\s*\/?\s*>$/i.test(node.attrs.value)
        ? ['br', { 'data-cell-break': 'true' }]
        : base.toDOM(node),
    parseDOM: [
      {
        tag: 'br[data-cell-break]',
        priority: 70,
        getAttrs: () => ({ value: '<br>' }),
      },
      ...base.parseDOM,
    ],
  }
})

export function cellLines(view, text = '\n') {
  const { schema, selection, tr } = view.state
  const { $from, $to, from, to } = selection
  if (
    !isInTable(view.state) ||
    !$from.sameParent($to) ||
    $from.parent.type !== schema.nodes.paragraph
  )
    return false
  const nodes = []
  const marks = $from.marks()
  for (const [index, line] of text.split(/\r\n?|\n/).entries()) {
    if (index) nodes.push(schema.nodes.html.create({ value: '<br>' }))
    if (line) nodes.push(schema.text(line, marks))
  }
  tr.replaceWith(from, to, nodes)
  tr.setSelection(
    TextSelection.create(
      tr.doc,
      from + nodes.reduce((n, item) => n + item.nodeSize, 0),
    ),
  )
  view.dispatch(tr.scrollIntoView())
  return true
}

// GFM allows a header and separator without body rows.
export const headerOnly = tableSchema.extendSchema((prev) => (ctx) => ({
  ...prev(ctx),
  content: 'table_header_row table_row*',
}))
export const currentCell = $prose(
  () =>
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
)

// A pipe table has one header. Promote or demote rows in the same undo
// step as insertion/deletion, retaining cell marks and column alignment.
function change(view, action) {
  const { state } = view
  if (!isInTable(state)) return
  const { table, tableStart, top, bottom, left, right, map } =
    selectedRect(state)
  const start = tableStart - 1
  const tr = closeHistory(state.tr)
  if (action === 'deleteTable') {
    if (!confirm(t('표 전체를 삭제할까요?'))) return
    view.dispatch(tr.delete(start, start + table.nodeSize).scrollIntoView())
    view.focus()
    return
  }
  const rows = table.content.content.map((row) => [...row.content.content])
  const alignment = rows[0].map((cell) => cell.attrs.alignment)
  let row = top,
    col = left
  if (action === 'deleteRow') rows.splice(top, bottom - top)
  else if (action === 'deleteColumn') {
    rows.forEach((r) => r.splice(left, right - left))
    alignment.splice(left, right - left)
  } else if (action.startsWith('addColumn')) {
    if (action === 'addColumnAfter') col = right
    rows.forEach((r) => r.splice(col, 0, null))
    alignment.splice(col, 0, null)
  } else {
    if (action === 'addRowAfter' || action === 'tab') row = bottom
    if (action === 'tab') col = 0
    rows.splice(row, 0, Array(map.width).fill(null))
  }
  if (!rows.length || !alignment.length) return
  const n = state.schema.nodes
  const next = table.type.createChecked(
    null,
    rows.map((cells, i) => {
      const cellType = i === 0 ? n.table_header : n.table_cell
      const rowType = i === 0 ? n.table_header_row : n.table_row
      return rowType.createChecked(
        null,
        cells.map((cell, j) =>
          cell
            ? cellType.createChecked(cell.attrs, cell.content)
            : cellType.createAndFill({ alignment: alignment[j] }),
        ),
      )
    }),
  )
  tr.replaceWith(start, start + table.nodeSize, next)
  const grid = TableMap.get(next)
  const dest =
    tableStart +
    grid.map[
      Math.min(row, grid.height - 1) * grid.width +
        Math.min(col, grid.width - 1)
    ]
  tr.setSelection(TextSelection.near(tr.doc.resolve(dest + 1)))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

export function tabCell(view, e) {
  if (e.key !== 'Tab' || e.isComposing || !isInTable(view.state)) return false
  if (goToNextCell(e.shiftKey ? -1 : 1)(view.state, view.dispatch)) return true
  if (e.shiftKey) return false
  change(view, 'tab')
  return true
}

export function tableControls(view, tools) {
  const bar = el('div')
  bar.id = 'tableTools'
  bar.hidden = true
  bar.contentEditable = 'false'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', t('표 편집'))
  bar.onmousedown = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  bar.onpointerdown = (e) => e.stopPropagation()
  bar.onclick = (e) => e.stopPropagation()
  const controls = new Map()
  const apply = (action) => change(view, action)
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
  const run = (command) => {
    command(view.state, view.dispatch)
    view.focus()
  }
  const back = btn(t('실행 취소'), 'undo-2', () => run(undo), 'plain', true)
  const forward = btn(t('다시 실행'), 'redo-2', () => run(redo), 'plain', true)
  tools.append(back, forward)
  const insert = tools.querySelector('[title="' + t('표') + '"]')
  return () => {
    const { state } = view
    const rect = isInTable(state) ? selectedRect(state) : null
    const parent = rect
      ? view.nodeDOM(rect.tableStart - 1)
      : view.dom.querySelector('.milkdown-table-block')
    if (parent && parent !== bar.parentNode) {
      parent.prepend(bar)
      refresh()
    }
    insert.disabled = !!rect
    for (const [action, control] of controls) {
      control.disabled =
        !rect ||
        (action === 'deleteRow' &&
          rect.bottom - rect.top === rect.map.height) ||
        (action === 'deleteColumn' && rect.right - rect.left === rect.map.width)
    }
    back.disabled = !undoDepth(state)
    forward.disabled = !redoDepth(state)
    return rect && parent ? bar : null
  }
}
