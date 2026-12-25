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
  visual = $('#visual'),
  preview = $('#preview'),
  surface = $('#surface')
const session = () => localStorage.folio || ''
const fmt = (ms) =>
  new Date(ms).toLocaleString('ko-KR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
const encode = (p) => p.split('/').map(encodeURIComponent).join('/')
const directory = (p) => p.slice(0, p.lastIndexOf('/') + 1)
const html = (p) => /\.html?$/i.test(p)
const kindIcon = (d) => (d.kind === 'md' ? 'file-text' : 'panels-top-left')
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
      delete localStorage.folio
      if (!changed) location.reload()
    }
    throw Error(msg || '서버 응답 오류 ' + res.status)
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
function settings() {
  const b = modal('계정 · ' + me.name)
  function account(add) {
    const box = modal(add ? '팀원 추가' : '비밀번호 변경')
    const name = add ? field('아이디 · 영문, 숫자, 하이픈, 밑줄') : null
    const pass = field('새 비밀번호 · 10자 이상', '', 'password')
    box.append(
      btn(
        '저장',
        'check',
        async () => {
          const r = await api(add ? 'users' : 'password', 'POST', {
            name: name?.value,
            password: pass.value,
          })
          if (!add) localStorage.folio = r.token
          close()
          toast(
            add
              ? '팀원을 추가했습니다.'
              : '변경되었습니다. 기존 MCP 키도 해제했습니다.',
          )
        },
        'primary',
      ),
    )
    refresh()
  }
  if (me.admin) b.append(btn('팀원 추가', 'user-round', () => account(true)))
  b.append(
    btn('비밀번호 변경', 'pencil', () => account(false)),
    btn('MCP 키 발급', 'link', async () => {
      if (!confirm('기존 MCP 키가 있다면 폐기합니다. 새 키를 발급할까요?'))
        return
      const { token } = await api('token', 'POST')
      modal('MCP 연결').append(
        el(
          'p',
          '이 창을 닫기 전에 키를 안전한 곳에 보관하세요. 유효 기간은 1년입니다.',
        ),
      )
      field('FOLIO_URL', location.origin).readOnly = true
      const t = field('FOLIO_TOKEN', token)
      t.readOnly = true
      t.select()
    }),
    btn('MCP 키 폐기', 'trash-2', async () => {
      if (confirm('MCP 접근을 해제할까요?')) {
        await api('revoke', 'POST')
        close()
        toast('폐기했습니다.')
      }
    }),
    btn('로그아웃', 'log-out', async () => {
      if (!leave()) return
      await api('logout', 'POST')
      delete localStorage.folio
      changed = false
      location.replace('/')
    }),
  )
  refresh()
}
$('#settings').onclick = settings
$('#close').onclick = close
$('#modal').addEventListener('close', () => {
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
  localStorage.folio = token
  location.reload()
})
function sidebar(show = false) {
  $('#side').classList.toggle('open', show)
  $('#shade').hidden = !show
}
$('#menu').onclick = () => sidebar(true)
$('#shade').onclick = () => sidebar()
function leave() {
  return !busy && (!changed || confirm('저장하지 않은 변경 사항을 버릴까요?'))
}
function dirty() {
  changed = true
  $('#meta').textContent = '저장되지 않음'
}
function markClean() {
  changed = false
  $('#meta').textContent =
    doc.owner +
    '   ·   ' +
    fmt(doc.modified) +
    '   ·   v' +
    doc.revision +
    (doc.share ? '   ·   링크 공개 중' : '')
}
function reset() {
  editor?.destroy()
  editor = null
  surface.replaceChildren()
  $('#slash').hidden = true
  $('#tools').replaceChildren()
  visual.onload = null
  visual.removeAttribute('srcdoc')
  preview.removeAttribute('src')
  for (const u of urls.values()) URL.revokeObjectURL(u)
  urls.clear()
}
function clear() {
  reset()
  changed = false
  doc = null
  pending = new Map()
  removed = new Set()
  sidebar()
}
async function reloadList() {
  docs = await api('docs')
  $('#recent').replaceChildren(
    ...docs
      .slice(0, 12)
      .map((d) => btn(d.title, kindIcon(d), () => open(d.id), 'plain')),
  )
  refresh()
}
function library() {
  const search = $('#finder input').value.toLowerCase()
  const list = $('#list')
  const subset = docs.filter(
    (d) =>
      (filter === 'all' ||
        (filter === 'mine' ? d.owner === me.name : d.kind === filter)) &&
      (d.title + ' ' + d.owner).toLowerCase().includes(search),
  )
  const head = el('div', null, 'columns')
  head.append(
    el('span', '문서  ' + subset.length),
    el('span', '작성자'),
    el('span', '수정 일시'),
  )
  list.replaceChildren(head)
  for (const d of subset) {
    const row = btn(d.title, null, () => open(d.id), 'columns plain')
    const type = el('span', null, 'badge ' + d.kind)
    type.append(icon(kindIcon(d)))
    row.firstChild.prepend(type)
    row.append(el('small', d.owner), el('small', fmt(d.modified)))
    list.append(row)
  }
  if (!subset.length) {
    const empty = el('div', null, 'empty')
    empty.append(
      icon('files'),
      el('h2', search ? '검색 결과가 없습니다' : '아직 문서가 없습니다'),
    )
    if (!search)
      empty.append(el('p', '새 문서를 작성하거나 기존 파일을 가져오세요.'))
    list.append(empty)
  }
  refresh()
}
async function home(next = 'all', push = true) {
  if (!leave()) return
  ++seq
  clear()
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
  document.title = 'Folio · 팀 문서함'
  $('#finder input').value = ''
  await reloadList()
  library()
}
$('#finder input').oninput = library
document
  .querySelectorAll('[data-filter]')
  .forEach((b) => (b.onclick = guard(() => home(b.dataset.filter))))
document
  .querySelectorAll('.home')
  .forEach((b) => (b.onclick = guard(() => home())))
function choose() {
  const b = modal('새 문서')
  const input = field('제목')
  input.placeholder = '문서 제목'
  input.focus()
  const create = async (kind) => {
    const name = input.value.trim() || '제목 없음'
    const entry = kind === 'md' ? 'index.md' : 'index.html'
    const text =
      kind === 'md'
        ? ''
        : '<!doctype html>\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Folio</title></head><body><h1>새 페이지</h1><p>내용을 입력하세요.</p></body></html>'
    close()
    ++seq
    clear()
    pending.set(entry, new Blob([text]))
    if (location.pathname !== '/') history.pushState({}, '', '/')
    await display(
      { title: name, entry, kind, owner: me.name, files: [], base: '/' },
      true,
    )
  }
  b.append(
    btn('Markdown', 'file-text', () => create('md')),
    btn('HTML 사이트', 'panels-top-left', () => create('html')),
  )
  input.onkeydown = guard((e) => {
    if (e.key === 'Enter' && !e.isComposing) return create('md')
  })
  refresh()
}
document.querySelectorAll('.create').forEach(
  (b) =>
    (b.onclick = () => {
      if (leave()) choose()
    }),
)
document.querySelectorAll('.import').forEach(
  (b) =>
    (b.onclick = () => {
      if (!leave()) return
      const body = modal('가져오기')
      body.append(
        el(
          'p',
          'Markdown 또는 HTML과 연결된 파일을 함께 선택하세요. 폴더 내부의 상대 경로가 유지됩니다.',
        ),
        btn('파일 선택', 'files', () => pick({ multiple: true }, importFiles)),
        btn('폴더 선택', 'folder-open', () =>
          pick({ folder: true, multiple: true }, importFiles),
        ),
        btn('ZIP 열기', 'upload', () =>
          pick({ accept: '.zip' }, async ([file]) => {
            let total = 0,
              count = 0
            const data = unzipSync(new Uint8Array(await file.arrayBuffer()), {
              filter: (f) => {
                if ((total += f.originalSize) > 134217728 || ++count > 4000)
                  throw Error('압축 해제 한도를 초과했습니다.')
                return !f.name.endsWith('/')
              },
            })
            importFiles(
              Object.entries(data).map(([p, bytes]) => new File([bytes], p)),
            )
          }),
        ),
      )
      refresh()
    }),
)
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
  if (!entries.length) throw Error('HTML 또는 MD 파일을 포함하세요.')
  const b = modal('가져오기 확인')
  const first = entries.find((p) => /^index\.html?$/i.test(p)) || entries[0]
  const name = field(
    '문서 제목',
    files[0]?.webkitRelativePath?.split('/')[0] ||
      first
        .split('/')
        .pop()
        .replace(/\.[^.]+$/, ''),
  )
  const select = el('select')
  for (const p of entries) select.add(new Option(p, p, false, p === first))
  const summary = el('details'),
    names = el('pre', [...map.keys()].join('\n'))
  summary.append(el('summary', map.size + '개 파일 · 목록 확인'), names)
  b.append(
    el('label', '시작 파일'),
    select,
    summary,
    el(
      'p',
      '모든 팀원이 첨부 파일을 볼 수 있습니다. 비밀 키와 개인정보는 제외하세요.',
    ),
    btn(
      '가져오기',
      'upload',
      () => publish(name.value, select.value, map),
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
      throw Error('128 MiB 한도를 초과했습니다.')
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
async function publish(name, entry, map) {
  if (busy) return
  busy = true
  $('#desk').inert = true
  let result
  try {
    result = await api('docs', 'POST', {
      title: name,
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
  await open(result.id)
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
async function get(path) {
  if (pending.has(path)) return pending.get(path)
  const r = await fetch(doc.base + encode(path) + '?raw')
  if (!r.ok) throw Error('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.')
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
  if (p === null) return /^https?:\/\//i.test(src) ? src : ''
  if (pending.has(p)) {
    if (!urls.has(p)) urls.set(p, URL.createObjectURL(pending.get(p)))
    return urls.get(p)
  }
  return doc.base + encode(p)
}
function unique(name) {
  const prefix = directory(doc.entry) + 'media/'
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
    a.append(
      btn(
        mode === 'source' ? '화면 편집' : '원문',
        mode === 'source' ? 'type' : 'code-xml',
        () => switchMode(mode === 'source' ? 'visual' : 'source'),
        'mode',
      ),
    )
    a.append(
      btn('취소', 'x', () => (doc.id ? open(doc.id, false) : home()), '', true),
    )
  } else if (mine)
    a.append(btn(doc.share ? '공개 중' : '공유', 'share-2', sharing, 'share'))
  a.append(btn('파일 및 내보내기', 'ellipsis', manage, '', true))
  if (mine)
    a.append(
      reading
        ? btn('편집', 'pencil', () => switchMode('visual'), 'primary')
        : btn('저장', 'save', save, 'primary'),
    )
  refresh()
}
async function open(id, push = true) {
  if (!leave()) return
  const key = ++seq
  const data = await api((publicView ? 'public/' : 'docs/') + id)
  if (key !== seq) return
  clear()
  if (push && !publicView) history.pushState({}, '', '/d/' + id)
  await display(data, false)
}
async function display(data, edit) {
  doc = data
  selected = doc.entry
  document.title = doc.title + ' · Folio'
  $('#library').hidden = true
  $('#document').hidden = false
  $('#trail').textContent = publicView
    ? 'Folio   /   공유 문서'
    : '/   ' + (doc.kind === 'html' ? 'HTML' : 'Markdown')
  title.value = doc.title
  if (doc.id) markClean()
  else $('#meta').textContent = '새 문서 · 저장하면 팀에 표시됩니다.'
  await render(edit ? 'visual' : 'view')
  window.scrollTo(0, 0)
}
let initial, visualLoaded
function cleanVisual(d) {
  const node = d.documentElement.cloneNode(true)
  node.querySelector('base[data-folio]')?.remove()
  if (doc.id)
    for (const attr of ['src', 'href', 'poster']) {
      for (const asset of node.querySelectorAll('[' + attr + ']')) {
        const value = asset.getAttribute(attr)
        if (value.startsWith(doc.base))
          asset.setAttribute(attr, '/' + value.slice(doc.base.length))
      }
    }
  return node
}
function capture() {
  let text
  if (mode === 'view' || !selected || (mode === 'source' && source.hidden))
    return
  if (mode === 'source') text = source.value
  else if (editor) text = editor.getMarkdown()
  else if (visualLoaded) {
    const node = cleanVisual(visual.contentDocument)
    text =
      (visual.contentDocument.doctype
        ? new XMLSerializer().serializeToString(
            visual.contentDocument.doctype,
          ) + '\n'
        : '') + node.outerHTML
  }
  if (text != null && text !== initial) {
    put(selected, new Blob([text]))
    initial = text
  }
}
async function switchMode(next, p = doc.entry) {
  capture()
  selected = p
  await render(next)
}
async function render(next) {
  reset()
  mode = next
  visualLoaded = false
  initial = null
  const read = mode === 'view'
  const website = doc.kind === 'html'
  title.readOnly = read
  surface.hidden = mode === 'source' || website
  source.hidden = true
  $('#actions').replaceChildren()
  visual.hidden = mode !== 'visual' || !website
  preview.hidden = !read || !website
  $('#document').classList.toggle('site', website || mode === 'source')
  const tools = $('#tools')
  if (read && website) {
    preview.src = doc.base + encode(doc.entry)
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
      const base = location.origin + doc.base + encode(selected)
      const parsed = new DOMParser().parseFromString(text, 'text/html')
      const ref = el('base')
      ref.dataset.folio = ''
      ref.href = base
      if (!parsed.querySelector('base')) parsed.head.prepend(ref)
      if (doc.id)
        for (const attr of ['src', 'href', 'poster']) {
          for (const asset of parsed.querySelectorAll('[' + attr + ']')) {
            const value = asset.getAttribute(attr)
            if (/^\/(?!\/)/.test(value))
              asset.setAttribute(attr, doc.base + value.slice(1))
          }
        }
      visual.onload = () => {
        const d = visual.contentDocument
        if (!d || !d.body || d.URL !== 'about:srcdoc') return
        d.designMode = 'on'
        d.addEventListener('input', dirty)
        visualLoaded = true
        const node = cleanVisual(d)
        initial =
          (d.doctype
            ? new XMLSerializer().serializeToString(d.doctype) + '\n'
            : '') + node.outerHTML
      }
      visual.srcdoc =
        (parsed.doctype
          ? new XMLSerializer().serializeToString(parsed.doctype)
          : '') + parsed.documentElement.outerHTML
      for (const [cmd, label] of [
        ['bold', '굵게'],
        ['italic', '기울임'],
      ])
        tools.append(
          btn(
            label,
            cmd,
            () => {
              visual.contentWindow.focus()
              visual.contentDocument.execCommand(cmd)
            },
            'plain',
            true,
          ),
        )
      tools.append(el('small', '편집 중에는 스크립트가 멈춥니다.'))
    } else {
      editor = markdown(
        {
          put,
          get,
          path,
          url,
          unique,
          dirty,
          relative: (p) => encode(p.slice(directory(doc.entry).length)),
          redraw: () => switchMode('visual'),
        },
        text,
        !read,
      )
      initial = editor.getMarkdown()
      if (!read) {
        tools.append(el('small', '/ 블록 추가'))
        editor.commands.focus('end')
      }
    }
  }
  actions()
}
title.oninput = source.oninput = dirty
async function save() {
  if (busy || mode === 'view' || (mode === 'source' && source.hidden)) return
  capture()
  if (!doc.id) {
    await publish(title.value, doc.entry, pending)
    toast('저장했습니다.')
    return
  }
  const id = doc.id
  busy = true
  $('#desk').inert = true
  try {
    await api('docs/' + id, 'PUT', {
      title: title.value,
      revision: doc.revision,
      files: await pack(pending),
      remove: [...removed],
    })
    changed = false
  } finally {
    busy = false
    $('#desk').inert = false
  }
  await open(id, false)
  await reloadList()
  toast('저장했습니다.')
}
function sharing() {
  const b = modal('링크 공유')
  b.append(
    el(
      'p',
      doc.share
        ? '이 링크를 가진 누구나 문서와 첨부 파일, 이후 수정 내용까지 볼 수 있습니다.'
        : '현재 팀원만 볼 수 있습니다. 링크를 공개하면 모든 첨부 파일과 이후 수정 내용도 공개됩니다.',
    ),
  )
  if (doc.share) {
    const link = field('공개 링크', location.origin + '/s/' + doc.share)
    link.readOnly = true
    b.append(
      btn('링크 복사', 'link', async () => {
        link.select()
        if (navigator.clipboard) await navigator.clipboard.writeText(link.value)
        else document.execCommand('copy')
        toast('복사했습니다.')
      }),
    )
  }
  b.append(
    btn(
      doc.share ? '공유 해제' : '공개 링크 만들기',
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
async function exportAll() {
  capture()
  const data = Object.create(null)
  for (const p of paths())
    data[p] = new Uint8Array(await (await get(p)).arrayBuffer())
  download(
    title.value + '.zip',
    new Blob([zipSync(data, { level: 0 })], { type: 'application/zip' }),
  )
}
function manage() {
  capture()
  const edit = mode !== 'view'
  const b = modal('문서 파일')
  b.append(btn('전체 ZIP 내보내기', 'download', exportAll, 'primary'))
  if (edit) {
    const add = (files) => {
      const map = collect(files)
      if (
        [...map.keys()].some((p) => paths().includes(p)) &&
        !confirm('같은 경로의 파일을 덮어쓸까요?')
      )
        return
      map.forEach((f, p) => put(p, f))
      render(mode).catch((e) => toast(e.message))
      manage()
    }
    b.append(
      btn('파일 추가', 'plus', () => pick({ multiple: true }, add)),
      btn('폴더 추가', 'folder-open', () =>
        pick({ folder: true, multiple: true }, add),
      ),
    )
  }
  const list = el('div', null, 'filelist')
  for (const p of paths()) {
    const row = el('div', null, 'row')
    row.append(
      el('span', p),
      btn(
        '다운로드',
        'download',
        async () => download(p.split('/').pop(), await get(p)),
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
          '원문 수정',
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
          '파일 삭제',
          'trash-2',
          async () => {
            if (!confirm(p + ' 삭제할까요?')) return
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
    list.append(row)
  }
  b.append(list)
  if (!edit && me.name === doc.owner)
    b.append(
      btn(
        '문서 삭제',
        'trash-2',
        async () => {
          if (!confirm('문서와 모든 첨부 파일을 영구 삭제할까요?')) return
          await api('docs/' + doc.id, 'DELETE', { revision: doc.revision })
          close()
          await home()
        },
        'danger',
      ),
    )
  refresh()
}
window.addEventListener('beforeunload', (e) => {
  if (changed) {
    e.preventDefault()
    e.returnValue = true
  }
})
window.onpopstate = guard(async () => {
  if (changed && !leave()) {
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
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#slash')) $('#slash').hidden = true
})
document.addEventListener(
  'keydown',
  guard(async (e) => {
    if (publicView || !me || $('#modal').open || !(e.metaKey || e.ctrlKey))
      return
    if (e.key === 's' && doc) {
      e.preventDefault()
      await save()
    }
    if (e.key === 'k') {
      e.preventDefault()
      await home()
      $('#finder input').focus()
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
    $('#who').textContent = me.name
    $('#avatar').textContent = me.name[0].toUpperCase()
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
