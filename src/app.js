import { htmlEditor, newHtml } from './html-editor'
import { isPDF, openPDF } from './pdf'
import './attachments.css'
import { accessButton, accessPicker, backupDialog } from './access'
import { aiSettings, backupPanel, sourcesPanel, askPanel } from './intelligence'
import './intelligence.css'
import {
  setupVault,
  readVault,
  convertVault,
  removeVault,
  snapshot,
  decrypted,
} from './vault'
import { searchPanel, tagBar } from './search'
import { byTag, fold, byTitle } from '../search.mjs'
import { protectedPreview, historyDialog } from './private-tools'
import { inbox } from './inbox'
import { person } from './identity'
import { reviewPage } from './review'
import { documentView } from './document-view'
import { boardPage } from './whiteboard'
import { t, lang } from './i18n'
import { outline, matchesFilter } from './outline'
import { enableDrop } from './drop'
import {
  $,
  el,
  btn,
  icon,
  refresh,
  toast,
  guard,
  modal,
  close,
  pick,
} from './ui'
import { markdown } from './editor'
import { zipSync, unzipSync } from 'fflate'

const publicView = location.pathname.startsWith('/s/')
let me,
  docs = [],
  filter = 'all',
  doc,
  editor,
  mode,
  selected,
  changed = false,
  busy = false,
  seq = 0
let pending = new Map(),
  removed = new Set(),
  urls = new Map()
const title = $('#title'),
  source = $('#source'),
  surface = $('#surface')
let preview = $('#preview'),
  visual = $('#visual'),
  rich
const session = () => localStorage.wikigent || ''
const fmt = (ms) =>
  new Date(ms).toLocaleString(lang, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const encode = (p) => p.split('/').map(encodeURIComponent).join('/')
const directory = (p) => p.slice(0, p.lastIndexOf('/') + 1)
const html = (p) => /\.html?$/i.test(p)
const kindIcon = (d) =>
  d.kind === 'sealed'
    ? 'lock-keyhole'
    : d.kind === 'board'
      ? 'presentation'
      : d.kind === 'md'
        ? 'file-text'
        : 'panels-top-left'
async function api(path, method = 'GET', data) {
  const res = await fetch('/api/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(!publicView && session()
        ? { Authorization: 'Bearer ' + session() }
        : {}),
    },
    body: JSON.stringify(data),
  })
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).error
    if (res.status === 401 && !publicView && path !== 'login') {
      delete localStorage.wikigent
      if (!changed) location.reload()
    }
    throw Object.assign(Error(t(msg) || t('서버 응답 오류 ') + res.status), {
      status: res.status,
    })
  }
  return res.json()
}
function field(label, value = '', type = 'text') {
  const line = el('label', label),
    input = el('input')
  input.type = type
  input.value = value
  line.append(input)
  $('#body').append(line)
  return input
}
function showAccount() {
  const label = me.displayName || me.name
  $('#who').textContent = label
  $('#avatar').textContent = [...label][0].toUpperCase()
  $('#settings').title = person(me.name, me.displayName)
}
function nameField(value) {
  const input = field(t('이름'), value)
  input.maxLength = 50
  input.autocomplete = 'off'
  return input
}
async function editName() {
  const team = me.admin ? await api('profiles') : [me]
  const box = modal(t('이름 변경'))
  const account = el('select')
  if (team.length > 1) {
    const line = el('label', t('아이디'))
    for (const u of team)
      account.add(
        new Option(
          person(u.name, u.displayName),
          u.name,
          false,
          u.name === me.name,
        ),
      )
    line.append(account)
    box.append(line)
  }
  const input = nameField(me.displayName)
  account.onchange = () => {
    input.value = team.find((u) => u.name === account.value).displayName
    input.focus()
  }
  const saveName = btn(
    t('저장'),
    'check',
    async () => {
      const updated = await api('profile', 'POST', {
        name: account.value || me.name,
        displayName: input.value,
      })
      if (updated.name === me.name) {
        me.displayName = updated.displayName
        showAccount()
      }
      for (const d of docs)
        if (d.owner === updated.name) d.ownerDisplayName = updated.displayName
      if (!doc) library()
      else if (doc.owner === updated.name) {
        doc.ownerDisplayName = updated.displayName
        if (doc.id && !changed) markClean()
      }
      close()
      toast(t('저장했습니다.'))
    },
    'primary',
  )
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      saveName.click()
    }
  }
  box.append(saveName)
  input.focus()
}
function settings() {
  const b = modal(t('계정 · ') + person(me.name, me.displayName))
  b.append(btn(t('이름 변경'), 'user-round', editName))
  b.append(
    btn(t('Gemini 설정'), 'workflow', () => aiSettings(api, me), 'ai-settings'),
  )
  function account(add) {
    const box = modal(add ? t('팀원 추가') : t('비밀번호 변경'))
    const name = add ? field(t('아이디 · 영문, 숫자, 하이픈, 밑줄')) : null
    const label = add ? nameField() : null
    const pass = field(t('새 비밀번호 · 10자 이상'), '', 'password')
    box.append(
      btn(
        t('저장'),
        'check',
        async () => {
          const r = await api(add ? 'users' : 'password', 'POST', {
            name: name?.value,
            displayName: label?.value,
            password: pass.value,
          })
          if (!add) localStorage.wikigent = r.token
          close()
          toast(
            add
              ? t('팀원을 추가했습니다.')
              : t('변경되었습니다. 기존 MCP 키도 해제했습니다.'),
          )
        },
        'primary',
      ),
    )
    refresh()
  }
  if (me.admin)
    b.append(
      btn(t('팀원 추가'), 'user-round', () => account(true)),
      btn(
        t('전체 DB 복제'),
        'download',
        () => backupDialog(session, download),
        'backup-db',
      ),
      btn(
        t('S3 자동 백업'),
        'clock',
        () => backupPanel(api, download),
        's3-settings',
      ),
    )
  b.append(
    btn(t('비밀번호 변경'), 'pencil', () => account(false)),
    btn(t('MCP 키 발급'), 'link', async () => {
      if (!confirm(t('기존 MCP 키가 있다면 폐기합니다. 새 키를 발급할까요?')))
        return
      const { token } = await api('token', 'POST')
      modal(t('MCP 연결')).append(
        el(
          'p',
          t(
            '이 창을 닫기 전에 키를 안전한 곳에 보관하세요. 유효 기간은 1년입니다.',
          ),
        ),
      )
      field('WIKIGENT_URL', location.origin).readOnly = true
      const t = field('WIKIGENT_TOKEN', token)
      t.readOnly = true
      t.select()
    }),
    btn(t('MCP 키 폐기'), 'trash-2', async () => {
      if (confirm(t('MCP 접근을 해제할까요?'))) {
        await api('revoke', 'POST')
        close()
        toast(t('폐기했습니다.'))
      }
    }),
    btn(t('로그아웃'), 'log-out', async () => {
      if (!(await leave())) return
      await api('logout', 'POST')
      delete localStorage.wikigent
      changed = false
      location.replace('/')
    }),
  )
  refresh()
}
$('#settings').onclick = settings
$('#close').onclick = close
$('#modal').addEventListener('close', () => {
  if ($('#modal').open) return
  $('#app').append($('#toast'))
  $('#body').replaceChildren()
})
document
  .querySelectorAll('[data-brand]')
  .forEach((e) => e.append($('#brand').content.cloneNode(true)))
$('#signin').onsubmit = guard(async (e) => {
  e.preventDefault()
  const { token } = await api(
    'login',
    'POST',
    Object.fromEntries(new FormData(e.target)),
  )
  localStorage.wikigent = token
  location.reload()
})
function sidebar(show = false) {
  $('#side').classList.toggle('open', show)
  $('#shade').hidden = !show
  menuState()
}
const mobile = matchMedia('(max-width:850px)')
function menuState() {
  $('#menu').setAttribute(
    'aria-expanded',
    String(
      mobile.matches
        ? $('#side').classList.contains('open')
        : !$('#workspace').classList.contains('compact'),
    ),
  )
}
$('#menu').onclick = () => {
  if (mobile.matches) sidebar(true)
  else {
    const compact = $('#workspace').classList.toggle('compact')
    localStorage.setItem(
      'wikigent-sidebar:' + me.name,
      compact ? 'hidden' : 'open',
    )
    menuState()
  }
}
mobile.onchange = () => sidebar()
$('#shade').onclick = () => sidebar()
const fullView = documentView()
async function leave() {
  if (busy) return false
  if (doc && doc.kind !== 'board' && (changed || saving)) {
    try {
      if (!(await flush())) return false
    } catch (e) {
      if (e.status === 409) saveError(e)
      else toast(e.message)
      return false
    }
  }
  return !changed || confirm(t('저장하지 않은 변경 사항을 버릴까요?'))
}
let saving,
  uncertain,
  autoTimer,
  editNumber = 0,
  conflict = false,
  composing = false
function cancelEdit() {
  if (saving || busy) return
  if (changed && !confirm(t('저장하지 않은 변경 사항을 버릴까요?'))) return
  clearTimeout(autoTimer)
  changed = false
  return doc.id ? open(doc.id, false) : home()
}
function schedule(delay = 1500) {
  clearTimeout(autoTimer)
  if (!conflict) autoTimer = setTimeout(autosave, delay)
}
async function autosave() {
  if (
    busy ||
    conflict ||
    !changed ||
    !doc ||
    doc.kind === 'board' ||
    mode === 'view'
  )
    return
  if (
    composing ||
    editor?.view?.composing ||
    $('.secret-dialog[data-selection][open]')
  )
    return schedule()
  try {
    await storeChanges()
  } catch (e) {
    if (!doc || !changed) return
    saveError(e)
    if (!e.status || e.status >= 500) schedule(6000)
  }
}
function saveError(e) {
  const meta = $('#meta')
  meta.textContent = t('저장 실패') + ' · ' + e.message
  if (e.status !== 409 || !changed || !doc?.id) return
  conflict = true
  const message = t(
    '최신 버전이 변경됐습니다. 원본을 유지하고 수정 내용을 비공개 사본에 저장할 수 있습니다.',
  )
  meta.textContent = message
  meta.append(btn(t('비공개 사본 저장'), 'copy', saveDraftCopy, 'draft-copy'))
  refresh()
  toast(message)
}
async function saveDraftCopy() {
  if (busy || saving || !conflict) return
  const current = doc
  let vault, files
  busy = true
  $('#desk').inert = true
  try {
    capture()
    const latest = await api('docs/' + current.id)
    if (current.vault || latest.kind === 'sealed') {
      vault = await setupVault('private')
      if (!vault) return
    }
    files = new Map()
    for (const path of paths()) files.set(path, await get(path, latest.base))
  } finally {
    busy = false
    $('#desk').inert = false
  }
  if (doc !== current) return
  await publish(
    (t('초안') + ' · ' + (title.value.trim() || current.title)).slice(0, 200),
    current.entry,
    files,
    'private',
    vault,
  )
}
function dirty() {
  if (!doc || mode === 'view' || publicView) return
  ++editNumber
  changed = true
  if (conflict) return
  $('#meta').textContent = t('저장되지 않음')
  schedule()
}
function markClean() {
  changed = false
  $('#meta').textContent =
    person(doc.owner, doc.ownerDisplayName) +
    '   ·   ' +
    fmt(doc.modified) +
    '   ·   v' +
    doc.revision +
    (doc.share ? t('   ·   링크 공개 중') : '')
}
let removeReview
function reset() {
  $('.pdf-viewer')?.close()
  $('.secret-dialog')?.close()
  removeReview?.()
  removeReview = null
  $('#document').classList.remove('whiteboard')
  editor?.destroy()
  editor = null
  surface.replaceChildren()
  $('#tools').replaceChildren()
  rich?.destroy()
  rich = null
  if (visual.hasAttribute('srcdoc')) {
    const next = visual.cloneNode(false)
    next.removeAttribute('srcdoc')
    next.hidden = true
    visual.replaceWith(next)
    visual = next
  }
  // Retire the previous browsing context atomically. Rapid permission
  // changes must not navigate a sandbox through about:blank and then
  // reuse it for a different ticket or decrypted srcdoc.
  if (preview.hasAttribute('src') || preview.hasAttribute('srcdoc')) {
    const next = preview.cloneNode(false)
    next.removeAttribute('src')
    next.removeAttribute('srcdoc')
    next.setAttribute('sandbox', 'allow-scripts allow-modals')
    next.hidden = true
    preview.replaceWith(next)
    preview = next
  }
  source.value = ''
  initial = null
  for (const u of urls.values()) URL.revokeObjectURL(u)
  urls.clear()
}
function clear() {
  if ($('#modal.search-box[open]')) close()
  CSS.highlights?.delete('wikigent-search')
  clearTimeout(autoTimer)
  uncertain = null
  conflict = composing = false
  reset()
  $('#tagBar').replaceChildren()
  $('#document').classList.remove('private-doc')
  $('#relations').replaceChildren()
  title.value = ''
  selected = null
  changed = false
  doc = null
  pending = new Map()
  removed = new Set()
  sidebar()
}
async function reloadList(expand) {
  docs = await api('docs')
  organizer().tree(doc?.id, kindIcon, false, expand)
  refresh()
}
async function syncAccess(epoch) {
  if (!epoch || me.accessEpoch === epoch || busy) return
  const before = docs
  const list = await api('docs')
  if (busy || before !== docs) return
  me.accessEpoch = epoch
  $('.pdf-viewer')?.close()
  if ($('#modal.ai-panel[open] .ai-results, #modal.ai-panel[open] .ai-list'))
    close()
  docs = list
  const current = doc?.id && list.find((d) => d.id === doc.id)
  const removed =
    doc?.id &&
    doc.owner !== me.name &&
    (!current || (current.kind === 'sealed') !== !!doc.vault)
  if (removed) {
    ++seq
    $('.vault-pad')?.close()
    close()
    clear()
    await home()
    toast(t('문서의 공개 범위나 암호화 설정이 변경됐습니다.'))
    return
  }
  const visible = new Set(list.map((d) => d.id))
  if (before.some((d) => !visible.has(d.id))) {
    if ($('#modal.search-box[open],#modal[open] .choices')) close()
    if (doc && !visible.has(doc.parent)) doc.parent = null
    if (doc && mode === 'view' && doc.kind !== 'board') {
      if (doc.owner !== me.name) organizer().relations(doc)
      else if (!changed) await open(doc.id, false, doc.vault)
    }
  }
  organizer().tree(doc?.id, kindIcon)
  if (!doc) library()
  else refresh()
}
function organizer() {
  return outline({
    docs,
    me,
    open,
    api,
    create: async (parent) => {
      if (await leave()) choose(parent)
    },
    reload: async () => {
      await reloadList()
      if (doc) await open(doc.id, false)
      else library()
    },
  })
}
let matches = new Set(),
  timer,
  queryId = 0
function searchBody() {
  const query = $('#finder input').value.trim(),
    key = ++queryId
  clearTimeout(timer)
  matches.clear()
  library()
  if (query)
    timer = setTimeout(
      guard(async () => {
        const ids = await api('find', 'POST', {
          query,
          tags: $('#finder select').value === 'tags',
        })
        if (key === queryId) {
          matches = new Set(ids)
          library()
        }
      }),
      160,
    )
}
function library() {
  const search = fold($('#finder input').value.trim())
  const tags = byTag(search, $('#finder select').value === 'tags')
  const list = $('#list')
  const subset = docs.filter(
    (d) =>
      matchesFilter(d, filter, me.name) &&
      (!search || (!tags && byTitle(d, search)) || matches.has(d.id)),
  )
  const head = el('div', null, 'columns')
  head.append(
    el('span', t('문서  ') + subset.length),
    el('span', t('작성자')),
    el('span', t('수정 일시')),
  )
  list.replaceChildren(head)
  organizer().rows(
    list,
    subset,
    ['all', 'mine', 'private'].includes(filter) && !search,
  )
  if (!subset.length) {
    const empty = el('div', null, 'empty')
    empty.append(
      icon('files'),
      el('h2', search ? t('검색 결과가 없습니다') : t('아직 문서가 없습니다')),
    )
    if (!search)
      empty.append(el('p', t('새 문서를 작성하거나 기존 파일을 가져오세요.')))
    list.append(empty)
  }
  refresh()
}
async function home(next = 'all', push = true, expand = false) {
  if (!(await leave())) return
  ++seq
  clear()
  fullView.exit()
  filter = next
  if (push && location.pathname !== '/') history.pushState({}, '', '/')
  document.querySelectorAll('[data-filter]').forEach((b) => {
    b.classList.toggle('active', b.dataset.filter === filter)
    if (b.dataset.filter === filter)
      $('#section-title').textContent = b.textContent
  })
  $('#actions').replaceChildren()
  $('#trail').textContent = ''
  $('#library').hidden = false
  $('#document').hidden = true
  document.title = t('Wikigent · 팀 문서함')
  $('#finder input').value = ''
  $('#finder select').value = 'all'
  matches.clear()
  ++queryId
  clearTimeout(timer)
  await reloadList(expand ? next : undefined)
  library()
}
$('#finder input').oninput = searchBody
$('#finder select').onchange = searchBody
function searchAll(tag) {
  if (!me || busy || publicView) return
  const page = doc &&
    doc.kind !== 'board' && {
      title,
      path: selected,
      encrypted: !!doc.vault,
      root: editor?.view?.dom,
      source: mode === 'source' ? source : null,
      // The sandboxed HTML preview cannot be inspected. Use only its entry
      // file. An unlocked page is always read from memory by get().
      readHTML: async () =>
        mode === 'visual' && rich
          ? rich.body.innerText
          : (await get(selected)).text(),
    }
  searchPanel({
    api,
    docs,
    open,
    kindIcon,
    tag,
    currentId: doc?.id,
    download,
    page,
    ask: () =>
      askPanel({
        api,
        me,
        open,
        download,
        sources:
          doc?.id &&
          mode === 'view' &&
          !doc.vault &&
          doc.visibility === 'team' &&
          doc.kind !== 'board'
            ? sourceLibrary
            : null,
      }),
  })
}
$('#searchAll').onclick = () => searchAll()
function showTags() {
  if (publicView) return
  tagBar(doc, me, searchAll, async (tags) => {
    if (busy) return
    busy = true
    const current = doc
    $('#desk').inert = true
    try {
      if (mode !== 'view' && !(await flush())) return
      const updated = await api('tags', 'POST', {
        id: current.id,
        revision: current.revision,
        tags,
      })
      if (doc !== current) return
      Object.assign(doc, {
        tags: updated.tags,
        revision: updated.revision,
        modified: updated.modified,
      })
      markClean()
      showTags()
      close()
      await reloadList()
    } finally {
      busy = false
      $('#desk').inert = false
    }
  })
}
$('#dropArea').onclick = () => $('.import').click()
document
  .querySelectorAll('[data-filter]')
  .forEach((b) => (b.onclick = guard(() => home(b.dataset.filter, true, true))))
document
  .querySelectorAll('.home')
  .forEach((b) => (b.onclick = guard(() => home())))
function visibilityButton() {
  const current = doc
  return accessButton(current, async (visibility) => {
    if (busy || doc !== current || mode !== 'view') return
    busy = true
    try {
      const updated = await api('docs/' + current.id + '/visibility', 'POST', {
        revision: current.revision,
        visibility,
      })
      close()
      if (doc !== current) return
      const next = current.vault ? decrypted(updated, current.vault) : updated
      if (current.kind === 'board') {
        Object.assign(current, updated)
        $('.board-head .access-button')?.replaceWith(visibilityButton())
        $('#actions .board-copy').hidden = visibility === 'private'
      } else {
        ++seq
        clear()
        await display(next, false)
      }
      await reloadList()
      toast(t('공개 범위를 변경했습니다.'))
    } finally {
      busy = false
    }
  })
}
function choose(parent = null) {
  const b = modal(t('새 문서'))
  const input = field(t('제목'))
  input.placeholder = t('문서 제목')
  input.focus()
  input.maxLength = 200
  input.id = 'new-title'
  const access = accessPicker(
    docs.find((d) => d.id === parent)?.visibility ??
      (filter === 'private' ? 'private' : 'team'),
  )
  const options = el('div', null, 'new-options')
  const typeLabel = el('label', t('문서 유형'))
  const type = el('select')
  type.id = 'new-kind'
  for (const [value, label] of [
    ['md', 'Markdown'],
    ['board', t('화이트보드')],
    ['html', 'HTML'],
  ])
    type.add(new Option(label, value))
  typeLabel.append(type)
  const encrypt = el('input', null, 'encrypt-toggle')
  encrypt.type = 'checkbox'
  const option = el('label', null, 'new-encrypt')
  option.append(encrypt, el('span', t('암호화')))
  options.append(typeLabel, option)
  const hint = el('p', '', 'new-hint')
  function sync() {
    option.hidden = encrypt.disabled = type.value === 'board'
    hint.hidden = encrypt.disabled || !encrypt.checked
    hint.textContent =
      access.value === 'private'
        ? t('비공개 문서의 본문과 첨부파일을 추가로 암호화합니다.')
        : t('제목과 태그는 팀에 표시됩니다. 본문은 비밀번호가 필요합니다.')
    if (type.value === 'html')
      hint.textContent +=
        ' ' + t('암호화된 HTML은 스크립트를 실행하지 않습니다.')
  }
  access.onchange = type.onchange = encrypt.onchange = sync
  sync()
  const create = async () => {
    const kind = type.value
    const visibility = access.value
    const encrypted = kind !== 'board' && encrypt.checked
    const vault = encrypted ? await setupVault(visibility) : null
    if (encrypted && !vault) return
    const name = input.value.trim() || t('제목 없음')
    if (kind === 'board') {
      const data = await api('docs', 'POST', {
        title: name,
        kind,
        parent,
        visibility,
      })
      close()
      await reloadList()
      return open(data.id)
    }
    const entry = kind === 'md' ? 'index.md' : 'index.html'
    const text = kind === 'md' ? '' : newHtml()
    close()
    ++seq
    clear()
    pending.set(entry, new Blob([text]))
    if (location.pathname !== '/') history.pushState({}, '', '/')
    await display(
      {
        title: name,
        visibility,
        vault,
        entry,
        kind,
        owner: me.name,
        ownerDisplayName: me.displayName,
        parent,
        files: [],
        base: '/',
      },
      true,
    )
  }
  const actions = el('div', null, 'row new-actions')
  const submit = btn(
    t('만들기'),
    null,
    async () => {
      if (submit.disabled) return
      submit.disabled = true
      try {
        await create()
      } finally {
        submit.disabled = false
      }
    },
    'primary',
  )
  submit.id = 'create-page'
  actions.append(btn(t('취소'), null, close, 'plain'), submit)
  b.append(options, hint, access.host, actions)
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      submit.click()
    }
  }
  refresh()
}
document.querySelectorAll('.create').forEach(
  (b) =>
    (b.onclick = async () => {
      if (await leave()) choose()
    }),
)
document.querySelectorAll('.import').forEach(
  (b) =>
    (b.onclick = async () => {
      if (!(await leave())) return
      const body = modal(t('가져오기'), 'import')
      body.append(
        el(
          'p',
          t(
            'Markdown 또는 HTML과 연결된 파일을 함께 선택하세요. 폴더 내부의 상대 경로가 유지됩니다.',
          ),
        ),
        btn(t('파일 선택'), 'files', () =>
          pick({ multiple: true }, importFiles),
        ),
        btn(t('폴더 선택'), 'folder-open', () =>
          pick({ folder: true, multiple: true }, importFiles),
        ),
        btn(t('ZIP 열기'), 'upload', () =>
          pick({ accept: '.zip' }, ([file]) => importZip(file)),
        ),
      )
      refresh()
    }),
)
async function importZip(file) {
  let total = 0,
    count = 0
  const data = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (f) => {
      if ((total += f.originalSize) > 134217728 || ++count > 4000)
        throw Error(t('압축 해제 한도를 초과했습니다.'))
      return !f.name.endsWith('/')
    },
  })
  importFiles(Object.entries(data).map(([p, bytes]) => new File([bytes], p)))
}
function collect(files) {
  const result = new Map()
  for (const f of files) {
    const p = f.webkitRelativePath
      ? f.webkitRelativePath.split('/').slice(1).join('/')
      : f.name
    if (
      p
        .split('/')
        .some(
          (part) =>
            part.startsWith('.') ||
            part === '__MACOSX' ||
            part === 'node_modules',
        )
    )
      continue
    result.set(p, f)
  }
  return result
}
function importFiles(files) {
  const map = collect(files)
  const entries = [...map.keys()].filter(
    (p) => html(p) || /\.(md|markdown)$/i.test(p),
  )
  if (!entries.length) throw Error(t('HTML 또는 MD 파일을 포함하세요.'))
  const b = modal(t('가져오기 확인'))
  const first = entries.find((p) => /^index\.html?$/i.test(p)) || entries[0]
  const name = field(
    t('문서 제목'),
    files[0]?.webkitRelativePath?.split('/')[0] ||
      first
        .split('/')
        .pop()
        .replace(/\.[^.]+$/, ''),
  )
  const select = el('select')
  for (const p of entries) select.add(new Option(p, p, false, p === first))
  const access = accessPicker(filter === 'private' ? 'private' : 'team')
  const summary = el('details'),
    names = el('pre', [...map.keys()].join('\n'))
  summary.append(el('summary', map.size + t('개 파일 · 목록 확인')), names)
  b.append(
    el('label', t('시작 파일')),
    select,
    summary,
    access.host,
    btn(t('암호화하여 가져오기'), 'lock-keyhole', async () => {
      const vault = await setupVault(access.value)
      if (vault)
        await publish(name.value, select.value, map, access.value, vault)
    }),
    btn(
      t('가져오기'),
      'upload',
      () => publish(name.value, select.value, map, access.value),
      'primary',
    ),
  )
  refresh()
}
async function pack(map) {
  let bytes = 0
  const files = []
  for (const [path, f] of map) {
    if ((bytes += f.size) > 134217728)
      throw Error(t('128 MiB 한도를 초과했습니다.'))
    const base64 = await new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(r.result.split(',')[1])
      r.onerror = reject
      r.readAsDataURL(f)
    })
    files.push({ path, base64 })
  }
  return files
}
async function publish(name, entry, map, visibility, vault) {
  if (busy) return
  busy = true
  $('#desk').inert = true
  let result
  try {
    if (vault) {
      const sealed = await snapshot(
        { vault, entry, kind: html(entry) ? 'html' : 'md', visibility },
        name.trim(),
        map,
        [],
      )
      result = await api('vault', 'POST', sealed.body)
      Object.assign(vault, { history: sealed.history, files: sealed.files })
    } else
      result = await api('docs', 'POST', {
        title: name,
        visibility,
        kind: html(entry) ? 'html' : 'md',
        entry,
        files: await pack(map),
      })
  } finally {
    busy = false
    $('#desk').inert = false
  }
  close()
  changed = false
  await reloadList()
  await open(result.id, true, vault)
}
function paths() {
  return [
    ...new Set([...doc.files.map((f) => f.path), ...pending.keys()]),
  ].filter((p) => !removed.has(p))
}
function put(path, blob) {
  pending.set(path, blob)
  removed.delete(path)
  dirty()
}
async function get(path, base = doc.base) {
  if (pending.has(path)) return pending.get(path)
  if (doc.vault) {
    if (!doc.vault.files.has(path))
      throw Error(t('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.'))
    return doc.vault.files.get(path)
  }
  const r = await fetch(base + encode(path) + '?raw')
  if (!r.ok)
    throw Error(t('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.'))
  return r.blob()
}
function path(src) {
  const u = new URL(src, 'https://local/' + encode(doc.entry))
  if (u.origin !== 'https://local') return null
  try {
    return decodeURIComponent(u.pathname.slice(1))
  } catch {
    return null
  }
}
function url(src) {
  const p = path(src)
  if (doc.vault) {
    const blob = pending.get(p) ?? doc.vault.files.get(p)
    if (!blob) return ''
    if (!urls.has(p)) urls.set(p, URL.createObjectURL(blob))
    return urls.get(p)
  }
  if (p === null) return /^https?:\/\//i.test(src) ? src : ''
  if (pending.has(p)) {
    if (!urls.has(p)) urls.set(p, URL.createObjectURL(pending.get(p)))
    return urls.get(p)
  }
  return doc.base + encode(p)
}
function unique(name, folder = 'media', entry = doc.entry) {
  const prefix = directory(entry) + folder + '/'
  return (
    prefix +
    Date.now().toString(36) +
    '-' +
    Math.random().toString(36).slice(2, 7) +
    '-' +
    name.replace(/[^a-z0-9가-힣._-]/gi, '_')
  )
}
function actions() {
  const a = $('#actions')
  a.replaceChildren()
  if (publicView) return
  const mine = me.name === doc.owner,
    reading = mode === 'view'
  if (!reading) {
    if (!(doc.vault && doc.kind === 'html'))
      a.append(
        btn(
          mode === 'source' ? t('화면 편집') : t('원문'),
          mode === 'source' ? 'type' : 'code-xml',
          () =>
            switchMode(
              mode === 'source' ? 'visual' : 'source',
              doc.kind === 'html' && html(selected) ? selected : doc.entry,
            ),
          'mode',
        ),
      )
    a.append(btn(t('취소'), 'x', cancelEdit, '', true))
  } else if (doc.vault)
    a.append(
      btn(t('다시 잠그기'), 'lock-keyhole', () => home(), 'plain relock', true),
    )
  else if (mine && doc.visibility !== 'private')
    a.append(
      btn(doc.share ? t('공개 중') : t('공유'), 'share-2', sharing, 'share'),
    )
  a.append(btn(t('파일 및 내보내기'), 'ellipsis', manage, '', true))
  if (mine)
    a.append(
      reading
        ? btn(t('편집'), 'pencil', () => switchMode('visual'), 'primary')
        : btn(t('저장'), 'save', save, 'primary'),
    )
  refresh()
}
async function open(id, push = true, keep = null) {
  if (!(await leave())) return
  if ($('.vault-pad')) return false
  const key = ++seq
  let data = await api((publicView ? 'public/' : 'docs/') + id)
  if (key !== seq) return
  if (data.kind === 'sealed') {
    const vault =
      keep &&
      keep.id === id &&
      keep.history.versions.at(-1).revision === data.revision
        ? keep
        : await readVault(api, data)
    if (key !== seq) return false
    if (!vault) {
      if (!doc || !push) await home()
      return false
    }
    data = decrypted(data, vault)
  }
  clear()
  if (push && !publicView) history.pushState({}, '', '/d/' + id)
  await display(data, false)
  return true
}
async function display(data, edit) {
  doc = data
  $('#desk').classList.remove('editing')
  if (!publicView) organizer().tree(doc.id, kindIcon, true)
  selected = doc.entry
  document.title = doc.title + ' · Wikigent'
  $('#library').hidden = true
  $('#document').hidden = false
  $('#trail').textContent = publicView
    ? t('Wikigent   /   공유 문서')
    : '/   ' + (doc.kind === 'html' ? 'HTML' : 'Markdown')
  title.value = doc.title
  $('#fullTitle').textContent = doc.title
  showTags()
  if (doc.vault) $('#trail').textContent = t('암호화 문서')
  if (doc.id) markClean()
  else
    $('#meta').textContent = doc.vault
      ? doc.visibility === 'private'
        ? t('비공개 문서의 본문과 첨부파일을 추가로 암호화합니다.')
        : t('제목과 태그는 팀에 표시됩니다. 본문은 비밀번호가 필요합니다.')
      : doc.visibility === 'private'
        ? t('내 계정에서만 볼 수 있습니다. MCP와 외부 공유는 꺼집니다.')
        : t('내용을 입력하면 팀 문서함에 자동 저장됩니다.')
  $('#document').classList.toggle('private-doc', !!doc.vault)
  if (doc.kind === 'board') {
    mode = 'view'
    $('#document').classList.add('whiteboard')
    $('#document').classList.remove('site')
    $('#actions').replaceChildren()
    $('#trail').textContent = '/   ' + t('화이트보드')
    visual.hidden = preview.hidden = source.hidden = true
    surface.hidden = false
    editor = boardPage(doc, me, api, manage, (value) => {
      changed = value
    })
    if (doc.owner === me.name) {
      $('.board-head h1').after(visibilityButton())
      refresh()
    }
  } else await render(edit ? 'visual' : 'view')
  window.scrollTo(0, 0)
}
let initial
function capture() {
  let text
  if (mode === 'view' || !selected || (mode === 'source' && source.hidden))
    return
  if (mode === 'source') text = source.value
  else if (editor) text = editor.getMarkdown()
  else if (rich) text = rich.getHTML()
  if (text != null && text !== initial) {
    put(
      selected,
      new Blob([text], { type: /\.css$/i.test(selected) ? 'text/css' : '' }),
    )
    initial = text
  }
}
async function switchMode(next, p = doc.entry) {
  if (mode === 'view' && doc?.id && !doc.vault && doc.kind === 'md') {
    const current = doc
    const latest = await api('docs/' + current.id)
    if (current !== doc || mode !== 'view') return
    if (latest.revision !== current.revision) {
      if (
        latest.kind !== current.kind ||
        latest.visibility !== current.visibility ||
        latest.share !== current.share
      )
        return open(current.id, false)
      if (p === current.entry) p = latest.entry
      Object.assign(current, latest)
      title.value = current.title
      markClean()
      showTags()
    }
  }
  capture()
  selected = p
  await render(next)
}
async function render(next) {
  if (doc.vault && doc.kind === 'html' && next === 'visual') next = 'source'
  reset()
  mode = next
  initial = null
  const read = mode === 'view'
  $('#desk').classList.toggle('editing', !read)
  const website = doc.kind === 'html'
  title.readOnly = read
  surface.hidden = mode === 'source' || website
  source.hidden = true
  $('#actions').replaceChildren()
  visual.hidden = mode !== 'visual' || !website
  preview.hidden = !read || !website
  $('#document').classList.toggle('site', website || mode === 'source')
  const tools = $('#tools')
  if (!publicView) organizer().relations(read ? doc : null)
  if (read && !publicView && !doc.vault && me.name === doc.owner)
    $('#relations').prepend(
      btn(
        t('문서 암호화'),
        'lock-keyhole',
        async () => {
          const current = doc
          const saved = await convertVault(api, current)
          if (!saved || doc !== current) return
          ++seq
          clear()
          await home()
          toast(t('문서를 암호화했습니다.'))
        },
        'plain',
      ),
    )
  if (
    read &&
    !publicView &&
    doc.id &&
    (doc.kind === 'md' || (!doc.vault && doc.visibility === 'team'))
  )
    $('#relations').prepend(
      btn(
        t('자료') + ' · ' + Math.max(0, doc.files.length - 1),
        'folder-open',
        sourceLibrary,
        'plain sources-open',
      ),
    )
  if (read && doc.vault && me.name === doc.owner) {
    $('#relations').prepend(
      btn(
        t('문서 암호화 해제'),
        'lock-keyhole-open',
        async () => {
          const current = doc
          const saved = await removeVault(api, current)
          if (!saved || doc !== current) return
          await reloadList()
          await open(saved.id, false)
          toast(t('문서 암호화를 해제했습니다.'))
        },
        'plain',
      ),
    )
  }
  if (read && doc.vault) {
    $('#relations').append(
      btn(
        t('버전 기록'),
        'history',
        () => historyDialog(api, doc, me, restoreVault),
        'plain',
      ),
    )
  }
  if (read && !publicView && me.name === doc.owner)
    $('#relations').prepend(visibilityButton())
  if (read && website) {
    if (doc.vault) {
      const current = doc
      const html = await protectedPreview(doc)
      if (doc !== current || mode !== 'view') return
      preview.setAttribute('sandbox', '')
      preview.srcdoc = html
      tools.append(
        el('small', t('안전한 미리보기 · 스크립트와 외부 연결 차단')),
      )
    } else preview.src = doc.base + encode(doc.entry)
  } else {
    const key = seq
    const text = await (await get(selected)).text()
    if (key !== seq) return
    if (mode === 'source') {
      source.value = text
      initial = source.value
      source.hidden = false
      tools.append(el('small', selected))
    } else if (website) {
      const frame = visual
      try {
        const instance = await htmlEditor(frame, text, {
          root: doc.base,
          entry: encode(selected),
          pending: (encoded) => {
            let path
            try {
              path = decodeURIComponent(encoded)
            } catch {
              return
            }
            if (pending.has(path)) return url('/' + encoded)
          },
          upload: (file) => {
            const path = unique(file.name, 'media', selected)
            put(path, file)
            return {
              url: url('/' + encode(path)),
              path: encode(path.slice(directory(selected).length)),
            }
          },
          dirty,
          trackComposition,
          save: guard(save),
        })
        if (frame !== visual) return
        rich = instance
        initial = rich.getHTML()
      } catch {
        if (frame !== visual) return
        toast(t('화면 편집기를 열 수 없어 원문을 표시합니다.'))
        return render('source')
      }
    } else {
      const editingDoc = doc
      const nextEditor = await markdown(
        {
          private: !!doc.vault,
          put: (...args) => {
            if (doc === editingDoc) put(...args)
          },
          get,
          path,
          url,
          unique,
          download,
          exists: (p) => doc === editingDoc && paths().includes(p),
          dirty,
          api,
          link: (ed) => organizer().link(ed, editingDoc.visibility),
          visibility: editingDoc.visibility,
          relative: (p) => encode(p.slice(directory(doc.entry).length)),
          redraw: () => switchMode('visual'),
        },
        text,
        !read,
      )
      if (key !== seq || !nextEditor.view.dom.isConnected) {
        nextEditor.destroy()
        return
      }
      editor = nextEditor
      initial = editor.getMarkdown()
      if (read) {
        for (const link of editor.view.dom.querySelectorAll('a[href]')) {
          const href = link.getAttribute('href')
          if (!href || /^(?:[a-z]+:|#|\/)/i.test(href)) continue
          const file = path(href)
          if (!file || !paths().includes(file) || file === doc.entry) continue
          link.href = '#'
          link.onclick = guard(async (e) => {
            e.preventDefault()
            const blob = await get(file)
            if (doc !== editingDoc) return
            if (isPDF(file)) openPDF(file, blob, download)
            else download(file.split('/').pop(), blob)
          })
        }
      }
      if (read && doc.vault) {
        // Never navigate to a private relative path on the web server.
        for (const link of editor.view.dom.querySelectorAll('a[href]')) {
          const href = link.getAttribute('href')
          if (/^(?:https?:|mailto:|tel:|#|\/d\/[0-9a-f-]{36}$)/i.test(href))
            continue
          link.removeAttribute('href')
          const file = path(href)
          const blob = doc.vault.files.get(file)
          if (blob) {
            link.href = '#'
            link.onclick = (e) => {
              e.preventDefault()
              download(file.split('/').pop(), blob)
            }
          }
        }
      }
      if (read && doc.kind === 'md' && doc.id && !publicView && !doc.vault) {
        const id = doc.id
        removeReview = reviewPage({
          doc,
          me,
          api,
          root: editor.view.dom,
          reopen: async () => {
            await open(id, false)
            await reloadList()
          },
        })
      }
      if (!read) {
        tools.append(el('small', t('/ 블록 추가')))
        // WebKit can synchronously insert the trailing paragraph while focusing.
        // Finish that transaction before setting the selection.
        editor.view.focus()
        editor.select(editor.view.state.doc.content.size)
      }
    }
  }
  actions()
}
title.oninput = source.oninput = dirty
function trackComposition(target) {
  target.addEventListener('compositionstart', () => {
    composing = true
  })
  target.addEventListener('compositionend', () => {
    composing = false
    if (changed) schedule()
  })
}
trackComposition($('#document'))
window.addEventListener('online', autosave)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autosave()
})
// Snapshot the blobs before awaiting a request. Any edits made in flight
// are kept in the editor and in the next save, never replaced by the reply.
async function writeChanges() {
  if (uncertain) {
    await sendSnapshot(uncertain)
    if (!changed) return
  }
  capture()
  clearTimeout(autoTimer)
  const current = doc,
    edit = editNumber,
    name = title.value.trim()
  if (!name)
    throw Object.assign(Error(t('제목을 입력하세요.')), { status: 400 })
  const changes = new Map(pending)
  const deletions = [...removed]
  const create = !current.id
  if (!create && name === current.title && !changes.size && !deletions.length) {
    markClean()
    return
  }
  $('#meta').textContent = t('저장 중')
  const request = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, '0'),
  ).join('')
  if (current.vault) {
    const sealed = await snapshot(current, name, changes, deletions)
    await sendSnapshot({
      current,
      edit,
      changes,
      deletions,
      create,
      sealed,
      body: sealed.body,
    })
    return
  }
  if (current.kind === 'sealed') throw Error(t('암호화 검증 실패'))
  await sendSnapshot({
    current,
    edit,
    changes,
    deletions,
    create,
    body: {
      request,
      title: name,
      ...(create
        ? {
            kind: current.kind,
            entry: current.entry,
            parent: current.parent,
            visibility: current.visibility,
          }
        : { revision: current.revision, remove: deletions }),
      files: await pack(changes),
    },
  })
}
// Only retry a stale revision when the document the writer edited is
// still the same. Tags and outline moves bump revision without producing
// a new content version. Attachment additions may create a new version.
async function reconcile(write) {
  const { current, changes, deletions, body, sealed } = write
  const latest = await api('docs/' + current.id)
  if (
    doc !== current ||
    latest.revision <= body.revision ||
    latest.owner !== current.owner ||
    latest.visibility !== current.visibility ||
    latest.share !== current.share ||
    latest.title !== current.title
  )
    return
  if (sealed) {
    if (latest.kind !== 'sealed') return
    const head = await api('vault/' + current.id)
    if (head.revision !== current.vault.history.versions.at(-1).revision) return
    // The encrypted index authenticates the revision. Regenerate it locally.
    const next = await snapshot(
      { ...current, revision: latest.revision },
      body.title,
      changes,
      deletions,
    )
    return { ...write, sealed: next, body: next.body }
  }
  if (
    latest.kind !== 'md' ||
    current.kind !== 'md' ||
    latest.entry !== current.entry
  )
    return
  const path = 'review/' + current.id + '/versions'
  const versions = await api(path)
  const base = versions.find((v) => v.revision <= body.revision)
  const head = versions[0]
  if (!base || head.revision > latest.revision) return
  if (base.revision !== head.revision) {
    const manifest = async (rev) =>
      new Map(
        (await api(path + '/' + rev)).files.map((f) => [f.path, f.digest]),
      )
    const [before, after] = await Promise.all([
      manifest(base.revision),
      manifest(head.revision),
    ])
    // Never accept a remote change to a local file, including a name
    // collision on a new upload or a file edited during this request.
    for (const file of new Set([
      current.entry,
      selected,
      ...changes.keys(),
      ...deletions,
      ...pending.keys(),
      ...removed,
    ])) {
      if (before.get(file) !== after.get(file)) return
    }
  }
  return { ...write, body: { ...body, revision: latest.revision } }
}
async function sendSnapshot(snapshot, retry = true) {
  const { current, edit, changes, deletions, create, body } = snapshot
  let saved
  try {
    saved = await api(
      (snapshot.sealed ? 'vault' : 'docs') + (create ? '' : '/' + current.id),
      create ? 'POST' : 'PUT',
      body,
    )
    uncertain = null
  } catch (e) {
    uncertain = !e.status || e.status >= 500 ? snapshot : null
    if (e.status === 409 && retry && !create && doc === current) {
      const next = await reconcile(snapshot)
      if (next && doc === current) return sendSnapshot(next, false)
    }
    throw e
  }
  if (doc !== current) return
  if (snapshot.sealed) {
    const { history, files } = snapshot.sealed
    Object.assign(current.vault, { history, files })
    Object.assign(current, decrypted(saved, current.vault))
  } else Object.assign(current, saved)
  if (!retry) showTags()
  if (create && location.pathname === '/')
    history.replaceState({}, '', '/d/' + saved.id)
  for (const [path, blob] of changes)
    if (pending.get(path) === blob) pending.delete(path)
  for (const path of deletions) removed.delete(path)
  conflict = false
  document.title = saved.title + ' · Wikigent'
  if (edit === editNumber) {
    markClean()
    $('#meta').textContent = t('자동 저장됨') + ' · ' + $('#meta').textContent
  } else schedule()
  const item = docs.find((d) => d.id === saved.id)
  if (!item || item.title !== saved.title) {
    if (!item) docs.unshift({ ...saved, position: -saved.modified })
    else Object.assign(item, saved)
    organizer().tree(saved.id, kindIcon)
    refresh()
  } else Object.assign(item, saved)
}
function storeChanges() {
  if (!saving)
    saving = writeChanges().finally(() => {
      saving = null
    })
  return saving
}
async function flush() {
  const current = doc
  if (saving) await saving
  if (current === doc && (changed || !doc.id)) await storeChanges()
  return !changed && doc === current
}
async function save() {
  if (busy || mode === 'view' || (mode === 'source' && source.hidden)) return
  busy = true
  $('#desk').inert = true
  try {
    if (!(await flush())) return
  } catch (e) {
    saveError(e)
    if (e.status !== 409) throw e
    return
  } finally {
    busy = false
    $('#desk').inert = false
  }
  await open(doc.id, false, doc.vault)
  await reloadList()
  toast(t('저장했습니다.'))
}
async function restoreVault(version, files) {
  if (busy || !doc.vault || mode !== 'view') return
  busy = true
  try {
    const sealed = await snapshot(
      { ...doc, entry: version.entry },
      version.title,
      new Map(),
      [],
      { version, files },
    )
    const saved = await api('vault/' + doc.id, 'PUT', sealed.body)
    Object.assign(doc.vault, { history: sealed.history, files })
    close()
    const data = decrypted(saved, doc.vault)
    ++seq
    clear()
    await reloadList()
    await display(data, false)
  } finally {
    busy = false
  }
}
function sharing() {
  const b = modal(t('링크 공유'))
  b.append(
    el(
      'p',
      doc.share
        ? t(
            '이 링크를 가진 누구나 문서와 첨부 파일, 이후 수정 내용까지 볼 수 있습니다.',
          )
        : t(
            '현재 팀원만 볼 수 있습니다. 링크를 공개하면 모든 첨부 파일과 이후 수정 내용도 공개됩니다.',
          ),
    ),
  )
  if (doc.share) {
    const link = field(t('공개 링크'), location.origin + '/s/' + doc.share)
    link.readOnly = true
    b.append(
      btn(t('링크 복사'), 'link', async () => {
        link.select()
        if (navigator.clipboard) await navigator.clipboard.writeText(link.value)
        else document.execCommand('copy')
        toast(t('복사했습니다.'))
      }),
    )
  }
  b.append(
    btn(
      doc.share ? t('공유 해제') : t('공개 링크 만들기'),
      'share-2',
      async () => {
        const enabled = !doc.share
        const updated = await api('docs/' + doc.id + '/share', 'POST', {
          revision: doc.revision,
          enabled,
        })
        doc.revision = updated.revision
        doc.share = updated.share
        markClean()
        actions()
        if (enabled) sharing()
        else close()
      },
      doc.share ? 'danger' : 'primary',
    ),
  )
  refresh()
}
function download(name, blob) {
  const a = el('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
// Only classify images named by unique(). Never remove blobs on the basis of
// a text scan. Old versions, undo and manual recovery still need their paths.
async function unusedImages(files) {
  const unused = new Set()
  if (doc.kind !== 'md') return unused
  const images = new Map()
  for (const p of files) {
    const match = p.match(
      /(?:^|\/)media\/([a-z0-9]{8,}-[a-z0-9]{5}-)[^/]+\.(?:png|jpe?g|gif|bmp|webp|svg|avif|heic|ico)$/i,
    )
    if (match && !p.endsWith('.drawio.png')) images.set(p, match[1])
  }
  if (!images.size) return unused
  const sources = files.filter((p) =>
    /\.(md|markdown|mdx|html?|css|[cm]?js|jsx?|tsx?|txt|xml|svg|json|ya?ml|drawio)$/i.test(
      p,
    ),
  )
  // Be conservative for complex imported projects and dynamically generated URLs.
  if (
    sources.length > 25 ||
    sources.some((p) => /\.(?:[cm]?js|jsx|tsx?)$/i.test(p))
  )
    return unused
  for (const p of sources) {
    const text = (await (await get(p)).text()).replace(
      /%([a-f0-9]{2})/gi,
      (_, hex) => String.fromCharCode(parseInt(hex, 16)),
    )
    for (const [path, prefix] of images)
      if (text.includes(prefix)) images.delete(path)
    if (!images.size) break
  }
  return new Set(images.keys())
}
async function exportAll() {
  capture()
  const data = Object.create(null)
  const files = paths(),
    unused = await unusedImages(files)
  for (const p of files) {
    if (unused.has(p)) continue
    data[p] = new Uint8Array(await (await get(p)).arrayBuffer())
  }
  download(
    title.value + '.zip',
    new Blob([zipSync(data, { level: 0 })], { type: 'application/zip' }),
  )
}
async function attachFiles(files) {
  capture()
  const map = collect(files)
  if (
    [...map.keys()].some((p) => paths().includes(p)) &&
    !confirm(t('같은 경로의 파일을 덮어쓸까요?'))
  )
    return
  map.forEach((f, p) => put(p, f))
  await render(mode)
  manage()
}
async function updateAttachments(files, replacePath, deletePath) {
  if (
    busy ||
    mode !== 'view' ||
    !doc?.id ||
    doc.owner !== me.name ||
    doc.kind !== 'md' ||
    publicView
  )
    return
  const current = doc
  const changes = new Map()
  for (const [name, file] of collect(files)) {
    const target =
      replacePath || directory(current.entry) + 'attachments/' + name
    if (target === current.entry) throw Error(t('입력값을 확인해 주세요.'))
    if (
      replacePath &&
      name.split('.').pop().toLowerCase() !==
        replacePath.split('.').pop().toLowerCase()
    )
      throw Error(t('같은 확장자의 파일을 선택하세요.'))
    changes.set(target, file)
  }
  if (deletePath) {
    if (
      deletePath === current.entry ||
      !confirm(deletePath + t(' 삭제할까요?'))
    )
      return
  } else {
    if (!changes.size) return
    if (
      [...changes.keys()].some((p) => paths().includes(p)) &&
      !confirm(t('같은 경로의 파일을 덮어쓸까요?'))
    )
      return
  }
  if ([...changes.values()].reduce((n, f) => n + f.size, 0) > 128 * 1024 * 1024)
    throw Error(t('문서당 최대 128 MiB, 3,000개 파일까지 가능합니다.'))
  busy = true
  $('#desk').inert = true
  const host = $('.ai-body')
  if (host) host.inert = true
  try {
    pending = changes
    if (deletePath) removed.add(deletePath)
    await writeChanges()
    if (current !== doc) return
    clear()
    await display(current, false)
    if (host?.isConnected) await sourceLibrary()
  } catch (e) {
    pending = new Map()
    removed.clear()
    uncertain = null
    markClean()
    throw e
  } finally {
    busy = false
    $('#desk').inert = false
    if (host) host.inert = false
  }
}
function sourceLibrary() {
  const current = doc
  const valid = () => current === doc && mode === 'view'
  return sourcesPanel({
    doc: current,
    api,
    me,
    open,
    download,
    get,
    add: (files) => valid() && updateAttachments(files),
    remove: (path) => valid() && updateAttachments([], null, path),
    replace: (path, file) => valid() && updateAttachments([file], path),
  })
}
enableDrop({
  context: () =>
    [seq, mode, selected, $('#modal').open, $('#modal').dataset.drop].join('/'),
  active: () =>
    !!me &&
    !$('.vault-pad,.secret-dialog') &&
    doc?.kind !== 'board' &&
    !busy &&
    !publicView &&
    (!$('#modal').open || !!$('#modal').dataset.drop),
  editing: () =>
    doc &&
    (mode !== 'view' ||
      ($('#modal').open && $('#modal').dataset.drop === 'sources')) &&
    !($('#modal').open && $('#modal').dataset.drop === 'import'),
  editor: () => (!$('#modal').open && mode === 'visual' ? editor?.drop : null),
  receive: async (files) => {
    if ($('#modal').open && $('#modal').dataset.drop === 'sources')
      return updateAttachments(files)
    if (
      !doc ||
      mode === 'view' ||
      ($('#modal').open && $('#modal').dataset.drop === 'import')
    ) {
      if (files.length === 1 && /\.zip$/i.test(files[0].name))
        return importZip(files[0])
      return importFiles(files)
    }
    await attachFiles(files)
  },
})
async function manage() {
  capture()
  const edit = mode !== 'view'
  const b = modal(t('문서 파일'), edit ? 'attach' : '')
  if (doc.vault) b.append(el('p', t('내려받은 파일은 암호화되지 않습니다.')))
  b.append(btn(t('전체 ZIP 내보내기'), 'download', exportAll, 'primary'))
  if (edit) {
    const add = attachFiles
    b.append(
      btn(t('파일 추가'), 'plus', () => pick({ multiple: true }, add)),
      btn(t('폴더 추가'), 'folder-open', () =>
        pick({ folder: true, multiple: true }, add),
      ),
    )
  }
  const list = el('div', null, 'filelist')
  const archive = el('details', null, 'unused-images')
  const files = paths()
  b.append(list)
  const unused = await unusedImages(files)
  if (!list.isConnected) return
  if (unused.size) {
    archive.append(
      el('summary', t('미사용 이미지') + ' · ' + unused.size),
      el('p', t('본문에 없는 이미지는 보관되며 ZIP에서 제외됩니다.')),
    )
    b.append(archive)
  }
  for (const p of files) {
    const row = el('div', null, 'row')
    row.append(
      el('span', p),
      btn(
        t('다운로드'),
        'download',
        async () => download(p.split('/').pop(), await get(p)),
        'plain',
        true,
      ),
    )
    if (isPDF(p))
      row.append(
        btn(
          t('PDF 열기'),
          'eye',
          async () => openPDF(p, await get(p), download),
          'plain',
          true,
        ),
      )
    if (
      edit &&
      /\.(html?|css|[cm]?js|txt|json|md|markdown|svg|xml|csv)$/i.test(p)
    )
      row.append(
        btn(
          t('원문 수정'),
          'pencil',
          async () => {
            close()
            await switchMode('source', p)
          },
          'plain',
          true,
        ),
      )
    if (edit && p !== doc.entry)
      row.append(
        btn(
          t('파일 삭제'),
          'trash-2',
          async () => {
            if (!confirm(p + t(' 삭제할까요?'))) return
            removed.add(p)
            pending.delete(p)
            dirty()
            if (p === selected) {
              selected = doc.entry
              await render('visual')
            }
            manage()
          },
          'plain danger',
          true,
        ),
      )
    if (unused.has(p)) archive.append(row)
    else list.append(row)
  }
  if (!edit && me.name === doc.owner)
    b.append(
      btn(
        t('문서 삭제'),
        'trash-2',
        async () => {
          if (!confirm(t('문서와 모든 첨부 파일을 영구 삭제할까요?'))) return
          await api('docs/' + doc.id, 'DELETE', { revision: doc.revision })
          close()
          await home()
        },
        'danger',
      ),
    )
  refresh()
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted && (doc?.vault || $('.vault-pad,.secret-dialog')))
    location.reload()
})
window.addEventListener('beforeunload', (e) => {
  if (changed) {
    e.preventDefault()
    e.returnValue = true
  }
})
window.onpopstate = guard(async () => {
  if ((changed || saving) && !(await leave())) {
    history.pushState({}, '', doc.id ? '/d/' + doc.id : '/')
    return
  }
  changed = false
  await route()
})
function route() {
  const id = location.pathname.split('/')[2]
  return id ? open(id, false) : home('all', false)
}
document.addEventListener(
  'keydown',
  guard(async (e) => {
    if (publicView || !me || $('dialog[open]') || !(e.metaKey || e.ctrlKey))
      return
    if (e.key === 's' && doc) {
      e.preventDefault()
      await save()
    }
    if (e.key === 'k') {
      e.preventDefault()
      if (mode === 'visual' && editor?.view?.hasFocus()) return editor.link()
      searchAll()
    }
  }),
)
refresh()
guard(async () => {
  if (publicView) {
    $('#workspace').classList.add('shared')
    $('#workspace').hidden = false
    $('#library').hidden = true
  } else {
    if (!session()) {
      $('#login').hidden = false
      return
    }
    me = await api('me')
    $('#workspace').classList.toggle(
      'compact',
      localStorage.getItem('wikigent-sidebar:' + me.name) === 'hidden',
    )
    menuState()
    inbox(
      api,
      async (id, comment) => {
        // A reply may follow an MCP edit while the reviewer still has the old page open.
        await reloadList()
        const samePage = doc?.id === id
        if (
          !samePage ||
          !removeReview ||
          docs.find((d) => d.id === id)?.revision !== doc.revision
        ) {
          if (
            $('.review-panel textarea')?.value.trim() &&
            !confirm(t('작성 중인 댓글을 버릴까요?'))
          )
            return false
          if (!(await open(id, !samePage))) return false
        }
        return await removeReview?.focusComment(comment)
      },
      syncAccess,
    )
    showAccount()
    $('#workspace').hidden = false
    if (location.pathname !== '/') await reloadList()
  }
  try {
    await route()
  } catch (e) {
    if (!publicView) await home()
    else $('#desk').append(el('h2', e.message, 'empty'))
    toast(e.message)
  }
})()
