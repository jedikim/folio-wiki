import { $, el, btn, icon, refresh, modal, close, guard } from './ui'
import { t } from './i18n'
import {
  byTitle,
  fold,
  parseTags,
  byTag,
  matchesTags,
  fileHit,
} from '../search.mjs'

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
    const body = modal(t('공개 태그 편집'))
    const input = el('input')
    input.value = (doc.tags ?? []).map((tag) => '#' + tag).join(' ')
    input.placeholder = t('#기획 #회의')
    input.setAttribute('aria-label', t('공개 태그'))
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
        t(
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
export function searchPanel({ api, docs, open, kindIcon, tag, doc, local }) {
  const box = modal(t('전체 파일 검색'))
  $('#modal').className = 'search-box'
  const tabs = el('div', null, 'row')
  const input = el('input')
  input.type = 'search'
  input.maxLength = 240
  input.autocomplete = 'off'
  input.setAttribute('aria-label', t('검색어'))
  input.spellcheck = false
  const hint = el('p')
  const chips = el('div', null, 'tags')
  const list = el('div', null, 'search-results')
  const count = el('small')
  count.setAttribute('aria-live', 'polite')
  let timer,
    seq = 0,
    active = 0,
    scope = tag ? 'tags' : local ? 'local' : 'all'
  const choices = [
    ['all', t('전체 파일')],
    ['tags', t('태그')],
  ]
  if (local) choices.unshift(['local', t('이 기기에서 찾기')])
  for (const [id, label] of choices) {
    const button = btn(
      label,
      null,
      () => {
        if (scope === id && !byTag(input.value, false)) return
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
    const tags = byTag(q, scope === 'tags')
    for (const button of tabs.children) {
      const on = button.dataset.scope === (tags ? 'tags' : scope)
      button.setAttribute('aria-pressed', String(on))
      button.classList.toggle('chosen', on)
    }
    clearTimeout(timer)
    active = 0
    list.replaceChildren()
    chips.hidden = !!q && !tags
    input.placeholder = tags
      ? t('#기획 #회의')
      : t('제목, 파일명, 본문, 작성자, #태그')
    hint.textContent = tags
      ? t('입력한 태그가 모두 있는 문서를 찾습니다.')
      : scope === 'local'
        ? t('제목과 지금 연 암호화 문서의 파일을 기기에서만 검색합니다.')
        : t('검색어를 서버로 보냅니다. 암호화 문서는 제목과 작성자로 찾습니다.')
    count.textContent = q ? t('검색 중…') : ''
    if (!q && !tags) return
    timer = setTimeout(
      guard(async () => {
        let results
        if (tags) {
          const terms = parseTags(q)
          results = docs.filter((d) => matchesTags(d, terms))
        } else if (scope === 'local') {
          const hits = []
          for (const [path, blob] of local) {
            const result = fileHit(
              path,
              new Uint8Array(await blob.arrayBuffer()),
              q,
            )
            if (id !== seq) return
            if (result) hits.push(result)
          }
          results = docs.filter((d) => d.id !== doc.id && byTitle(d, q))
          if (hits.length || byTitle(doc, q))
            results.unshift({ ...doc, kind: 'sealed', hits })
        } else results = await api('find', 'POST', { query: q, details: true })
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
              if (doc && item.id === doc.id) return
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
          for (const hit of item.hits ?? []) {
            const path = el('div', null, 'result-path')
            path.append(mark(hit.path, q))
            content.append(path)
            if (hit.snippet) content.append(mark(hit.snippet, q))
          }
          row.append(content)
          list.append(row)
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
    },
    { once: true },
  )
  box.append(tabs, input, hint, chips, count, list)
  if (tag) input.value = '#' + tag
  update()
  refresh()
  input.focus()
}
