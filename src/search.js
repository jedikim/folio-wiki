import { isPDF, openPDF } from './pdf'
import { textRange, showRange } from './text-range'
import { $, el, btn, icon, refresh, modal, close, guard } from './ui'
import { t } from './i18n'
import { fold, parseTags, byTag, matchesTags } from '../search.mjs'

export function tagBar(doc, me, search, save) {
  const bar = $('#tagBar')
  bar.replaceChildren()
  if (doc.vault) {
    const lock = icon('lock-keyhole')
    lock.setAttribute('aria-label', t('암호화 문서'))
    bar.append(lock)
  }
  for (const tag of doc.tags ?? [])
    bar.append(btn('#' + tag, null, () => search(tag), 'tag'))
  if (doc.owner !== me.name || doc.kind === 'board') return
  function edit() {
    const body = modal(
      doc.visibility === 'private' ? t('태그 편집') : t('공개 태그 편집'),
    )
    const input = el('input')
    input.value = (doc.tags ?? []).map((tag) => '#' + tag).join(' ')
    input.placeholder = t('#기획 #회의')
    input.setAttribute(
      'aria-label',
      doc.visibility === 'private' ? t('태그') : t('공개 태그'),
    )
    const preview = el('div', null, 'tags')
    const submit = btn(
      t('저장'),
      'check',
      async () => {
        const tags = parseTags(input.value)
        if (
          tags.length > 20 ||
          tags.some((tag) => tag.length > 40 || /\p{C}/u.test(tag))
        )
          throw Error(t('태그는 40자 이내로 최대 20개까지 입력하세요.'))
        await save(tags)
      },
      'primary',
    )
    function show() {
      preview.replaceChildren()
      for (const tag of parseTags(input.value))
        preview.append(
          btn(
            '#' + tag,
            'x',
            () => {
              input.value = parseTags(input.value)
                .filter((v) => v !== tag)
                .map((v) => '#' + v)
                .join(' ')
              show()
            },
            'tag',
          ),
        )
      refresh()
    }
    input.oninput = show
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit.click()
    }
    body.append(
      el(
        'p',
        doc.visibility === 'private'
          ? t('팀 공개로 바꾸면 제목과 태그도 팀에 표시됩니다.')
          : t(
              '띄어쓰기나 쉼표로 구분하세요. 암호화 문서도 태그는 모든 팀원에게 표시됩니다.',
            ),
      ),
      input,
      preview,
      submit,
    )
    show()
    input.focus()
  }
  bar.append(
    btn(
      t(doc.tags?.length ? '태그 편집' : '태그 추가'),
      'tag',
      edit,
      'plain tag-add',
      !!doc.tags?.length,
    ),
  )
  refresh()
}
function mark(text, needle) {
  const span = el('span')
  const at = needle ? fold(text).indexOf(needle) : -1
  if (at < 0) span.textContent = text
  else
    span.append(
      text.slice(0, at),
      el('mark', text.slice(at, at + needle.length)),
      text.slice(at + needle.length),
    )
  return span
}
// Keep page searches separate from the library index and the server. Only
// inspect the visible Markdown blocks or the active editor/HTML file.
function pageMatches(page, html, q) {
  const hits = []
  function scan(target, text) {
    const normalized = fold(text)
    let at = normalized.indexOf(q)
    while (at >= 0 && hits.length < 51) {
      const start = Math.max(0, at - 42)
      const end = at + q.length + 72
      const snippet = el('span')
      snippet.append(
        (start ? '…' : '') + text.slice(start, at),
        el('mark', text.slice(at, at + q.length)),
        text.slice(at + q.length, end) + (end < text.length ? '…' : ''),
      )
      hits.push({ target, at, snippet })
      at = normalized.indexOf(q, at + q.length)
    }
  }
  scan(page.title, page.title.value)
  if (page.root) {
    for (const block of page.root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre')) {
      if (block.closest('[hidden],.object-tools,.embed-preview')) continue
      scan(block, block.textContent)
      if (hits.length > 50) break
    }
  } else if (page.source) scan(page.source, page.source.value)
  else scan(null, html)
  return hits
}
function jumpToMatch(target, at, q) {
  if (!target?.isConnected) return
  if (target.matches('input,textarea')) {
    target.scrollIntoView({ block: 'center' })
    target.focus()
    target.setSelectionRange(at, at + q.length)
    return
  }
  const range = textRange(target, at, q.length)
  if (!range || fold(range.toString()) !== q) return
  showRange(range, 'wikigent-search')
}
export function searchPanel({
  api,
  docs,
  open,
  kindIcon,
  tag,
  currentId,
  download,
  page,
  ask,
}) {
  const box = modal(t('검색'))
  CSS.highlights?.delete('wikigent-search')
  $('#modal').className = 'search-box'
  const tabs = el('div', null, 'row search-scopes')
  tabs.setAttribute('role', 'group')
  tabs.setAttribute('aria-label', t('검색 범위'))
  const input = el('input')
  input.type = 'search'
  input.maxLength = 240
  input.autocomplete = 'off'
  input.setAttribute('aria-label', t('검색어'))
  input.spellcheck = false
  const hint = el('p')
  hint.id = 'search-hint'
  input.setAttribute('aria-describedby', hint.id)
  const chips = el('div', null, 'tags')
  const list = el('div', null, 'search-results')
  const count = el('small')
  count.setAttribute('aria-live', 'polite')
  let timer,
    html,
    seq = 0,
    active = 0,
    scope = tag ? 'tags' : page ? 'local' : 'all'
  const choices = [
    ['all', t('전체 파일')],
    ['tags', t('태그')],
  ]
  if (page) choices.unshift(['local', t('현재 페이지')])
  for (const [id, label] of choices) {
    const button = btn(
      label,
      null,
      () => {
        if (scope === id && (id === 'local' || !byTag(input.value, false)))
          return
        scope = id
        input.value = ''
        update()
        input.focus()
      },
      'plain',
    )
    button.dataset.scope = id
    tabs.append(button)
  }
  tabs.append(btn(t('AI 검색'), null, ask, 'plain ai-launch'))
  const popular = new Map()
  for (const d of docs)
    for (const label of d.tags ?? []) {
      const k = fold(label)
      const item = popular.get(k) ?? { label, n: 0 }
      item.n++
      popular.set(k, item)
    }
  for (const { label, n } of [...popular.values()].sort((a, b) => b.n - a.n)) {
    chips.append(
      btn(
        '#' + label + ' · ' + n,
        null,
        () => {
          scope = 'tags'
          const values =
            byTag(input.value, false) ||
            tabs
              .querySelector('[data-scope=tags]')
              .getAttribute('aria-pressed') === 'true'
              ? parseTags(input.value)
              : []
          const selected = values.filter((v) => fold(v) !== fold(label))
          if (selected.length === values.length) selected.push(label)
          input.value = selected.map((v) => '#' + v).join(' ')
          update()
          input.focus()
        },
        'tag',
      ),
    )
  }
  function select(i) {
    list.children[active]?.classList.remove('chosen')
    active = i
    const row = list.children[active]
    row?.classList.add('chosen')
    row?.scrollIntoView({ block: 'nearest' })
  }
  function update() {
    const id = ++seq
    const q = fold(input.value.trim())
    const local = scope === 'local'
    const tags = !local && byTag(q, scope === 'tags')
    for (const button of tabs.children) {
      const on = button.dataset.scope === (tags ? 'tags' : scope)
      button.setAttribute('aria-pressed', String(on))
      button.classList.toggle('chosen', on)
    }
    clearTimeout(timer)
    active = 0
    list.replaceChildren()
    chips.hidden = local || (!!q && !tags)
    input.placeholder = local
      ? page.root
        ? t('이 페이지의 제목 또는 본문')
        : t('이 페이지의 제목 또는 원문')
      : tags
        ? t('#기획 #회의')
        : t('제목, 파일명, 본문, 작성자, #태그')
    if (local && !hint.firstElementChild) {
      hint.replaceChildren(
        icon(page.encrypted ? 'lock-keyhole-open' : 'file-text'),
        el(
          'span',
          page.encrypted
            ? t(
                '잠금을 푼 이 페이지만 검색합니다. 검색어는 서버로 보내지 않습니다.',
              )
            : t('이 페이지만 검색합니다. 검색어는 서버로 보내지 않습니다.'),
        ),
      )
      refresh()
    } else if (!local)
      hint.textContent = tags
        ? t('입력한 태그가 모두 있는 문서를 찾습니다.')
        : t(
            '검색어를 서버로 보냅니다. 암호화 문서는 잠금을 풀어도 본문과 파일명을 검색하지 않습니다.',
          )
    count.textContent = q ? t('검색 중…') : ''
    if (!q && !tags) return
    timer = setTimeout(
      guard(async () => {
        if (local) {
          if (!page.root && !page.source) html ??= await page.readHTML()
          if (id !== seq || !list.isConnected) return
          const matches = pageMatches(page, html, q)
          count.textContent = matches.length
            ? t('일치 항목') +
              ' ' +
              (matches.length > 50 ? '50+' : matches.length)
            : t('검색 결과가 없습니다')
          for (const { target, at, snippet } of matches.slice(0, 50)) {
            const row = btn(
              snippet.textContent,
              'search',
              () => {
                close()
                jumpToMatch(target, at, q)
              },
              'plain result',
              true,
            )
            const content = el('div')
            content.append(
              el(
                'div',
                target === page.title ? t('제목') : page.path,
                'result-path',
              ),
              snippet,
            )
            row.append(content)
            list.append(row)
          }
          list.firstElementChild?.classList.add('chosen')
          refresh()
          return
        }
        const terms = tags && parseTags(q)
        const results = tags
          ? docs.filter((d) => matchesTags(d, terms))
          : await api('find', 'POST', { query: q, details: true })
        if (id !== seq || !list.isConnected) return
        count.textContent = results.length
          ? t('문서  ') + results.length
          : t('검색 결과가 없습니다')
        for (const item of results) {
          const row = btn(
            item.title,
            kindIcon(item),
            async () => {
              close()
              if (item.id === currentId) return
              await open(item.id)
            },
            'plain result',
            true,
          )
          const content = el('div')
          const name = el('strong')
          name.append(mark(item.title, tags ? '' : q))
          content.append(
            name,
            el(
              'div',
              [
                item.ownerDisplayName || item.owner,
                ...(item.tags ?? []).map((x) => '#' + x),
              ].join(' · '),
              'result-meta',
            ),
          )
          for (const hit of item.kind === 'sealed' ? [] : (item.hits ?? [])) {
            const path = el('div', null, 'result-path')
            if (hit.analysis) path.append('Gemini · ')
            path.append(mark(hit.path, q))
            content.append(path)
            if (hit.snippet) content.append(mark(hit.snippet, q))
          }
          row.append(content)
          list.append(row)
          for (const hit of item.hits ?? []) {
            if (!isPDF(hit.path) || item.kind === 'sealed') continue
            const show = btn(
              t('PDF 열기') + ' · ' + hit.path.split('/').pop(),
              'eye',
              async () => {
                const file = await api('docs/' + item.id)
                if (file.kind === 'sealed' || file.revision !== item.revision)
                  throw Error(
                    t('문서 또는 자료가 변경됐습니다. 다시 열어 주세요.'),
                  )
                const r = await fetch(
                  file.base +
                    hit.path.split('/').map(encodeURIComponent).join('/') +
                    '?raw',
                )
                if (!r.ok) throw Error(t('파일을 찾을 수 없습니다.'))
                const blob = await r.blob()
                if (show.isConnected && $('#modal').open)
                  openPDF(hit.path, blob, download)
              },
              'plain open-hit',
            )
            list.append(show)
          }
        }
        if (results.length) list.children[0].classList.add('chosen')
        refresh()
      }),
      tags ? 0 : 180,
    )
  }
  input.oninput = update
  input.onkeydown = (e) => {
    if (e.isComposing || !list.children.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      list.children[active].click()
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      select(
        (active + (e.key === 'ArrowUp' ? -1 : 1) + list.children.length) %
          list.children.length,
      )
    }
  }
  $('#modal').addEventListener(
    'close',
    () => {
      ++seq
      clearTimeout(timer)
      input.value = ''
      list.replaceChildren()
      html = null
    },
    { once: true },
  )
  box.append(tabs, input, hint, chips, count, list)
  if (tag) input.value = '#' + tag
  update()
  refresh()
  input.focus()
}
