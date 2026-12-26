import { shift } from '@floating-ui/dom'
import { SlashProvider } from '@milkdown/kit/plugin/slash'
import { TextSelection } from '@milkdown/kit/prose/state'
import { liftListItem, sinkListItem } from '@milkdown/kit/prose/schema-list'
import { closeHistory } from '@milkdown/kit/prose/history'
import { isInTable } from '@milkdown/kit/prose/tables'
import { el, menuIcon } from './ui'
import { t } from './i18n'
import { commandLabel, slashLabel } from './slash-label'

// Crepe suppresses typed slash commands inside list items. Match only the
// command at the cursor, never a path, a URL or code in the preceding text.
function trigger(view) {
  const { selection } = view.state
  const { $from, empty } = selection
  if (
    !empty ||
    !$from.parent.isTextblock ||
    $from.depth < 3 ||
    $from.node(-1).type.name !== 'list_item' ||
    $from.parent.type.name !== 'paragraph' ||
    $from.parentOffset !== $from.parent.content.size ||
    $from
      .marks()
      .some((mark) => mark.type.spec.code || mark.type.name === 'link') ||
    isInTable(view.state)
  )
    return
  const text = $from.parent.textBetween(0, $from.parentOffset, '', '\uFFFC')
  const match = /(?:^|\s)\/([\p{L}\p{M}\p{N}_-]{0,40})$/u.exec(text)
  if (!match) return
  const prefix = text.slice(0, text.length - match[1].length - 1)
  return {
    from: $from.start() + prefix.length,
    to: $from.pos,
    query: match[1].toLowerCase(),
    child: !!prefix.trim(),
    leading: prefix.length - prefix.trimEnd().length,
  }
}

function applyList(view, range, kind) {
  const { schema, tr } = view.state
  const { list_item, bullet_list, ordered_list, paragraph } = schema.nodes
  const ordered = kind === 'ordered'
  const type = ordered ? ordered_list : bullet_list
  const attrs = {
    checked: kind === 'task' ? false : null,
    listType: ordered ? 'ordered' : 'bullet',
    label: ordered ? '1.' : '•',
    spread: false,
  }
  const start = range.from - range.leading
  closeHistory(tr).delete(start, range.to)
  const at = tr.doc.resolve(start)
  let cursor
  if (range.child || at.index(-1) > 0) {
    // A command after text adds a child. Reuse an existing sublist so
    // appending several tasks does not split the list into separate runs.
    const item = list_item.create(attrs, paragraph.create())
    const after = at.after()
    const next = tr.doc.nodeAt(after)
    if (next?.type === type) {
      const end = after + next.nodeSize - 1
      tr.insert(end, item)
      cursor = end + 2
    } else {
      const pos = range.child ? after : at.before()
      tr.replaceWith(pos, after, type.create(null, item))
      cursor = pos + 3
    }
  } else {
    // The marker belongs to the list, the checkbox belongs to the item.
    // Split only around this item when switching ordered/bulleted markers.
    const list = at.node(-2),
      item = at.node(-1)
    if (list.type === type) {
      tr.setNodeMarkup(at.before(-1), null, {
        ...item.attrs,
        checked: attrs.checked,
      })
      cursor = start
    } else {
      const begin = at.before(-2),
        index = at.index(-2)
      const before = at.before(-1) - at.start(-2)
      const parts = []
      if (before) parts.push(list.copy(list.content.cut(0, before)))
      cursor = begin + (parts[0]?.nodeSize || 0) + 3
      parts.push(type.create(null, list_item.create(attrs, item.content)))
      if (index + 1 < list.childCount)
        parts.push(
          list.type.create(
            {
              ...list.attrs,
              ...(list.type === ordered_list
                ? { order: list.attrs.order + index + 1 }
                : {}),
            },
            list.content.cut(before + item.nodeSize),
          ),
        )
      tr.replaceWith(begin, at.after(-2), parts)
    }
  }
  view.dispatch(
    tr.setSelection(TextSelection.create(tr.doc, cursor)).scrollIntoView(),
  )
  view.focus()
}

export function listCommands(view, actions) {
  const menu = el('div', null, 'milkdown-slash-menu list-commands')
  const groups = el('div', null, 'menu-groups')
  const group = el('div', null, 'menu-group')
  const heading = el('h6'),
    list = el('ul')
  group.append(heading, list)
  groups.append(group)
  menu.append(groups)
  menu.dataset.show = 'false'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', t('삽입'))
  let matches = [],
    active = 0,
    current
  const provider = new SlashProvider({
    content: menu,
    offset: 8,
    middleware: [shift({ padding: 8 })],
    debounce: 0,
    shouldShow: () => !!current,
  })
  const itemType = view.state.schema.nodes.list_item
  const commands = [
    [t('체크리스트'), 'list-checks', null, 'task checklist todo'],
    [t('글머리 목록'), 'list', null, 'bullet list unordered'],
    [t('번호 목록'), 'list-ordered', null, 'ordered number numbered'],
    [t('들여쓰기'), 'arrow-right', sinkListItem(itemType), 'indent'],
    [t('내어쓰기'), 'arrow-left', liftListItem(itemType), 'outdent'],
    ...actions,
  ].map(([label, icon, action, alias]) => [
    commandLabel(label, alias),
    icon,
    action,
    alias,
  ])
  function hide() {
    if (!current) return
    current = null
    matches = []
    provider.hide()
    list.replaceChildren()
  }
  function select(i) {
    list.children[active]?.classList.remove('hover')
    list.children[active]?.setAttribute('aria-selected', 'false')
    active = i
    const row = list.children[i]
    row.classList.add('hover')
    row.setAttribute('aria-selected', 'true')
    if (row.offsetTop < groups.scrollTop) groups.scrollTop = row.offsetTop
    else if (
      row.offsetTop + row.offsetHeight >
      groups.scrollTop + groups.clientHeight
    )
      groups.scrollTop = row.offsetTop + row.offsetHeight - groups.clientHeight
  }
  function run(i) {
    const range = trigger(view)
    if (
      !range ||
      !current ||
      range.from !== current.from ||
      range.query !== current.query
    )
      return hide()
    const [, , action, alias] = matches[i]
    hide()
    if (!action) return applyList(view, range, alias.split(' ')[0])
    if (alias === 'indent' || alias === 'outdent') {
      view.dispatch(
        closeHistory(view.state.tr).delete(
          range.from - range.leading,
          range.to,
        ),
      )
      action(view.state, view.dispatch)
      view.focus()
      return
    }
    view.dispatch(closeHistory(view.state.tr).delete(range.from, range.to))
    view.focus()
    action()
  }
  function update() {
    if (view.composing) return
    const range = view.hasFocus() && trigger(view)
    if (!range) return hide()
    if (current?.from === range.from && current.query === range.query) return
    const { query } = range
    const score = ([label, , action, alias]) => {
      if (alias === 'indent' && !action(view.state)) return 3
      if (
        alias === 'outdent' &&
        view.state.selection.$from.node(-3).type !== itemType
      )
        return 3
      const words = [...label.toLowerCase().split(' · '), ...alias.split(' ')]
      if (words.includes(query)) return 0
      if (words.some((word) => word.startsWith(query))) return 1
      return words.some((word) => word.includes(query)) ? 2 : 3
    }
    matches = commands
      .map((item) => ({ item, rank: score(item) }))
      .filter(({ rank }) => rank < 3)
      .sort((a, b) => a.rank - b.rank)
      .map(({ item }) => item)
    if (!matches.length) return hide()
    current = range
    heading.textContent = range.child
      ? slashLabel('Add a subitem', t('하위 항목 추가'))
      : slashLabel('Insert in list', t('목록에서 삽입'))
    list.replaceChildren()
    for (const [i, [label, icon, , alias]] of matches.entries()) {
      const row = el('li')
      row.dataset.index = i
      row.dataset.command = alias.split(' ')[0]
      row.setAttribute('role', 'option')
      row.innerHTML = menuIcon(icon || 'pencil')
      row.append(el('span', label), el('small', '/' + row.dataset.command))
      row.onpointermove = (e) => {
        if (e.pointerType === 'mouse' && active !== i) select(i)
      }
      row.onclick = () => run(i)
      list.append(row)
    }
    groups.scrollTop = 0
    provider.update(view)
    provider.show()
    select(0)
  }
  menu.onmousedown = (e) => e.preventDefault()
  const events = new AbortController()
  const signal = events.signal
  view.dom.addEventListener('blur', hide, { signal })
  view.dom.addEventListener(
    'compositionend',
    () =>
      queueMicrotask(() => {
        if (!signal.aborted) update()
      }),
    { signal },
  )
  return {
    update,
    key(e) {
      if (!current || e.isComposing || view.composing || e.keyCode === 229)
        return false
      if (e.key === 'Escape') hide()
      else if (e.key === 'Enter') run(active)
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown')
        select(
          (active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) %
            matches.length,
        )
      else return false
      return true
    },
    destroy() {
      events.abort()
      provider.destroy()
      menu.remove()
    },
  }
}
