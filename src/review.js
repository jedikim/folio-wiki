import { anchorOffset, occurrence } from '../anchors.mjs'
import { mentionMenu } from './inbox'
import { person, mention } from './identity'
import { diffLines } from 'diff'
import { $, el, btn, guard, refresh, toast, modal } from './ui'
import { t, lang } from './i18n'
import './review.css'

const date = (ms) =>
  new Date(ms).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })
const excerpt = (s) => (s.length > 90 ? s.slice(0, 89) + '…' : s)
const row = (...children) => {
  const r = el('div', null, 'review-row')
  r.append(...children)
  return r
}
function captureQuote(root) {
  const selection = window.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return
  const quote = range.toString()
  if (!quote.trim()) return
  const part = document.createRange()
  part.selectNodeContents(root)
  part.setEnd(range.startContainer, range.startOffset)
  const offset = part.toString().length
  const content = root.textContent
  const end = offset + quote.length
  return {
    rect: range.getBoundingClientRect(),
    anchor: {
      quote,
      offset,
      ...occurrence(content, quote, offset),
      before: content.slice(Math.max(0, offset - 48), offset),
      after: content.slice(end, end + 48),
    },
  }
}
// Use surrounding text to disambiguate repeated passages. Never move a note
// to an arbitrary occurrence if a paragraph was removed or split.
function locate(root, anchor, sameVersion) {
  if (!anchor) return
  const { quote } = anchor
  const start = anchorOffset(root.textContent, anchor, sameVersion)
  if (start < 0) return
  const range = document.createRange()
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0,
    node
  while ((node = nodes.nextNode())) {
    const end = pos + node.length
    if (pos <= start && start < end) range.setStart(node, start - pos)
    if (start + quote.length <= end) {
      range.setEnd(node, start + quote.length - pos)
      return range
    }
    pos = end
  }
}
function comparison(host, old, now) {
  const manifest = (file) => new Map(file.files.map((f) => [f.path, f.digest]))
  const a = manifest(old),
    b = manifest(now)
  const fileChanges = []
  for (const path of new Set([...a.keys(), ...b.keys()])) {
    if (
      a.get(path) === b.get(path) ||
      (path === now.entry && path === old.entry)
    )
      continue
    fileChanges.push((!a.has(path) ? '+ ' : !b.has(path) ? '− ' : '~ ') + path)
  }
  if (old.title !== now.title)
    host.append(el('p', old.title + ' → ' + now.title, 'review-title-change'))
  if (fileChanges.length) {
    const details = el('details')
    details.append(
      el('summary', t('파일 변경') + ' · ' + fileChanges.length),
      el('pre', fileChanges.join('\n'), 'review-code'),
    )
    host.append(details)
  }
  if (old.text == null || now.text == null) {
    host.append(el('p', t('1 MiB보다 큰 원문은 미리보기를 생략합니다.')))
    return
  }
  if (old.revision === now.revision) {
    host.append(el('pre', now.text, 'review-code'))
    return
  }
  const details = el('details')
  details.append(
    el('summary', t('이 버전의 원문')),
    el('pre', old.text, 'review-code'),
  )
  host.append(details)
  if (old.text === now.text) {
    host.append(el('small', t('본문 변경 없음')))
    return
  }
  const changes = diffLines(old.text, now.text, {
    maxEditLength: 1500,
    timeout: 160,
  })
  if (!changes || changes.length > 1200) {
    host.append(el('small', t('변경이 많아 원문만 표시합니다.')))
    return
  }
  host.append(
    el('strong', t('변경 비교') + '  v' + old.revision + ' → v' + now.revision),
  )
  const pre = el('pre', null, 'review-code review-diff')
  for (const part of changes) {
    const prefix = part.added ? '+ ' : part.removed ? '− ' : '  '
    const lines = part.value.replace(/\n$/, '').split('\n')
    if (!part.added && !part.removed && lines.length > 9)
      lines.splice(3, lines.length - 6, '…')
    const block = el(
      'span',
      lines.map((l) => prefix + l).join('\n'),
      part.added ? 'added' : part.removed ? 'removed' : 'same',
    )
    pre.append(block)
  }
  host.append(pre)
}
export function reviewPage({ doc, me, api, root, reopen }) {
  const mine = me.name === doc.owner
  const base = 'review/' + doc.id + '/'
  const panel = el('aside', null, 'review-panel')
  const rail = el('div', null, 'review-list')
  const heading = el('h2')
  const tabs = el('div', null, 'review-tabs')
  const compose = el('div', null, 'review-compose')
  const context = el('div', null, 'review-context')
  const textarea = el('textarea')
  const submit = btn(t('등록'), 'send', post, 'primary')
  const add = btn(
    t('댓글 달기'),
    'message-square-plus',
    () => start({ action: 'add', anchor: current?.anchor }),
    'quote-action',
  )
  const toggle = btn(
    t('댓글'),
    'message-square',
    () => show('comments'),
    'review-comments',
  )
  const count = el('span', null, 'review-count')
  const history = btn(
    t('버전 기록'),
    'history',
    () => show('versions'),
    'review-history',
  )
  const close = btn(t('닫기'), 'x', () => show(''), 'plain', true)
  const badge = el('div', null, 'review-meta')
  const ranges = new Map()
  const resolved = new Map()
  const abort = new AbortController()
  let mode = '',
    current,
    draft = { action: 'add' },
    items = [],
    done = false,
    dead = false,
    serial = 0,
    fetchNo = 0
  const label = () => (done ? t('해결됨') : t('미해결'))
  const address = base + 'comments'
  const listeners = { signal: abort.signal }
  toggle.append(count)
  add.hidden = panel.hidden = true
  const annotated = btn(
    t('주석 포함 원문'),
    'code-xml',
    async () => {
      const data = await api(base + 'source')
      if (dead) return
      const box = modal(t('주석 포함 원문'))
      $('#modal').classList.add('cc-view')
      box.append(
        el(
          'small',
          t('팀 전용 · 다운로드와 공개 링크에는 댓글이 포함되지 않습니다.'),
        ),
        el('pre', data.source, 'review-code cc-source'),
      )
    },
    'plain',
  )
  panel.append(row(heading, annotated, close), tabs, rail, compose)
  textarea.maxLength = 4000
  textarea.rows = 3
  textarea.placeholder = t('팀원에게 댓글 남기기')
  textarea.setAttribute('aria-label', t('댓글 내용'))
  textarea.onkeydown = (e) => {
    if (!e.isComposing && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      submit.click()
    }
  }
  compose.append(context, textarea, row(badge, submit))
  mentionMenu(textarea, api, abort.signal)
  textarea.placeholder = t('댓글 작성 · @아이디로 멘션')
  $('#app').append(panel, add)
  if (mine) $('#relations').prepend(history)
  $('#relations').prepend(toggle)
  function selection() {
    current = captureQuote(root)
    add.hidden = !current
    if (!current) return
    const { rect } = current
    add.style.left =
      Math.max(6, Math.min(innerWidth - 135, rect.left + rect.width / 2 - 48)) +
      'px'
    add.style.top = (rect.top < 118 ? rect.bottom + 6 : rect.top - 48) + 'px'
    add.hidden = rect.bottom < 67 || rect.top > innerHeight
  }
  document.addEventListener('selectionchange', selection, listeners)
  window.addEventListener(
    'scroll',
    () => {
      if (current) selection()
    },
    listeners,
  )
  window.addEventListener('resize', selection, listeners)
  add.onmousedown = (e) => e.preventDefault()
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && mode && !$('#modal').open) show('')
      if (
        (e.metaKey || e.ctrlKey) &&
        e.altKey &&
        e.key.toLowerCase() === 'm' &&
        current
      ) {
        e.preventDefault()
        add.click()
      }
    },
    listeners,
  )
  root.addEventListener(
    'click',
    (e) => {
      if (!getSelection()?.isCollapsed || e.target.closest('a,button')) return
      for (const [id, range] of ranges) {
        if (
          [...range.getClientRects()].some(
            (r) =>
              e.clientX >= r.left &&
              e.clientX <= r.right &&
              e.clientY >= r.top &&
              e.clientY <= r.bottom,
          )
        ) {
          if (mode !== 'comments') show('comments')
          done = false
          draw()
          rail
            .querySelector('[data-thread="' + id + '"]')
            ?.scrollIntoView({ block: 'nearest' })
          return
        }
      }
    },
    listeners,
  )
  function start(next) {
    if (next.anchor?.quote.length > 1000)
      return toast(t('선택한 문장은 1,000자까지 가능합니다.'))
    if (textarea.value.trim() && !confirm(t('작성 중인 댓글을 버릴까요?')))
      return
    if (mode !== 'comments') show('comments')
    if (next.action === 'add' && done) {
      done = false
      draw()
    }
    draft = next
    getSelection()?.removeAllRanges()
    add.hidden = true
    textarea.value =
      next.action === 'edit'
        ? items.find((i) => i.id === next.id)?.message || ''
        : ''
    setContext()
    textarea.focus()
  }
  function setContext() {
    context.replaceChildren()
    badge.textContent = t('팀 전용')
    const ref = items.find((i) => i.id === draft.id)
    const text =
      draft.anchor?.quote ||
      (ref &&
        (draft.action === 'edit' ? t('댓글 수정') : t('답글')) +
          ' · ' +
          excerpt(ref.message))
    if (text)
      context.append(
        row(
          el('span', excerpt(text)),
          btn(t('취소'), 'x', () => start({ action: 'add' }), 'plain', true),
        ),
      )
    context.hidden = !text
    compose.hidden = done && draft.action !== 'edit'
    refresh()
  }
  async function post() {
    const message = textarea.value.trim()
    if (!message) {
      textarea.focus()
      return
    }
    submit.disabled = textarea.disabled = true
    try {
      const body = { ...draft, message }
      if (draft.action === 'add') body.revision = doc.revision
      await send(body)
      if (dead) return
      textarea.value = ''
      draft = { action: 'add' }
      setContext()
      if (body.action === 'add') rail.scrollTop = rail.scrollHeight
      else if (body.action === 'reply')
        rail
          .querySelector('[data-comment="' + body.id + '"]')
          ?.scrollIntoView({ block: 'nearest' })
    } finally {
      submit.disabled = textarea.disabled = false
    }
  }
  async function send(body) {
    const data = await api(address, 'POST', body)
    fetchNo++
    update(data)
  }
  function jump(id) {
    const range = ranges.get(id) ?? resolved.get(id)
    if (!range) return
    if (innerWidth <= 1100) show('')
    range.startContainer.parentElement.scrollIntoView({
      behavior: 'instant',
      block: 'center',
    })
    const rect = range.getBoundingClientRect()
    if (rect.top < 80 || rect.bottom > innerHeight)
      window.scrollBy(0, rect.top - innerHeight / 3)
    if (CSS.highlights && window.Highlight)
      CSS.highlights.set('wikicrew-active', new Highlight(range))
    else {
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    }
  }
  function note(i) {
    const card = el('div', null, 'review-note')
    const line = row(
      el('strong', person(i.author, i.authorDisplayName)),
      el('small', date(i.created) + (i.edited ? ' · ' + t('수정됨') : '')),
    )
    if (i.author === me.name && i.message) {
      line.append(
        btn(
          t('댓글 수정'),
          'pencil',
          () => start({ action: 'edit', id: i.id }),
          'plain',
          true,
        ),
        btn(
          t('댓글 삭제'),
          'trash-2',
          async () => {
            if (confirm(t('내 댓글을 삭제할까요?')))
              await send({ action: 'delete', id: i.id })
          },
          'plain',
          true,
        ),
      )
    }
    const text = el('p')
    let last = 0
    for (const m of i.message.matchAll(
      /(?:^|[^a-zA-Z0-9_@.+-])@([a-zA-Z0-9_-]{1,32})(?![a-zA-Z0-9_-])/g,
    )) {
      if (!i.mentions?.includes(m[1])) continue
      const index = m.index + m[0].indexOf('@')
      text.append(
        i.message.slice(last, index),
        el('mark', mention(m[1], i.mentionNames?.[m[1]]), 'mention'),
      )
      last = index + m[1].length + 1
    }
    text.append(i.message ? i.message.slice(last) : t('삭제된 댓글입니다.'))
    card.dataset.comment = i.id
    card.append(line, text)
    if (i.parent && !done) {
      card.append(
        btn(
          t('답글'),
          'reply',
          () => start({ action: 'reply', id: i.id }),
          'plain reply-child',
        ),
      )
    }
    return card
  }
  function draw() {
    if (mode !== 'comments') return
    const top = rail.scrollTop
    rail.replaceChildren()
    tabs.replaceChildren()
    for (const state of [false, true]) {
      const b = btn(
        state ? t('해결됨') : t('미해결'),
        null,
        () => {
          if (done !== state) {
            done = state
            draw()
          }
        },
        'plain',
      )
      b.setAttribute('aria-pressed', String(state === done))
      tabs.append(b)
    }
    const children = new Map()
    for (const i of items)
      if (i.parent) {
        if (!children.has(i.parent)) children.set(i.parent, [])
        children.get(i.parent).push(i)
      }
    for (const i of items) {
      if (i.parent || !!i.resolved !== done) continue
      const thread = el('article', null, 'review-thread')
      thread.dataset.thread = i.id
      if (i.anchor) {
        const quote = btn(
          excerpt(i.anchor.quote),
          null,
          () => jump(i.id),
          'review-quote',
        )
        quote.disabled = !(ranges.has(i.id) || resolved.has(i.id))
        thread.append(quote)
        if (quote.disabled)
          thread.append(el('small', t('원문 위치를 찾을 수 없습니다.')))
      }
      thread.append(note(i))
      function replies(parent, depth) {
        for (const child of children.get(parent.id) || []) {
          const item = note(child)
          item.style.marginLeft = Math.min(4, depth - 1) * 12 + 'px'
          if (depth > 1)
            item.prepend(
              el(
                'small',
                '↳ ' + person(parent.author, parent.authorDisplayName),
                'reply-to',
              ),
            )
          thread.append(item)
          replies(child, depth + 1)
        }
      }
      const buttons = row()
      if (!done)
        buttons.append(
          btn(
            t('답글'),
            'reply',
            () => start({ action: 'reply', id: i.id }),
            'plain',
          ),
        )
      else
        buttons.append(
          el(
            'small',
            person(i.resolved, i.resolvedDisplayName) + ' · ' + label(),
          ),
        )
      if (mine || me.name === i.author)
        buttons.append(
          btn(
            done ? t('다시 열기') : t('해결'),
            'check',
            async () => {
              await send({ action: 'resolve', id: i.id, done: !done })
            },
            'plain',
          ),
        )
      thread.append(buttons)
      replies(i, 1)
      rail.append(thread)
    }
    if (!rail.childElementCount)
      rail.append(
        el(
          'p',
          done
            ? t('해결된 댓글이 없습니다.')
            : t('문서 전체에 댓글을 남기거나 본문에서 문장을 선택하세요.'),
          'review-empty',
        ),
      )
    rail.scrollTop = top
    setContext()
  }
  function update(data) {
    if (dead) return
    items = data
    ranges.clear()
    resolved.clear()
    let total = 0
    for (const i of items)
      if (!i.parent) {
        const range = locate(root, i.anchor, doc.revision === i.revision)
        if (i.resolved && range) resolved.set(i.id, range)
        if (!i.resolved) {
          total++
          if (range) ranges.set(i.id, range)
        }
      }
    count.textContent = total || ''
    if (CSS.highlights && window.Highlight) {
      CSS.highlights.delete('wikicrew-active')
      CSS.highlights.set('wikicrew-comments', new Highlight(...ranges.values()))
    }
    draw()
  }
  async function load() {
    const key = ++fetchNo
    const data = await api(address)
    if (key === fetchNo && JSON.stringify(items) !== JSON.stringify(data))
      update(data)
  }
  async function versions(key) {
    const url = base + 'versions'
    const list = await api(url)
    if (dead || key !== serial) return
    rail.replaceChildren()
    let currentPreview, expanded
    for (const item of list) {
      const section = el('section', null, 'review-version')
      const id = item.revision
      const source = {
        baseline: t('기존 문서'),
        restore: t('복원') + ' v' + item.restored,
        web: 'Web',
        mcp: 'MCP',
      }[item.source]
      const content = el('div', null, 'review-detail')
      const button = btn(
        'v' + id + ' · ' + date(item.modified),
        'chevron-right',
        async () => {
          if (expanded === section) {
            expanded = null
            section.classList.remove('expanded')
            return
          }
          expanded?.classList.remove('expanded')
          expanded = section
          section.classList.add('expanded')
          if (content.childElementCount) return
          const get = (rev) => api(url + '/' + rev)
          const head = (currentPreview ??= await get(list[0].revision))
          const previous = item === list[0] ? head : await get(id)
          if (dead || key !== serial || content.childElementCount) return
          comparison(content, previous, head)
          if (item !== list[0])
            content.append(
              btn(
                t('이 버전으로 복원'),
                'history',
                async () => {
                  const prompt =
                    t(
                      '제목, 본문, 첨부 파일을 이 버전으로 복원해 새 버전을 만듭니다. 댓글은 유지됩니다.',
                    ) +
                    (doc.share
                      ? '\n' +
                        t('공개 링크에서도 복원한 파일을 볼 수 있습니다.')
                      : '')
                  if (!confirm(prompt)) return
                  await api(url + '/' + id, 'POST', {
                    action: 'restore',
                    revision: doc.revision,
                  })
                  if (!dead) await reopen()
                  toast(t('새 버전으로 복원했습니다.'))
                },
                'primary',
              ),
            )
          refresh()
        },
        'plain',
      )
      if (item === list[0]) button.append(el('small', t('현재 버전')))
      section.append(
        button,
        el(
          'small',
          person(item.author, item.authorDisplayName) +
            ' · ' +
            source +
            ' · ' +
            item.title,
        ),
        content,
      )
      rail.append(section)
    }
    refresh()
  }
  function show(next) {
    CSS.highlights?.delete('wikicrew-active')
    mode = next === mode ? '' : next
    const key = ++serial
    panel.hidden = !mode
    panel.classList.toggle('show-history', mode === 'versions')
    $('#desk').classList.toggle('review-open', !!mode)
    toggle.setAttribute('aria-expanded', String(mode === 'comments'))
    history.setAttribute('aria-expanded', String(mode === 'versions'))
    if (!mode) return
    heading.textContent = mode === 'comments' ? t('댓글') : t('버전 기록')
    panel.setAttribute('aria-label', heading.textContent)
    rail.replaceChildren()
    annotated.hidden = tabs.hidden = compose.hidden = mode !== 'comments'
    if (mode === 'comments') {
      draw()
      guard(load)()
    } else guard(versions)(key)
  }
  let ticks = 0
  const poll = setInterval(() => {
    if (!document.hidden && (mode === 'comments' || ++ticks % 3 === 0))
      load().catch(() => {})
  }, 4000)
  guard(load)()
  async function focusComment(id) {
    if (mode !== 'comments') show('comments')
    await load()
    if (dead) return false
    let item = items.find((i) => i.id === id)
    if (!item) {
      toast(t('삭제된 댓글입니다.'))
      return true
    }
    while (item.parent) item = items.find((i) => i.id === item.parent)
    done = !!item.resolved
    draw()
    if (innerWidth > 1100) jump(item.id)
    const card = rail.querySelector('[data-comment="' + id + '"]')
    card?.classList.add('current-note')
    card?.scrollIntoView({ block: 'nearest' })
    return true
  }
  const dispose = () => {
    dead = true
    abort.abort()
    panel.remove()
    add.remove()
    clearInterval(poll)
    $('#desk').classList.remove('review-open')
    CSS.highlights?.delete('wikicrew-comments')
    CSS.highlights?.delete('wikicrew-active')
  }
  dispose.focusComment = focusComment
  return dispose
}
