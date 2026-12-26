import { $, el, btn, modal, close, refresh, guard } from './ui'
import { lang, t } from './i18n'
import { person, mention } from './identity'

const since = (ms) =>
  new Date(ms).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' })
const labels = {
  mention: '회원님을 멘션했습니다',
  reply: '내 댓글에 답글을 달았습니다',
  comment: '내 문서에 댓글을 달았습니다',
}
export function inbox(api, visit, syncAccess) {
  const bell = btn(t('알림'), 'bell', open, 'plain inbox-toggle', true)
  const count = el('b', null, 'inbox-count')
  count.setAttribute('aria-live', 'polite')
  bell.append(count)
  $('#actions').before(bell)
  let list,
    header,
    data,
    sequence = 0
  function render() {
    count.textContent = data.unread > 99 ? '99+' : data.unread || ''
    bell.setAttribute('aria-label', t('알림') + ' ' + data.unread)
    if (!list?.isConnected || !$('#modal').open) return
    header.replaceChildren(el('strong', t('읽지 않음') + ' · ' + data.unread))
    if (data.unread) {
      const through = data.rows[0].id
      header.append(
        btn(t('모두 읽음'), 'check', () => sync({ through }), 'plain'),
      )
    }
    const scroll = list.scrollTop
    list.replaceChildren()
    for (const item of data.rows) {
      const b = btn(
        item.title,
        null,
        async () => {
          close()
          if (await visit(item.doc, item.comment)) await sync({ id: item.id })
        },
        'inbox-item',
        true,
      )
      b.classList.toggle('unread', !item.seen)
      b.append(
        el(
          'small',
          person(item.author, item.authorDisplayName) +
            ' · ' +
            t(labels[item.reason]),
        ),
        el('strong', item.title),
        el('span', item.message),
        el('time', since(item.created)),
      )
      list.append(b)
    }
    if (!data.rows.length)
      list.append(el('p', t('새 알림이 없습니다.'), 'review-empty'))
    list.scrollTop = scroll
    refresh()
  }
  async function sync(body) {
    const id = ++sequence
    const next = await api('notifications', body ? 'POST' : 'GET', body)
    if (sequence !== id) return
    await syncAccess(next.accessEpoch)
    if (
      sequence !== id ||
      (!body && JSON.stringify(data) === JSON.stringify(next))
    )
      return
    data = next
    render()
  }
  async function open() {
    const box = modal(t('알림'))
    list = el('div', null, 'inbox-list')
    header = el('div', null, 'review-row inbox-head')
    box.append(header, list)
    if (data) render()
    await sync()
  }
  const poll = () => {
    if (!document.hidden) sync().catch(() => {})
  }
  window.addEventListener('focus', poll)
  document.addEventListener('visibilitychange', poll)
  setInterval(poll, 5000)
  poll()
  refresh()
}

export function mentionMenu(input, api, signal) {
  const menu = el('div', null, 'mention-menu')
  menu.hidden = true
  menu.setAttribute('role', 'listbox')
  input.before(menu)
  let people,
    selected = 0,
    matches = [],
    target
  function hide() {
    menu.hidden = true
    input.setAttribute('aria-expanded', 'false')
    matches = []
  }
  function choose(name) {
    input.focus()
    input.setRangeText('@' + name + ' ', target.start, target.end, 'end')
    hide()
  }
  function show() {
    const pos = input.selectionStart
    const match = input.value
      .slice(0, pos)
      .match(/(?:^|[^a-zA-Z0-9_@.+-])@([^@\s]{0,50})$/u)
    if (!match || document.activeElement !== input || !people) return hide()
    const part = match[1]
    target = { start: pos - part.length - 1, end: pos }
    matches = people
      .filter(
        (u) =>
          u.name.toLowerCase().startsWith(part.toLowerCase()) ||
          u.displayName.toLowerCase().includes(part.toLowerCase()),
      )
      .slice(0, 8)
    if (!matches.length) return hide()
    menu.replaceChildren()
    menu.hidden = false
    input.setAttribute('aria-expanded', 'true')
    selected = 0
    for (const [index, u] of matches.entries()) {
      const b = btn(
        mention(u.name, u.displayName),
        null,
        () => choose(u.name),
        'plain',
      )
      b.setAttribute('role', 'option')
      b.setAttribute('aria-selected', String(!index))
      b.onmousedown = (e) => e.preventDefault()
      menu.append(b)
    }
  }
  input.addEventListener(
    'focus',
    guard(async () => {
      people = await api('profiles')
      if (!signal.aborted) show()
    }),
    { signal },
  )
  input.addEventListener(
    'input',
    (e) => {
      if (!e.isComposing) show()
    },
    { signal },
  )
  input.addEventListener('compositionend', show, { signal })
  input.addEventListener('click', show, { signal })
  input.addEventListener('blur', hide, { signal })
  input.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || !matches.length || e.ctrlKey || e.metaKey) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        hide()
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        choose(matches[selected].name)
        return
      }
      if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault()
        selected =
          (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) %
          matches.length
        for (const [i, b] of [...menu.children].entries())
          b.setAttribute('aria-selected', String(i === selected))
        menu.children[selected].scrollIntoView({ block: 'nearest' })
      } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key))
        hide()
    },
    { signal },
  )
}
