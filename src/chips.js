import { compatible } from '../compat.mjs'
import { btn, el, modal, close, refresh } from './ui'
import { lang, t } from './i18n'
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
const clock = (d) => pad(d.getHours()) + ':' + pad(d.getMinutes())
const stages = {
  todo: '대기',
  doing: '진행 중',
  review: '검토 중',
  done: '완료',
  hold: '보류',
}
function label(value) {
  const [ymd, time] = value.split('T')
  const d = new Date(ymd + 'T12:00')
  return (
    d.toLocaleDateString(lang, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    }) + (time ? ' · ' + time : '')
  )
}
export function pickDate(put, old = '') {
  const host = modal(t('날짜 및 시간'))
  const date = el('input'),
    time = el('input')
  date.type = 'date'
  time.type = 'time'
  date.setAttribute('aria-label', t('날짜'))
  time.setAttribute('aria-label', t('시간'))
  const [ymd, hhmm] = old.split('T')
  date.value = ymd || iso(new Date())
  time.value = hhmm || clock(new Date())
  time.disabled = !!old && !hhmm
  const check = el('input')
  check.type = 'checkbox'
  check.checked = !time.disabled
  const toggle = el('label', t('시간 포함'), 'time-option')
  toggle.prepend(check)
  const fields = el('div', null, 'date-fields')
  fields.append(date, time)
  const grid = el('div', null, 'date-grid')
  const month = el('b')
  const caption = el('div', null, 'row month-row')
  const sample = el('output', null, 'date-sample')
  const value = () =>
    date.value + (!time.disabled && time.value ? 'T' + time.value : '')
  const update = () => {
    sample.textContent = date.value ? label(value()) : ''
  }
  let cursor
  function paint() {
    const y = cursor.getFullYear(),
      m = cursor.getMonth()
    month.textContent = cursor.toLocaleDateString(lang, {
      year: 'numeric',
      month: 'long',
    })
    grid.replaceChildren()
    for (let i = 0; i < 7; i++)
      grid.append(
        el(
          'small',
          new Date(2025, 5, i + 1).toLocaleDateString(lang, {
            weekday: 'short',
          }),
        ),
      )
    for (let i = 0; i < cursor.getDay(); i++) grid.append(el('span'))
    for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
      const day = iso(new Date(y, m, i))
      const item = btn(
        day,
        null,
        () => {
          date.value = day
          paint()
          update()
        },
        'plain',
      )
      item.textContent = i
      item.setAttribute('aria-pressed', String(day === date.value))
      if (day === iso(new Date())) item.classList.add('today')
      grid.append(item)
    }
  }
  function sync() {
    cursor = new Date((date.value || iso(new Date())).slice(0, 7) + '-01T12:00')
    paint()
    update()
  }
  const move = (by) => {
    cursor.setMonth(cursor.getMonth() + by)
    paint()
  }
  caption.append(
    btn(t('이전 달'), 'arrow-left', () => move(-1), 'plain', true),
    month,
    btn(t('다음 달'), 'arrow-right', () => move(1), 'plain', true),
  )
  date.oninput = sync
  time.oninput = update
  check.onchange = () => {
    time.disabled = !check.checked
    update()
  }
  const quick = el('div', null, 'row')
  quick.append(
    btn(t('오늘'), null, () => {
      date.value = iso(new Date())
      sync()
    }),
    btn(t('지금'), 'clock', () => {
      const d = new Date()
      date.value = iso(d)
      time.value = clock(d)
      check.checked = true
      time.disabled = false
      sync()
    }),
    toggle,
  )
  host.append(
    quick,
    caption,
    grid,
    fields,
    sample,
    btn(
      t(old ? '적용' : '삽입'),
      'check',
      () => {
        if (!date.value || (!time.disabled && !time.value)) return
        const v = value()
        close()
        put({ src: '#wikigent-date-' + v, alt: v.replace('T', ' ') })
      },
      'primary',
    ),
  )
  sync()
  refresh()
}
export function pickStatus(put) {
  const b = modal(t('상태'))
  for (const [key, name] of Object.entries(stages)) {
    const alt = t(name)
    b.append(
      btn(
        alt,
        'circle-dot',
        () => {
          close()
          put({ src: '#wikigent-status-' + key, alt })
        },
        'stage ' + key,
      ),
    )
  }
  refresh()
}
export function inlineChip(node, view, getPos) {
  const src = node.attrs.src || ''
  const date = compatible(
    /^#wikigent-date-(\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?)$/,
  ).exec(src)?.[1]
  const status = compatible(
    /^#wikigent-status-(todo|doing|review|done|hold)$/,
  ).exec(src)?.[1]
  if (!date && !status) return
  function edit(attrs) {
    const pos = getPos()
    if (pos == null || view.isDestroyed) return
    view.dispatch(view.state.tr.setNodeMarkup(pos, null, attrs))
    view.focus()
  }
  const dom = el(
    date ? 'time' : 'span',
    date ? label(date) : t(stages[status]),
    'inline-chip stage ' + (status || 'date'),
  )
  if (date) dom.dateTime = date
  dom.contentEditable = 'false'
  if (view.editable) {
    dom.setAttribute('role', 'button')
    dom.tabIndex = 0
    dom.title = t(date ? '날짜 및 시간' : '상태')
    dom.onmousedown = (e) => e.preventDefault()
    dom.onclick = () => (date ? pickDate(edit, date) : pickStatus(edit))
    dom.onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        dom.click()
      }
    }
  }
  return { dom, stopEvent: () => true, ignoreMutation: () => true }
}
