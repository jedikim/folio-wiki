import { btn, close, el, modal, refresh, toast } from './ui'
import { t } from './i18n'

function label(scope) {
  return scope === 'private' ? t('비공개') : t('팀 공개')
}
function icon(scope) {
  return scope === 'private' ? 'user-round' : 'library'
}
export function accessPicker(initial = 'team') {
  const host = el('div', null, 'access-picker')
  const choices = el('div', null, 'access-options')
  choices.setAttribute('role', 'group')
  choices.setAttribute('aria-label', t('공개 범위'))
  const hint = el('p')
  const state = { host, value: initial }
  function select(value) {
    state.value = value
    for (const b of choices.children)
      b.setAttribute('aria-pressed', String(b.dataset.visibility === value))
    hint.textContent =
      value === 'private'
        ? t('내 계정에서만 볼 수 있습니다. MCP와 외부 공유는 꺼집니다.')
        : t('모든 팀원이 볼 수 있습니다. 인터넷 공개 링크는 별도입니다.')
    state.onchange?.()
  }
  for (const key of ['team', 'private']) {
    const b = btn(label(key), icon(key), () => select(key), 'plain')
    b.dataset.visibility = key
    choices.append(b)
  }
  host.append(el('strong', t('공개 범위')), choices, hint)
  select(initial)
  return state
}
export function accessButton(doc, apply) {
  const current = doc.visibility
  return btn(
    label(current),
    icon(current),
    () => {
      const box = modal(t('공개 범위 변경'))
      const picker = accessPicker(current)
      const notice = el('p', null, 'access-notice')
      const button = btn(
        t('저장'),
        'check',
        async () => {
          button.disabled = true
          try {
            await apply(picker.value)
          } finally {
            button.disabled = false
          }
        },
        'primary',
      )
      picker.onchange = () => {
        const own = picker.value === 'private'
        button.disabled = picker.value === current
        notice.textContent = own
          ? t(
              '기존 공개 링크를 해제합니다. 하위 문서와 이미 복사한 내용은 바뀌지 않습니다.',
            )
          : t('하위 문서의 공개 범위와 기존 링크의 해제 상태는 유지됩니다.')
        if (doc.vault)
          notice.textContent +=
            ' ' +
            (own
              ? t('문서 암호화는 유지됩니다.')
              : t(
                  '제목과 태그는 팀에 표시됩니다. 본문은 비밀번호가 필요합니다.',
                ))
        else if (!own)
          notice.textContent +=
            ' ' +
            (doc.kind === 'board'
              ? t('기존 보드 편집 권한이 다시 적용됩니다.')
              : t('본문과 첨부파일, 댓글을 팀원이 볼 수 있습니다.'))
        notice.hidden = button.disabled
      }
      picker.onchange()
      box.append(picker.host, notice, button)
      refresh()
    },
    'plain access-button',
  )
}

export function backupDialog(session, download) {
  const box = modal(t('전체 DB 복제'))
  const label = el('label', t('관리자 비밀번호'))
  const password = el('input')
  password.type = 'password'
  password.autocomplete = 'current-password'
  label.append(password)
  const status = el('p')
  status.setAttribute('role', 'status')
  const save = btn(
    t('복제본 다운로드'),
    'download',
    async () => {
      if (save.disabled) return
      save.disabled = true
      password.disabled = true
      status.textContent = t('복제 중…')
      try {
        const request = fetch('/api/admin/backup', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + session(),
          },
          body: JSON.stringify({ password: password.value }),
        })
        password.value = ''
        const response = await request
        if (!response.ok) throw Error(t((await response.json()).error))
        const snapshot = await response.blob()
        download(
          'wikigent-' +
            new Date().toISOString().replace(/[:.]/g, '-') +
            '.sqlite',
          snapshot,
        )
        if (box.contains(save)) close()
        toast(t('복제본을 내려받았습니다.'))
      } catch (e) {
        status.textContent = e.message
        password.disabled = false
        password.focus()
      }
    },
    'primary',
  )
  password.oninput = () => {
    save.disabled = !password.value
  }
  password.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) save.click()
  }
  save.disabled = true
  box.append(
    el(
      'p',
      t(
        '모든 계정과 비공개 문서, 첨부파일, 버전, 세션 정보 및 공유 링크를 포함합니다. 복제본은 안전한 곳에 보관하세요.',
      ),
    ),
    el(
      'p',
      t(
        '암호화한 내용은 암호문으로 유지됩니다. 일반 문서는 복제본에서 읽을 수 있습니다.',
      ),
    ),
    label,
    status,
    save,
  )
  refresh()
  password.focus()
}
