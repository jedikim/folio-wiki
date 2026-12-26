import { $, btn, el, refresh, modal, toast, close } from './ui'
import { t } from './i18n'
import { person } from './identity'
const states = {
  connecting: '연결 중',
  offline: '재연결 중',
  saved: '저장됨',
  saving: '저장 중',
  readonly: '읽기 전용',
  missing: '삭제된 보드',
  login: '로그인 필요',
  invalid: '저장 실패',
  limit: '저장 한도 초과',
}
function frameFor(id, preview) {
  const frame = el('iframe', null, 'board-frame')
  frame.title = t('화이트보드')
  frame.src =
    '/board/index.html?id=' +
    encodeURIComponent(id) +
    (preview ? '&preview=1' : '')
  if (preview) {
    frame.tabIndex = -1
    frame.loading = 'lazy'
  }
  return frame
}
function listen(frame, id, handle) {
  const receive = (e) => {
    if (
      e.source === frame.contentWindow &&
      e.origin === location.origin &&
      e.data?.wikigentBoard === id
    )
      handle(e.data)
  }
  window.addEventListener('message', receive)
  return () => window.removeEventListener('message', receive)
}
export function boardPage(doc, me, api, manage, onDirty) {
  const actions = $('#actions')
  const root = el('section', null, 'board-page')
  const head = el('div', null, 'board-head')
  const name = el('h1', doc.title)
  const people = el('div', null, 'board-people')
  const status = btn(
    t('연결 중'),
    null,
    () => frame.contentWindow.postMessage('retry', location.origin),
    'plain board-state',
  )
  status.setAttribute('aria-live', 'polite')
  const frame = frameFor(doc.id, false)
  const update = (info) => {
    Object.assign(doc, info)
    name.textContent = doc.title
    document.title = doc.title + ' · Wikigent'
  }
  const stop = listen(frame, doc.id, (m) => {
    if (m.type === 'presence') {
      people.replaceChildren(
        ...m.users.map((n) => {
          const chip = el('span', n)
          chip.title = n
          return chip
        }),
      )
    }
    if (m.type === 'state') {
      if (m.board) update(m.board)
      onDirty(m.dirty)
      status.textContent = t(states[m.status])
      status.dataset.state = m.status
      status.disabled = m.status !== 'offline'
      status.title =
        person(doc.owner, doc.ownerDisplayName) + ' · v' + doc.revision
      if (['offline', 'missing', 'login'].includes(m.status))
        people.replaceChildren()
    }
  })
  const settings = async () => {
    const path = 'boards/' + doc.id + '/settings'
    const data = await api(path)
    const b = modal(t('보드 설정'))
    const title = el('input')
    title.value = data.title
    title.maxLength = 200
    title.setAttribute('aria-label', t('제목'))
    const access = el('select')
    access.setAttribute('aria-label', t('편집 권한'))
    access.add(new Option(t('모든 팀원 편집 가능'), 'all'))
    access.add(new Option(t('선택한 아이디만 편집 가능'), 'selected'))
    const list = el('div', null, 'filelist board-members')
    for (const user of data.users) {
      const label = el('label', person(user, data.displayNames?.[user])),
        box = el('input')
      box.type = 'checkbox'
      box.value = user
      box.checked = data.editors?.includes(user) ?? false
      label.prepend(box)
      list.append(label)
    }
    access.onchange = () => {
      list.hidden = access.value === 'all'
    }
    access.value = data.editors ? 'selected' : 'all'
    access.onchange()
    b.append(
      el('b', t('제목')),
      title,
      el('b', t('편집 권한')),
      access,
      list,
      el(
        'p',
        doc.visibility === 'private'
          ? t('팀 공개로 바꾸면 아래 편집 권한이 적용됩니다.')
          : t('작성자는 항상 편집할 수 있고, 나머지 팀원은 볼 수 있습니다.'),
      ),
      btn(
        t('저장'),
        'save',
        async () => {
          update(
            await api(path, 'POST', {
              title: title.value,
              editors:
                access.value === 'all'
                  ? null
                  : [...list.querySelectorAll(':checked')].map(
                      (box) => box.value,
                    ),
            }),
          )
          close()
        },
        'primary',
      ),
    )
    refresh()
  }
  const copy = btn(
    t('링크 복사'),
    'link',
    async () => {
      await navigator.clipboard.writeText(location.origin + '/d/' + doc.id)
      toast(t('팀원용 링크를 복사했습니다.'))
    },
    'board-copy',
    true,
  )
  copy.hidden = doc.visibility === 'private'
  actions.append(copy)
  if (doc.owner === me.name)
    actions.append(btn(t('보드 설정'), 'settings-2', settings, '', true))
  actions.append(btn(t('파일 및 내보내기'), 'ellipsis', manage, '', true))
  head.append(
    name,
    people,
    status,
    btn(
      t('화면에 맞춤'),
      'maximize-2',
      () => frame.contentWindow.postMessage('fit', location.origin),
      'plain',
      true,
    ),
  )
  root.append(head, frame)
  $('#surface').append(root)
  refresh()
  return {
    destroy() {
      stop()
      root.remove()
    },
  }
}

export function boardEmbed(node, remove) {
  const id = node.textContent.trim()
  const dom = el('div', null, 'board-embed')
  dom.contentEditable = 'false'
  if (location.pathname.startsWith('/s/') || !/^[a-f0-9-]{36}$/.test(id)) {
    dom.append(el('span', t('팀 전용 화이트보드')))
    if (remove) {
      const row = el('div', null, 'object-tools')
      row.hidden = true
      row.append(remove)
      dom.tabIndex = 0
      dom.append(row)
    }
    return { dom, ignoreMutation: () => true }
  }
  const frame = frameFor(id, true)
  const row = el('div', null, 'board-head')
  const name = el('b', t('화이트보드'))
  const open = btn(
    t('보드 열기'),
    'external-link',
    () => window.open('/d/' + id, '_blank', 'noopener'),
    'plain',
  )
  row.append(name, open)
  if (remove) {
    row.classList.add('object-tools')
    row.hidden = true
    dom.tabIndex = 0
    row.append(remove)
  }
  const stop = listen(frame, id, (m) => {
    if (m.board) name.textContent = m.board.title
    if (m.status === 'missing') {
      name.textContent = t('삭제된 보드')
      open.disabled = true
    }
  })
  dom.append(row, frame)
  queueMicrotask(refresh)
  return {
    dom,
    stopEvent: () => true,
    ignoreMutation: () => true,
    destroy: stop,
  }
}

export async function pickBoard(api, insert, visibility) {
  const b = modal(t('화이트보드 삽입'))
  const search = el('input')
  search.placeholder = t('보드 이름')
  search.maxLength = 200
  const list = el('div', null, 'filelist choices')
  const choose = (item) => {
    close()
    insert(item.id)
  }
  const create = btn(
    t('새 화이트보드'),
    'plus',
    async () => {
      create.disabled = true
      try {
        choose(
          await api('docs', 'POST', {
            kind: 'board',
            visibility,
            title: search.value.trim() || t('제목 없음'),
          }),
        )
      } finally {
        create.disabled = false
      }
    },
    'primary',
  )
  b.append(search, create, el('small', t('기존 보드 선택')), list)
  search.focus()
  refresh()
  const items = (await api('docs')).filter(
    (d) =>
      d.kind === 'board' &&
      (visibility === 'private' || d.visibility === 'team'),
  )
  search.oninput = () => {
    list.replaceChildren(
      ...items
        .filter((d) =>
          d.title.toLowerCase().includes(search.value.toLowerCase()),
        )
        .map((d) => btn(d.title, 'presentation', () => choose(d), 'plain')),
    )
    refresh()
  }
  search.oninput()
}
