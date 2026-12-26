import { t } from './i18n'
import { person } from './identity'
import { $, btn, el, icon, modal, close, guard, refresh } from './ui'

const collapsed = new Set()
export function matchesFilter(d, filter, account) {
  if (filter === 'all') return true
  if (filter === 'mine') return d.owner === account
  if (filter === 'private') return d.visibility === 'private'
  if (filter === 'stars') return !!d.starred
  return d.kind === filter
}
// Order a filtered subset without hiding children whose parent is filtered out.
function hierarchy(items, fold = false) {
  const ids = new Set(items.map((d) => d.id))
  const groups = new Map()
  for (const d of items) {
    const parent = ids.has(d.parent) ? d.parent : null
    if (!groups.has(parent)) groups.set(parent, [])
    groups.get(parent).push(d)
  }
  const result = []
  const stack = (groups.get(null) || []).map((doc) => ({ doc, depth: 0 }))
  while (stack.length) {
    const next = stack.pop()
    result.push(next)
    if (fold && fold.has(next.doc.id)) continue
    for (const doc of groups.get(next.doc.id) || [])
      stack.push({ doc, depth: next.depth + 1 })
  }
  return result
}
export function outline({ docs, me, open, api, reload, create }) {
  const sorted = [...docs].sort(
    (a, b) => a.position - b.position || a.id.localeCompare(b.id),
  )
  const byId = new Map(docs.map((d) => [d.id, d]))
  const order = hierarchy(sorted)
  const star = (d) =>
    btn(
      d.starred ? t('즐겨찾기 해제') : t('즐겨찾기에 추가'),
      'star',
      async () => {
        await api('star', 'POST', { id: d.id, enabled: !d.starred })
        await reload()
      },
      d.starred ? 'plain starred' : 'plain',
      true,
    )
  async function move(d, parent, before = null) {
    await api('move', 'POST', {
      id: d.id,
      revision: d.revision,
      parent,
      before,
    })
    collapsed.delete(parent)
    close()
    await reload()
  }
  function picker(label, select, includeRoot = false, external, scope) {
    const b = modal(label)
    const input = el('input')
    input.placeholder = external
      ? t('문서 제목이나 작성자 검색')
      : t('문서 검색')
    input.setAttribute('aria-label', input.placeholder)
    const choices = el('div', null, 'filelist choices')
    function render() {
      choices.replaceChildren()
      for (const { doc, depth } of order) {
        if (external && scope !== 'private' && doc.visibility === 'private')
          continue
        const author = person(doc.owner, doc.ownerDisplayName)
        const search = external ? doc.title + ' ' + author : doc.title
        if (!search.toLowerCase().includes(input.value.trim().toLowerCase()))
          continue
        const item = btn(
          doc.title,
          depth ? 'corner-down-right' : 'file-text',
          () => select(doc),
        )
        item.style.paddingLeft = 10 + Math.min(depth, 5) * 14 + 'px'
        if (external) item.append(el('small', author))
        choices.append(item)
      }
      if (!choices.childElementCount)
        choices.append(el('p', t('검색 결과가 없습니다')))
      refresh()
    }
    b.append(input)
    if (includeRoot)
      b.append(btn(t('최상위로 이동'), 'library', () => select(null)))
    b.append(choices)
    if (external)
      b.append(btn(t('외부 링크'), 'external-link', external, 'plain'))
    input.onkeydown = choices.onkeydown = (e) => {
      if (e.isComposing) return
      if (e.key === 'Enter' && e.target === input) {
        e.preventDefault()
        choices.querySelector('button')?.click()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const next =
          e.key === 'ArrowDown'
            ? e.target === input
              ? choices.firstElementChild
              : e.target.nextElementSibling
            : e.target === input
              ? choices.lastElementChild
              : e.target.previousElementSibling
        if (next) next.focus()
        else input.focus()
      }
    }
    input.oninput = render
    render()
    input.focus()
  }
  function mover(d) {
    return btn(
      t('문서 이동'),
      'folder-tree',
      () =>
        picker(
          t('상위 문서 선택'),
          (parent) => move(d, parent?.id ?? null),
          true,
        ),
      'plain',
      true,
    )
  }
  function child(d) {
    return btn(
      t('하위 문서 추가'),
      'file-plus',
      () => create(d.id),
      'plain',
      true,
    )
  }
  function rows(list, subset, tree) {
    let dragged
    const parents = new Set(subset.map((d) => d.parent).filter(Boolean))
    const reset = () =>
      list
        .querySelectorAll('[data-place]')
        .forEach((e) => delete e.dataset.place)
    for (const { doc: d, depth } of tree
      ? hierarchy(
          subset.sort(
            (a, b) => a.position - b.position || a.id.localeCompare(b.id),
          ),
          collapsed,
        )
      : subset.map((doc) => ({ doc, depth: 0 }))) {
      const line = el('div', null, 'page-row')
      const row = btn(d.title, null, () => open(d.id), 'columns plain')
      if (tree && parents.has(d.id)) {
        const folded = collapsed.has(d.id)
        const toggle = btn(
          folded ? t('하위 문서 펼치기') : t('하위 문서 접기'),
          'chevron-right',
          () => {
            if (folded) collapsed.delete(d.id)
            else collapsed.add(d.id)
            for (const item of list.querySelectorAll('.page-row')) item.remove()
            rows(list, subset, tree)
            refresh()
            list.querySelector('[data-fold="' + d.id + '"]')?.focus()
          },
          'plain fold',
          true,
        )
        toggle.dataset.fold = d.id
        toggle.setAttribute('aria-expanded', String(!folded))
        line.append(toggle)
      }
      const badge = el('span', null, 'badge ' + d.kind)
      badge.append(
        icon(
          d.kind === 'sealed'
            ? 'lock-keyhole'
            : d.kind === 'board'
              ? 'presentation'
              : d.kind === 'md'
                ? 'file-text'
                : 'panels-top-left',
        ),
      )
      row.firstChild.prepend(badge)
      if (d.visibility === 'private')
        row.firstChild.append(el('span', t('비공개'), 'private-flag'))
      if (d.tags?.length) {
        const labels = el(
          'span',
          d.tags.map((tag) => '#' + tag).join(' '),
          'row-tags',
        )
        row.firstChild.append(labels)
      }
      row.firstChild.style.paddingInlineStart =
        'min(' + Math.min(depth, 7) * 18 + 'px,20vw)'
      if (depth) row.firstChild.prepend(icon('corner-down-right'))
      const owner = el('small', d.ownerDisplayName || d.owner)
      owner.title = person(d.owner, d.ownerDisplayName)
      row.append(
        owner,
        el(
          'small',
          new Date(d.modified).toLocaleString(document.documentElement.lang, {
            dateStyle: 'medium',
            timeStyle: 'short',
          }),
        ),
      )
      line.append(row, star(d))
      if (tree) {
        if (d.owner === me.name) {
          row.title = t(
            '가운데에 놓으면 하위 문서로, 위아래에 놓으면 같은 단계로 이동합니다.',
          )
          row.draggable = true
          row.ondragstart = (e) => {
            dragged = d
            e.dataTransfer.setData('application/x-wikigent-page', d.id)
            e.dataTransfer.effectAllowed = 'move'
          }
          row.ondragend = () => {
            dragged = null
            reset()
          }
        }
        line.ondragover = (e) => {
          if (!dragged || dragged === d) return
          e.preventDefault()
          reset()
          const box = line.getBoundingClientRect(),
            ratio = (e.clientY - box.top) / box.height
          line.dataset.place =
            ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside'
        }
        line.ondrop = guard(async (e) => {
          const pos = line.dataset.place
          if (
            !pos ||
            !dragged ||
            !e.dataTransfer.types.includes('application/x-wikigent-page')
          )
            return
          e.preventDefault()
          reset()
          const source = dragged
          const peers = sorted.filter(
            (item) => item.parent === d.parent && item !== source,
          )
          const before =
            pos === 'before' ? d.id : (peers[peers.indexOf(d) + 1]?.id ?? null)
          await move(
            source,
            pos === 'inside' ? d.id : d.parent,
            pos === 'inside' ? null : before,
          )
        })
      }
      list.append(line)
    }
  }
  function relations(current) {
    const b = $('#relations')
    b.replaceChildren()
    if (!current) return
    const d = byId.get(current.id)
    const parent = byId.get(current.parent)
    if (!d) return
    const children = sorted.filter((item) => item.parent === d.id)
    const related = parent ? [parent, ...children] : children
    const pageLink = (page) =>
      btn(
        page.title,
        page === parent ? 'arrow-up' : 'corner-down-right',
        () => {
          close()
          return open(page.id)
        },
        'plain related-page',
      )
    if (related.length === 1) b.append(pageLink(related[0]))
    if (related.length > 1) {
      b.append(
        btn(
          t('관련 문서') + ' · ' + related.length,
          'files',
          () => {
            const body = modal(t('관련 문서'))
            if (parent)
              body.append(el('strong', t('상위 문서')), pageLink(parent))
            body.append(el('strong', t('하위 문서')))
            for (const page of children) body.append(pageLink(page))
            refresh()
          },
          'plain related-page',
        ),
      )
    }
    b.append(star(d), child(d))
    if (me.name === d.owner) b.append(mover(d))
  }
  function link(editor, scope) {
    picker(
      t('문서 연결'),
      (target) => {
        close()
        editor.insertLink(target.title, location.origin + '/d/' + target.id)
      },
      false,
      () => {
        const body = modal(t('외부 링크'))
        const input = el('input')
        input.type = 'url'
        input.placeholder = 'https://'
        input.setAttribute('aria-label', t('링크 주소'))
        const add = btn(
          t('삽입'),
          'link',
          () => {
            const href = input.value.trim()
            if (
              !/^(?:https?:\/\/|mailto:|tel:|\/|#)/i.test(href) ||
              !URL.canParse(href, location.href)
            )
              throw Error(t('올바른 링크를 입력하세요.'))
            close()
            editor.insertLink(null, href)
          },
          'primary',
        )
        input.onkeydown = (e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault()
            add.click()
          }
        }
        body.append(input, add)
        input.focus()
      },
      scope,
    )
  }
  function tree(active, kindIcon, reveal = false, expand) {
    const key = 'wikigent-section:' + me.name
    const sections = Array.from(
      document.querySelectorAll('#side [data-filter]'),
      (label) => {
        const type = label.dataset.filter
        const storage =
          'wikigent-tree:' + me.name + (type === 'all' ? '' : ':' + type)
        let state
        try {
          state = JSON.parse(localStorage.getItem(storage))
        } catch {}
        return { label, type, storage, state }
      },
    )
    // Older clients could remember several open sections. Keep the first
    // one on upgrade. An empty string means the user closed the last one.
    const selected =
      expand ??
      localStorage.getItem(key) ??
      sections.find(({ type, state }) => !(state?.hidden ?? type !== 'all'))
        ?.type ??
      ''
    localStorage.setItem(key, selected)
    for (const section of sections) {
      const { type } = section
      const items = sorted.filter((d) => matchesFilter(d, type, me.name))
      branch(section, items, active, kindIcon, reveal, selected !== type)
    }
    refresh()
  }
  function branch(
    { label, type, storage, state },
    items,
    active,
    kindIcon,
    reveal,
    hidden,
  ) {
    const prefix = type === 'all' ? 'tree' : type + '-tree'
    let section = label.closest('.nav-branch')
    if (!section) {
      section = el('div', null, 'nav-branch')
      section.dataset.branch = type
      const tools = el('div', null, 'branch-heading')
      tools.id = prefix + '-tools'
      const pages = el('div', null, 'tree-pages')
      pages.id = prefix + '-pages'
      pages.setAttribute('role', 'group')
      pages.setAttribute('aria-label', label.textContent)
      label.replaceWith(section)
      section.append(tools, pages)
      tools.append(label)
    }
    const tools = section.firstElementChild,
      pages = section.lastElementChild
    const ids = new Set(items.map((d) => d.id))
    const parents = new Set(
      items.map((d) => d.parent).filter((id) => ids.has(id)),
    )
    const folded = new Set(
      Array.isArray(state?.folded)
        ? state.folded.filter((id) => parents.has(id))
        : [],
    )
    if (reveal && !hidden && ids.has(active)) {
      let parent = byId.get(active)?.parent
      while (ids.has(parent)) {
        folded.delete(parent)
        parent = byId.get(parent)?.parent
      }
    }
    function draw(focus) {
      if (!hidden)
        localStorage.setItem(storage, JSON.stringify({ folded: [...folded] }))
      const toggle = btn(
        label.textContent + ' · ' + (hidden ? t('펼치기') : t('접기')),
        'chevron-right',
        () => {
          tree(active, kindIcon, false, hidden ? type : '')
          document.getElementById(toggle.id)?.focus({ preventScroll: true })
        },
        'plain branch-toggle',
        true,
      )
      toggle.id = prefix + '-toggle'
      toggle.setAttribute('aria-expanded', String(!hidden))
      toggle.setAttribute('aria-controls', pages.id)
      const all = (expand) => {
        folded.clear()
        if (!expand) for (const id of parents) folded.add(id)
        draw(expand ? 'expand' : 'collapse')
      }
      const expand = btn(
        t('모두 펼치기'),
        'chevrons-up-down',
        () => all(true),
        'plain',
        true,
      )
      const collapse = btn(
        t('모두 접기'),
        'chevrons-down-up',
        () => all(false),
        'plain',
        true,
      )
      tools.replaceChildren(toggle, label)
      if (!hidden && parents.size) tools.append(expand, collapse)
      section.classList.toggle('folded', hidden)
      pages.hidden = hidden
      const fragment = document.createDocumentFragment()
      let target = { expand, collapse }[focus]
      if (!hidden)
        for (const { doc: d, depth } of hierarchy(items, folded)) {
          const line = el('div', null, 'tree-row')
          line.style.setProperty('--depth', depth)
          line.dataset.depth = depth
          const label = btn(
            d.title,
            kindIcon(d),
            () => open(d.id),
            'plain tree-link',
          )
          if (d.visibility === 'private')
            label.append(el('small', t('비공개'), 'private-flag'))
          label.dataset.page = d.id
          if (active === d.id) label.setAttribute('aria-current', 'page')
          if (parents.has(d.id)) {
            const shut = folded.has(d.id)
            const arrow = btn(
              shut ? t('하위 문서 펼치기') : t('하위 문서 접기'),
              'chevron-right',
              () => {
                if (shut) folded.delete(d.id)
                else folded.add(d.id)
                draw(d.id)
              },
              'plain tree-arrow',
              true,
            )
            arrow.dataset.treeFold = d.id
            arrow.setAttribute('aria-label', arrow.title + ' · ' + d.title)
            arrow.setAttribute('aria-expanded', String(!shut))
            if (focus === d.id) target = arrow
            line.append(arrow)
          } else line.append(el('span'))
          line.append(label)
          fragment.append(line)
        }
      if (!items.length) fragment.append(el('small', t('아직 문서가 없습니다')))
      pages.replaceChildren(fragment)
      if (focus) refresh()
      target?.focus({ preventScroll: true })
      if (reveal && !focus && !hidden)
        pages
          .querySelector('[aria-current]')
          ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    draw()
  }
  return { rows, relations, link, tree }
}
