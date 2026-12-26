import { isPDF, openPDF } from './pdf'
import { $, el, btn, modal, refresh, guard, toast, close, pick } from './ui'
import { lang, t } from './i18n'
import { sealKey } from './seal-key'
import { newRecoveryFile, unlockRecoveryFile } from '../ops/recovery-key.mjs'
import { textRange, showRange } from './text-range'

const note = (message) => el('p', message, 'ai-note')
const group = (...children) => {
  const g = el('div', null, 'ai-group')
  g.append(...children)
  return g
}
function panel(label, drop = '') {
  const body = modal(label, drop)
  $('#modal').className = 'ai-panel'
  const frame = el('div', null, 'ai-body')
  body.append(frame)
  return frame
}
function field(label, type = 'text', value = '') {
  const line = el('label', label)
  const input = el(type === 'select' ? 'select' : 'input')
  if (type !== 'select') input.type = type
  input.value = value
  input.autocomplete = type === 'password' ? 'new-password' : 'off'
  input.spellcheck = false
  line.append(input)
  return { line, input }
}
function modelOption(id, index) {
  const name = id
    .split('-')
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ')
    .replace('Flash Lite', 'Flash-Lite')
  const option = new Option(name + (index === 0 ? t(' · 기본') : ''), id)
  option.title = id
  return option
}
function keyBar(state, settings) {
  const select = el('select')
  select.className = 'ai-key'
  select.setAttribute('aria-label', t('사용할 키'))
  const model = el('select')
  model.className = 'ai-model'
  model.setAttribute('aria-label', t('답변 모델'))
  for (const key of state.keys.filter((k) => k.usable))
    select.add(new Option(key.label, key.id))
  state.models.forEach((id, i) => model.add(modelOption(id, i)))
  if (!select.value) select.add(new Option(t('키 없음'), ''))
  const open = btn(t('Gemini 설정'), 'settings-2', settings, 'plain', true)
  const host = group(select, model, open)
  host.classList.add('ai-options')
  return {
    host,
    exists: !!select.value,
    values: () => ({ key: select.value, model: model.value, lang }),
  }
}
function pending(host) {
  const msg = el('p', t('불러오는 중…'))
  host.append(msg)
  return msg
}
export async function aiSettings(api, me, back) {
  const host = panel(t('Gemini 설정'))
  const wait = pending(host)
  const state = await api('ai/settings')
  if (!host.isConnected) return
  wait.remove()
  const reload = () => aiSettings(api, me, back)
  if (back) host.append(btn(t('돌아가기'), 'arrow-left', back, 'plain'))
  host.append(
    note(
      t(
        '내 계정에서만 사용할 키를 등록하세요. 키는 전송 전에 암호화되며 저장 후에는 다시 표시하지 않습니다.',
      ),
    ),
  )
  host.append(
    note(
      t('의미 검색 임베딩') +
        ' · ' +
        state.embedding +
        ' · ' +
        state.dimensions +
        t('차원'),
    ),
  )
  const testModel = field(t('연결 테스트 모델'), 'select')
  state.models.forEach((id, i) => testModel.input.add(modelOption(id, i)))
  if (state.keys.length) host.append(testModel.line)
  for (const k of state.keys) {
    const row = group(el('strong', k.label))
    const test = btn(t('연결 테스트'), 'workflow', async () => {
      test.disabled = true
      try {
        await api('ai/test', 'POST', {
          key: k.id,
          model: testModel.input.value,
          lang,
        })
        if (host.isConnected) toast(t('임베딩과 답변 생성 성공'))
      } finally {
        test.disabled = false
      }
    })
    test.disabled = !k.usable
    row.append(
      test,
      btn(
        t('삭제'),
        'trash-2',
        async () => {
          if (!confirm(t('이 키를 Wikigent에서 제거할까요?'))) return
          await api('ai/remove', 'POST', { id: k.id })
          if (host.isConnected) await reload()
        },
        'plain danger',
        true,
      ),
    )
    host.append(row)
    if (!k.usable) host.append(note(t('Gemini 키를 다시 등록하세요.')))
  }
  const label = field(t('키 이름'), 'text', 'Gemini ' + (state.keys.length + 1))
  label.input.maxLength = 24
  const secret = field('Gemini API Key', 'password')
  secret.input.maxLength = 512
  secret.input.className = 'ai-secret'
  const save = btn(
    t('암호화하여 등록'),
    'lock-keyhole',
    async () => {
      if (!crypto.subtle) throw Error(t('HTTPS 연결이 필요합니다.'))
      if (
        !label.input.value.trim() ||
        !/^[\w.-]{20,512}$/.test(secret.input.value.trim())
      )
        throw Error(t('입력값을 확인해 주세요.'))
      save.disabled = true
      try {
        const sealed = sealKey(
          secret.input.value.trim(),
          me.name,
          state.wrapping,
        )
        secret.input.value = ''
        await api('ai/keys', 'POST', {
          envelope: await sealed,
          label: label.input.value.trim(),
        })
        if (host.isConnected) await reload()
      } finally {
        save.disabled = false
      }
    },
    'primary ai-add-key',
  )
  host.append(
    label.line,
    secret.line,
    save,
    note(
      t(
        '테스트에는 합성 문장만 사용합니다. 키마다 사용 한도와 비용이 다를 수 있습니다.',
      ),
    ),
  )
  refresh()
}

function jump(hit) {
  const root = $('.wikigent-md')
  if (!root) return
  const split = hit.text.split('\n').filter((s) => s.trim().length > 1)
  for (const text of split) {
    const needle = text
      .replace(/^[#>\s*-]+/, '')
      .replace(/[*_`]/g, '')
      .slice(0, 66)
      .trim()
    if (!needle) continue
    for (const block of root.querySelectorAll(
      'p,h1,h2,h3,h4,h5,h6,pre,li,td',
    )) {
      const at = block.textContent.indexOf(needle)
      if (at < 0) continue
      const range = textRange(block, at, needle.length)
      if (range) {
        showRange(range, 'wikigent-search')
        return
      }
    }
  }
}
function location(h) {
  return h.summary
    ? t('요약')
    : [h.location, h.line ? t('{n}행', h.line) : ''].filter(Boolean).join(' · ')
}
const privacy = () =>
  note(
    t(
      '질문과 선택한 자료의 관련 문단을 Google에 전송합니다. 답변은 원본과 대조하세요.',
    ),
  )
export async function askPanel(ctx, docId = null, preset = null) {
  const { api, me, open, download } = ctx
  const host = panel(t('AI 검색 및 질문'))
  const wait = pending(host)
  const [state, library, coverage] = await Promise.all([
    api('ai/settings'),
    api('ai/library'),
    api('ai/coverage'),
  ])
  if (!host.isConnected) return
  wait.remove()
  const back = () => askPanel(ctx, docId, preset)
  const bar = keyBar(state, () => aiSettings(api, me, back))
  host.append(bar.host)
  if (!bar.exists)
    host.append(
      btn(
        t('Gemini 키 등록'),
        'plus',
        () => aiSettings(api, me, back),
        'primary',
      ),
    )
  if (coverage.files.length) {
    const files = coverage.files
    const indexed = files.filter((f) => f.indexed).length
    const watching = files.filter((f) => f.watching).length
    const retrying = files.filter((f) => f.attempts && !f.indexed).length
    const watch = el('details', null, 'ai-select ai-coverage')
    watch.append(
      el(
        'summary',
        t('내 팀 문서 · 분석 ') +
          indexed +
          '/' +
          files.length +
          t(' · 자동 갱신 ') +
          watching +
          (retrying ? t(' · 재시도 ') + retrying : ''),
      ),
    )
    watch.append(
      note(
        t(
          '자동 갱신을 켜면 선택한 Markdown과 HTML의 본문을 Gemini에 전송합니다. 수정한 파일만 다시 분석하며 매일 04:00(한국 시간)에 누락을 확인합니다. 중지해도 기존 분석은 유지됩니다.',
        ),
      ),
    )
    const choices = el('div', null, 'ai-checks')
    const chosen = new Set()
    for (const f of files) {
      const label = el('label')
      const box = el('input')
      box.type = 'checkbox'
      box.onchange = () => (box.checked ? chosen.add(f) : chosen.delete(f))
      const state = f.indexed
        ? t('분석 완료')
        : f.attempts
          ? t('재시도')
          : f.watching
            ? t('대기 중')
            : t('미분석')
      label.append(
        box,
        el(
          'span',
          f.title +
            ' / ' +
            f.path +
            ' · ' +
            state +
            (f.watching ? t(' · 자동 ') + f.refreshModel : ''),
        ),
      )
      choices.append(label)
    }
    async function apply(enabled) {
      const targets = [...chosen]
        .filter((f) => !!f.watching !== enabled)
        .map(({ doc, path, revision }) => ({ doc, path, revision }))
      if (!targets.length) throw Error(t('변경할 파일을 선택하세요.'))
      const message = enabled
        ? t(
            '{n}개 파일의 현재 본문과 이후 수정본을 Gemini에 전송할까요?',
            targets.length,
          )
        : t('{n}개 파일의 자동 갱신을 중지할까요?', targets.length)
      if (!confirm(message)) return
      await api('ai/watch', 'POST', {
        ...bar.values(),
        enabled,
        files: targets,
      })
      await back()
    }
    const start = btn(
      t('자동 갱신 켜기'),
      null,
      () => apply(true),
      'plain ai-watch',
    )
    start.disabled = !bar.exists
    watch.append(
      choices,
      group(
        btn(
          t('전체 선택'),
          null,
          () => {
            for (const box of choices.querySelectorAll('input:not(:checked)'))
              box.click()
          },
          'plain',
        ),
        start,
        btn(t('중지'), null, () => apply(false), 'plain ai-stop'),
        btn(t('새로고침'), null, back, 'plain'),
      ),
    )
    host.append(watch)
  }
  if (!library.length) {
    host.append(
      note(
        t(
          '문서를 열고 ‘자료’에서 본문이나 첨부파일을 분석해 주세요. 저장된 분석만 검색합니다.',
        ),
      ),
    )
    if (ctx.sources)
      host.append(btn(t('자료 열기'), 'folder-open', ctx.sources))
    refresh()
    return
  }
  const retrieval = el('select', null, 'ai-retrieval')
  retrieval.setAttribute('aria-label', t('검색 방식'))
  retrieval.add(new Option(t('하이브리드 검색'), 'hybrid'))
  retrieval.add(new Option(t('의미 검색'), 'semantic'))
  const scope = el('select')
  scope.setAttribute('aria-label', t('검색할 문서'))
  scope.className = 'ai-scope'
  scope.add(new Option(t('분석된 모든 팀 문서'), ''))
  for (const [id, title] of new Map(library.map((s) => [s.doc, s.title])))
    scope.add(new Option(title, id, false, id === docId))
  const details = el('details', null, 'ai-select')
  const list = el('div', null, 'ai-checks')
  const summary = el('summary')
  details.append(summary, list)
  const selected = new Set()
  function update() {
    summary.textContent = t('사용할 자료') + ' · ' + selected.size
  }
  function draw(initial) {
    list.replaceChildren()
    selected.clear()
    for (const s of library.filter(
      (s) => !scope.value || s.doc === scope.value,
    )) {
      const label = el('label')
      const box = el('input')
      box.type = 'checkbox'
      box.checked = !initial || initial.includes(s.id)
      if (box.checked) selected.add(s.id)
      box.onchange = () => {
        if (box.checked) selected.add(s.id)
        else selected.delete(s.id)
        update()
      }
      label.append(box, el('span', s.title + ' / ' + s.path))
      list.append(label)
    }
    update()
  }
  scope.onchange = () => draw(null)
  draw(preset)
  const input = el('textarea')
  input.rows = 3
  input.className = 'ai-question'
  input.maxLength = 1400
  input.setAttribute('aria-label', t('질문'))
  input.placeholder = t(
    '어느 파일에 배포 절차가 있어? 이 자료에서 말하는 복구 방식은 무슨 뜻이야?',
  )
  const results = el('div', null, 'ai-results')
  const status = el('small')
  status.setAttribute('role', 'status')
  let turn = 0
  function reset() {
    turn++
    results.replaceChildren()
    status.textContent = ''
  }
  async function run(mode) {
    if (!input.value.trim() || !selected.size)
      throw Error(t('자료를 선택하고 질문을 입력하세요.'))
    reset()
    const current = turn
    status.textContent = t('관련 문단을 찾고 있습니다…')
    search.disabled = ask.disabled = true
    let res
    try {
      res = await api('ai/query', 'POST', {
        ...bar.values(),
        query: input.value.trim(),
        retrieval: retrieval.value,
        mode,
        ...(scope.value ? { doc: scope.value } : {}),
        // An unfiltered search follows live source changes. An explicit
        // subset stays pinned to exactly the items the reader picked.
        ...(selected.size === list.childElementCount && !preset
          ? {}
          : { sources: [...selected] }),
      })
    } catch (e) {
      status.textContent = e.message
      return
    } finally {
      search.disabled = ask.disabled = !bar.exists
    }
    if (!host.isConnected || current !== turn) return
    status.textContent =
      res.retrieval === 'semantic'
        ? t('의미 검색')
        : res.hybrid
          ? t('키워드 + 의미 검색')
          : t('키워드 검색만 사용했습니다.')
    if (res.warning) results.append(note(t(res.warning)))
    const hits = res.hits
    const cards = hits.map((h, i) => {
      const card = el('details', null, 'ai-hit')
      const name = el('summary')
      name.append(
        el('strong', '[' + (i + 1) + '] ' + h.title),
        el('span', h.path + ' · ' + location(h)),
      )
      const show = btn(
        t('문서 열기'),
        'file-text',
        async () => {
          const meta = await api('docs/' + h.doc)
          if (meta.revision !== h.revision)
            throw Error(t('문서 또는 자료가 변경됐습니다. 다시 열어 주세요.'))
          close()
          if (await open(h.doc))
            if (h.path === meta.entry && meta.kind === 'md' && !h.summary)
              jump(h)
        },
        'plain',
      )
      const get = btn(
        isPDF(h.path) ? t('PDF 열기') : t('다운로드'),
        isPDF(h.path) ? 'eye' : 'download',
        async () => {
          const meta = await api('docs/' + h.doc)
          if (
            meta.revision !== h.revision ||
            meta.kind === 'sealed' ||
            meta.visibility !== 'team'
          )
            throw Error(t('문서 또는 자료가 변경됐습니다. 다시 열어 주세요.'))
          const r = await fetch(
            meta.base +
              h.path.split('/').map(encodeURIComponent).join('/') +
              '?raw',
          )
          if (!r.ok) throw Error(t('파일을 찾을 수 없습니다.'))
          if (isPDF(h.path)) return openPDF(h.path, await r.blob(), download)
          download(h.path.split('/').pop(), await r.blob())
        },
        'plain',
      )
      card.append(name, el('div', h.text, 'ai-excerpt'), group(show, get))
      return card
    })
    if (mode === 'ask' && !res.answer.length && !res.warning)
      results.append(note(t('자료에서 답변의 근거를 찾지 못했습니다.')))
    for (const p of res.answer) {
      const line = el('div', p.text, 'ai-answer')
      for (const n of new Set(p.sources)) {
        const card = cards[n - 1]
        if (card)
          line.append(
            btn(
              '[' + n + ']',
              null,
              () => {
                card.open = true
                card.scrollIntoView({ block: 'nearest' })
              },
              'ai-cite',
            ),
          )
      }
      results.append(line)
    }
    if (!hits.length) results.append(note(t('검색 결과가 없습니다')))
    else {
      results.append(
        el('strong', t('근거 자료') + ' · ' + hits.length),
        ...cards,
      )
      if (!res.answer.length) cards[0].open = true
    }
    refresh()
    results.scrollIntoView({ block: 'nearest' })
  }
  const search = btn(t('자료 찾기'), 'search', () => run('search'), 'ai-find')
  const ask = btn(t('질문하기'), 'send', () => run('ask'), 'primary ai-ask')
  search.disabled = ask.disabled = !bar.exists
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault()
      ask.click()
    }
  }
  retrieval.addEventListener('change', reset)
  scope.addEventListener('change', reset)
  list.addEventListener('change', reset)
  host.append(
    scope,
    retrieval,
    details,
    input,
    group(search, ask),
    privacy(),
    status,
    results,
  )
  refresh()
  input.focus()
}

export function readable(n) {
  return n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : (n / 1048576).toFixed(1) + ' MB'
}
export async function sourcesPanel(ctx) {
  const { api, doc, me, add, replace, remove, download, get } = ctx
  const mine = doc.owner === me.name
  const eligible = !doc.vault && doc.visibility === 'team'
  const host = panel(
    t('자료 및 첨부파일'),
    mine && doc.kind === 'md' ? 'sources' : '',
  )
  const again = () => sourcesPanel(ctx)
  const wait = pending(host)
  const [state, info] = eligible
    ? await Promise.all([
        api('ai/settings'),
        api('ai/files', 'POST', { doc: doc.id }),
      ])
    : [null, { files: doc.files, revision: doc.revision }]
  if (!host.isConnected) return
  wait.remove()
  if (info.revision !== doc.revision)
    throw Error(t('문서 또는 자료가 변경됐습니다. 다시 열어 주세요.'))
  const header = group(el('strong', doc.title))
  if (mine && doc.kind === 'md')
    header.append(
      btn(
        t('파일 첨부'),
        'plus',
        () => pick({ multiple: true }, add),
        'primary ai-upload',
      ),
    )
  host.append(header)
  if (mine && doc.kind === 'md')
    host.append(
      note(
        t(
          '여기에 파일을 끌어 놓을 수 있습니다. 문서 권한과 공개 링크는 첨부파일에도 적용됩니다.',
        ),
      ),
    )
  const bar = state && keyBar(state, () => aiSettings(api, me, again))
  if (eligible) {
    host.append(bar.host)
    if (!bar.exists)
      host.append(
        btn(t('Gemini 키 등록'), 'plus', () => aiSettings(api, me, again)),
      )
    if (mine)
      host.append(
        note(
          t(
            '분석을 누르면 선택한 파일을 Google에 전송합니다. 요약과 검색 색인은 팀과 공유됩니다. 무료 API에 개인·기밀 정보를 보내지 마세요.',
          ),
        ),
      )
  } else host.append(note(t('비공개 및 암호화 문서는 AI 분석에서 제외됩니다.')))
  const chosen = new Set(),
    rows = new Map()
  const list = el('div', null, 'ai-list')
  const status = el('small')
  status.setAttribute('role', 'status')
  const actions = group()
  const files = info.files
    .slice()
    .sort((a, b) => Number(b.path === doc.entry) - Number(a.path === doc.entry))
  const analyze = btn(
    t('선택 분석'),
    'workflow',
    async () => {
      const targets = files.filter((f) => chosen.has(f.path) && f.supported)
      if (!targets.length) return
      if (
        !confirm(
          t(
            '선택한 자료를 Gemini로 보내 분석 결과를 저장할까요? 사용료가 발생할 수 있습니다.',
          ),
        )
      )
        return
      const options = bar.values()
      actions.inert = list.inert = bar.host.inert = header.inert = true
      $('#modal').dataset.drop = ''
      let done = 0
      const failures = []
      try {
        for (const f of targets) {
          if (!host.isConnected) break
          status.textContent = ++done + ' / ' + targets.length + ' · ' + f.path
          const row = rows.get(f.path)
          row.state.textContent = t('분석 중…')
          try {
            const saved = await api('ai/index', 'POST', {
              ...options,
              doc: doc.id,
              revision: info.revision,
              path: f.path,
            })
            Object.assign(f, saved)
            row.box.checked = false
            chosen.delete(f.path)
            row.update()
          } catch (e) {
            failures.push(f.path)
            row.state.textContent = e.message
            if ([403, 409, 429].includes(e.status)) break
          }
        }
        status.textContent =
          t('분석 완료 ') + (done - failures.length) + ' / ' + targets.length
      } finally {
        actions.inert = list.inert = bar.host.inert = header.inert = false
        if (host.isConnected && mine && doc.kind === 'md')
          $('#modal').dataset.drop = 'sources'
        count()
      }
    },
    'primary ai-index',
  )
  const ask = btn(
    t('자료에 질문'),
    'send',
    () => {
      const ids = files
        .filter((f) => f.id && chosen.has(f.path))
        .map((f) => f.id)
      return askPanel(ctx, doc.id, ids.length ? ids : null)
    },
    'ai-ask-page',
  )
  function count() {
    analyze.disabled = !chosen.size || !bar?.exists
    analyze.querySelector('span').textContent =
      t('선택 분석') + ' · ' + chosen.size
    ask.disabled = !files.some(
      (f) => f.id && (!chosen.size || chosen.has(f.path)),
    )
  }
  if (eligible) {
    if (mine) actions.append(analyze)
    actions.append(ask)
    host.append(actions, status)
  }
  for (const f of files) {
    const row = el('div', null, 'ai-source')
    const top = group()
    const label = el('label')
    const box = el('input')
    box.type = 'checkbox'
    if (f.supported && (mine || f.id)) {
      if (mine && !f.id) {
        box.checked = true
        chosen.add(f.path)
      }
      box.onchange = () => {
        if (box.checked) chosen.add(f.path)
        else chosen.delete(f.path)
        count()
      }
      label.append(box)
    }
    const name = el('strong', f.path.replace(/^attachments\//, ''))
    name.title = f.path
    label.append(name)
    top.append(
      label,
      btn(
        t('다운로드'),
        'download',
        async () => download(f.path.split('/').pop(), await get(f.path)),
        'plain',
        true,
      ),
    )
    if (isPDF(f.path)) {
      const show = async () => openPDF(f.path, await get(f.path), download)
      top.append(btn(t('PDF 열기'), 'eye', show, 'plain', true))
      name.className = 'pdf-name'
      name.onclick = (e) => {
        e.preventDefault()
        top.querySelector('[title="' + t('PDF 열기') + '"]').click()
      }
    }
    if (mine && f.path !== doc.entry && doc.kind === 'md') {
      top.append(
        btn(
          t('교체'),
          'upload',
          () => pick({}, (files) => replace(f.path, files[0])),
          'plain',
          true,
        ),
        btn(
          t('파일 삭제'),
          'trash-2',
          () => remove(f.path),
          'plain danger',
          true,
        ),
      )
    }
    const state = el('small')
    const detail = el('details')
    function update() {
      state.textContent = [
        f.path === doc.entry ? t('본문') : null,
        readable(f.size ?? doc.vault?.files.get(f.path)?.size ?? 0),
        f.document && f.size > 0 && f.size <= 33554432
          ? f.extracted == null
            ? t('본문 검색 준비 중')
            : f.extracted
              ? t('본문 검색 가능')
              : t('추출된 텍스트 없음')
          : '',
        !eligible
          ? ''
          : f.id
            ? t('분석됨')
            : f.supported
              ? t('미분석')
              : t('AI 분석 불가'),
      ]
        .filter(Boolean)
        .join(' · ')
      detail.hidden = !f.id
      detail.replaceChildren(
        el('summary', t('요약 보기')),
        el('div', f.summary, 'ai-excerpt'),
      )
      if (mine && f.id)
        detail.append(
          btn(
            t('분석 삭제'),
            'trash-2',
            async () => {
              await api('ai/forget', 'POST', {
                doc: doc.id,
                path: f.path,
                revision: info.revision,
              })
              if (host.isConnected) await again()
            },
            'plain danger',
          ),
        )
      refresh()
    }
    rows.set(f.path, { box, state, update })
    update()
    row.append(top, state, detail)
    list.append(row)
  }
  host.append(list)
  const formats = el('details', null, 'source-formats')
  formats.append(el('summary', t('지원 형식과 검색 범위')))
  for (const [label, examples] of [
    [
      t('문서 · 내용 검색'),
      'PDF, DOC/DOCX, PPT/PPTX, XLS/XLSX, HWP/HWPX, RTF, ODT/ODS/ODP, EPUB, EML, MSG',
    ],
    [
      t('텍스트 및 코드'),
      'TXT, MD, CSV, TSV, JSON, XML, HTML, YAML, SRT, VTT, JS, TS, PY, SQL, …',
    ],
    [
      t('이미지·음성·영상 · Gemini'),
      'PNG, JPEG, WebP, HEIC, HEIF, MP3, WAV, AIFF, AAC, OGG, FLAC, M4A, Opus, MP4, MOV, WebM, MPEG, AVI, …',
    ],
  ]) {
    const row = el('p')
    row.append(el('strong', label), el('br'), examples)
    formats.append(row)
  }
  formats.append(
    note(
      t(
        '문서당 총 128 MiB까지 첨부할 수 있습니다. 일반 검색은 파일명과 32 MiB 이하 문서에서 추출한 본문 앞부분(최대 512,000자)을 포함합니다. 이미지 스캔과 미디어는 Gemini 분석 후 결과도 검색됩니다. 암호화 문서의 첨부파일은 제외됩니다.',
      ),
    ),
  )
  if (eligible && mine)
    formats.append(
      note(
        t(
          'Gemini 분석은 문서·미디어 파일당 12 MiB, UTF-8 텍스트 파일당 512 KiB까지 가능합니다. 추출한 텍스트는 128,000자 이내여야 합니다. 잠긴 파일과 일부 코덱은 지원하지 않습니다.',
        ),
      ),
    )
  host.append(formats)
  count()
  refresh()
}

export async function backupPanel(api, download) {
  const host = panel(t('S3 자동 백업'))
  const wait = pending(host)
  const initial = await api('admin/s3')
  if (!host.isConnected) return
  wait.remove()
  const cfg = initial.settings
  const reload = () => backupPanel(api, download)
  const password = field(t('관리자 비밀번호'), 'password')
  password.input.autocomplete = 'current-password'
  const state = el('div', null, 'ai-summary')
  const draw = (s) => {
    const last = s.last
    const text = s.running
      ? t('업로드 및 검증 중…')
      : s.failed
        ? t('백업 실패. 버킷, 권한, 주소와 복구 키를 확인하세요.')
        : s.enabled
          ? t('매일 자동 백업 사용 중')
          : t('자동 백업 꺼짐')
    state.replaceChildren(el('strong', text))
    if (last)
      state.append(
        note(
          t('마지막 검증 성공 ') +
            new Date(last.completed).toLocaleString(lang) +
            ' · ' +
            readable(last.bytes),
        ),
      )
  }
  draw(initial)
  host.append(state)
  if (initial.running) {
    const poll = async () => {
      if (!host.isConnected) return
      const s = await api('admin/s3')
      if (!host.isConnected) return
      if (!s.running) return reload()
      draw(s)
      setTimeout(guard(poll), 2600)
    }
    setTimeout(guard(poll), 2200)
    return
  }
  const time = field(t('매일 실행 시각'), 'time', cfg?.time || '03:00')
  const zone = field(t('시간대'), 'select')
  for (const z of new Set(
    [
      cfg?.zone,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      'Asia/Seoul',
      'UTC',
      ...(Intl.supportedValuesOf?.('timeZone') || []),
    ].filter(Boolean),
  ))
    zone.input.add(new Option(z, z))
  function call(action, extra = {}) {
    const pass = password.input.value
    if (!pass) throw Error(t('관리자 비밀번호'))
    password.input.value = ''
    host.inert = true
    return api('admin/s3/' + action, 'POST', {
      password: pass,
      time: time.input.value,
      zone: zone.input.value,
      ...extra,
    })
      .then(() => host.isConnected && reload())
      .finally(() => (host.inert = false))
  }
  if (cfg)
    host.append(
      note([cfg.endpoint || 'AWS S3', cfg.region].filter(Boolean).join(' / ')),
    )
  host.append(group(time.line, zone.line), password.line)
  if (cfg) {
    host.append(
      group(
        btn(t('시간 저장'), 'clock', () =>
          call('time', { enabled: initial.enabled }),
        ),
        btn(initial.enabled ? t('일시 정지') : t('재개'), 'calendar-days', () =>
          call('time', { enabled: !initial.enabled }),
        ),
        btn(t('지금 백업'), 'upload', () => call('run'), 'primary'),
      ),
    )
    host.append(
      btn(
        t('연결 삭제'),
        'trash-2',
        () => {
          if (confirm(t('백업 설정을 삭제할까요? 저장소의 파일은 유지됩니다.')))
            return call('delete')
        },
        'danger',
      ),
    )
  }
  const details = el('details', null, 'ai-destination')
  details.open = !cfg
  details.append(el('summary', t('저장소 연결 설정')))
  const form = el('div', null, 'ai-body')
  // Storage identifiers must match S3 exactly, including pre-rename backups.
  if (initial.last?.object)
    form.append(
      el('small', t('마지막 백업 경로') + ' · ' + initial.last.object),
    )
  const endpoint = field(
    t('호환 서버 주소 · AWS는 비워 두세요'),
    'url',
    cfg?.endpoint || '',
  )
  endpoint.input.placeholder = 'https://s3.example.org'
  const region = field(t('리전'), 'text', cfg?.region || 'us-east-1')
  const bucket = field(t('버킷'), 'text', cfg?.bucket || '')
  const prefix = field(t('폴더'), 'text', cfg?.prefix ?? 'wikigent')
  const access = field(t('액세스 키 ID'), 'password')
  const secret = field(t('비밀 액세스 키'), 'password')
  const recovery = field(t('복구 키 파일 (.key)'), 'file')
  recovery.input.accept = '.key'
  const create = btn(t('새 복구 키 파일 받기'), 'download', async () => {
    if (password.input.value.length < 10) throw Error(t('관리자 비밀번호'))
    const bytes = await newRecoveryFile(password.input.value)
    download(
      'wikigent-' + crypto.randomUUID().slice(0, 8) + '.key',
      new Blob([bytes], { type: 'application/octet-stream' }),
    )
    bytes.fill(0)
  })
  const save = btn(
    t('저장하고 첫 백업 실행'),
    'upload',
    async () => {
      const file = recovery.input.files?.[0]
      if (!file || file.size > 100) throw Error(t('복구 키 파일을 선택하세요.'))
      const key = await unlockRecoveryFile(
        new Uint8Array(await file.arrayBuffer()),
        password.input.value,
      ).catch(() => null)
      if (!key) throw Error(t('복구 키 파일을 확인하세요.'))
      if (
        !bucket.input.value ||
        !region.input.value ||
        !access.input.value ||
        !secret.input.value ||
        !time.input.value ||
        !password.input.value
      )
        throw Error(t('입력값을 확인해 주세요.'))
      if (
        endpoint.input.value &&
        !endpoint.input.value.startsWith('https://') &&
        endpoint.input.value.trim().replace(/\/$/, '') !== initial.allowedHttp
      )
        throw Error(t('HTTPS 연결이 필요합니다.'))
      const sealed = sealKey(
        JSON.stringify({
          access: access.input.value.trim(),
          secret: secret.input.value.trim(),
          recovery: key,
          region: region.input.value.trim(),
          endpoint: endpoint.input.value.trim(),
          bucket: bucket.input.value.trim(),
          prefix: prefix.input.value.trim(),
        }),
        's3:backup',
        initial.wrapping,
      )
      access.input.value = secret.input.value = ''
      await call('setup', { envelope: await sealed })
    },
    'primary',
  )
  form.append(
    endpoint.line,
    group(bucket.line, region.line),
    prefix.line,
    access.line,
    secret.line,
    note(
      t(
        '암호화된 백업에는 비공개 문서와 키 저장소가 포함됩니다. 복구 키는 저장소와 다른 안전한 곳에 별도로 보관하세요. 잃어버리면 복원할 수 없습니다.',
      ),
    ),
    create,
    recovery.line,
    note(
      t(
        '위 관리자 비밀번호로 복구 키를 암호화합니다. 내려받은 파일을 다시 선택하세요. 복원 시 키를 만들 때 쓴 비밀번호가 필요합니다.',
      ),
    ),
    save,
  )
  details.append(form)
  host.append(details)
  refresh()
}
