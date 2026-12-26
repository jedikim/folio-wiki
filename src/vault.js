import { v1Name } from '../compat.mjs'
import { t } from './i18n'
import { $, el, btn, icon, refresh } from './ui'

const utf8 = new TextEncoder()
const random = (n) => crypto.getRandomValues(new Uint8Array(n))
function bytes(s) {
  const data = atob(s)
  const result = new Uint8Array(data.length)
  for (let i = 0; i < data.length; i++) result[i] = data.charCodeAt(i)
  return result
}
function encode(data) {
  let str = ''
  for (let i = 0; i < data.length; i += 16384)
    str += String.fromCharCode(...data.subarray(i, i + 16384))
  return btoa(str)
}
async function aes(raw) {
  try {
    return await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ])
  } finally {
    raw.fill(0)
  }
}
async function derive(password, salt) {
  const worker = new Worker(new URL('./key-worker.js', import.meta.url), {
    type: 'module',
  })
  try {
    const key = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = () =>
        reject(Error(t('암호화 모듈을 실행할 수 없습니다.')))
      const data = utf8.encode(password)
      worker.postMessage({ password: data, salt: bytes(salt) }, [data.buffer])
    })
    if (!key) throw Error(t('암호화 모듈을 실행할 수 없습니다.'))
    return aes(key)
  } finally {
    worker.terminate()
  }
}
// Authenticate the document and purpose as well as the ciphertext. Immutable
// file IDs are re-used by reference, never for a second encryption.
const params = (id, role, iv) => ({
  name: 'AES-GCM',
  iv,
  tagLength: 128,
  // Stable v1 associated data. A rename must not invalidate existing ciphertext.
  additionalData: utf8.encode(v1Name + '/1/' + id + '/' + role),
})
async function seal({ id, key }, role, data) {
  const iv = random(12)
  const cipher = await crypto.subtle.encrypt(params(id, role, iv), key, data)
  const out = new Uint8Array(12 + cipher.byteLength)
  out.set(iv)
  out.set(new Uint8Array(cipher), 12)
  return encode(out)
}
async function unseal({ id, key }, role, value) {
  const input = bytes(value)
  const data = await crypto.subtle.decrypt(
    params(id, role, input.subarray(0, 12)),
    key,
    input.subarray(12),
  )
  return new Uint8Array(data)
}
async function create(password, id) {
  const salt = encode(random(16))
  const wrapping = { id, key: await derive(password, salt) }
  const secret = random(32)
  const wrapped = await seal(wrapping, 'key', secret)
  const key = await aes(secret)
  return {
    id,
    key,
    header: { format: 1, salt, wrapped },
    history: { versions: [], comments: [] },
    files: new Map(),
  }
}
async function unlock(password, doc, env) {
  const id = doc.id
  const wrapping = { id, key: await derive(password, env.salt) }
  const key = await aes(await unseal(wrapping, 'key', env.wrapped))
  const vault = { id, key }
  const raw = await unseal(vault, 'index/' + env.revision, env.index)
  vault.history = JSON.parse(new TextDecoder().decode(raw))
  const current = vault.history.versions.at(-1)
  if (
    current.revision !== env.revision ||
    current.title !== doc.title ||
    env.revision > doc.revision
  )
    throw Error()
  return vault
}
function keypad(
  title,
  setup,
  handler,
  conversion = null,
  visibility = 'team',
  kind = 'md',
) {
  const removing = conversion === 'decrypt'
  const action = removing
    ? t('문서 암호화 해제')
    : setup
      ? t('다음')
      : t('잠금 해제')
  if ($('.vault-pad')) return
  if (!window.isSecureContext || !crypto.subtle || !window.WebAssembly)
    throw Error(t('HTTPS와 WebAssembly를 지원하는 브라우저가 필요합니다.'))
  return new Promise((resolve) => {
    const d = el('dialog', null, 'vault-pad')
    const head = el('div', null, 'row')
    const heading = el('h2', title)
    const cancel = btn(t('닫기'), 'x', () => d.close(), 'plain', true)
    head.append(heading, cancel)
    const form = el('div', null, 'vault-form')
    const label = el('label', t('10자 이상 입력'))
    const input = el('input')
    input.type = 'password'
    input.autocomplete = 'off'
    input.autocapitalize = 'off'
    input.spellcheck = false
    input.dataset.vault = 'password'
    const counter = el('small')
    input.setAttribute('aria-label', t('10자 이상 입력'))
    label.append(input, counter)
    const pad = el('div', null, 'vault-keys')
    const status = el('div', null, 'vault-pin row')
    const dots = el('span')
    dots.setAttribute('aria-live', 'polite')
    status.append(el('strong', t('뒤 4자리 숫자 선택')), dots)
    const note = el(
      'p',
      removing
        ? visibility === 'private'
          ? t(
              '본문, 첨부파일과 이전 기록을 서버에 평문으로 저장합니다. 비공개 설정은 유지됩니다.',
            )
          : t(
              '본문, 첨부파일, 이전 버전과 댓글을 서버에 평문으로 저장합니다. 모든 팀원과 MCP가 읽을 수 있습니다. 공개 링크는 복원되지 않습니다.',
            )
        : setup
          ? visibility === 'private'
            ? t(
                '내 계정에서만 검색할 수 있습니다. 비밀번호를 잊으면 복구할 수 없습니다.',
              )
            : t(
                '제목은 검색에 표시됩니다. 비밀번호를 잊으면 복구할 수 없습니다.',
              )
          : t('이 브라우저에서만 문서를 복호화합니다.'),
    )
    if (removing && kind === 'html')
      note.append(
        ' ' + t('해제 후 HTML 스크립트와 외부 연결이 다시 작동합니다.'),
      )
    if (conversion === 'encrypt')
      note.append(
        ' ' +
          t(
            '공유 링크가 해제됩니다. 기존 댓글은 읽기 전용으로 보관하며 이전 백업은 변경되지 않습니다.',
          ),
      )
    const error = el('div', null, 'vault-error')
    error.setAttribute('role', 'alert')
    let pin = '',
      first = '',
      running = false,
      result
    const ok = btn(
      action,
      removing ? 'lock-keyhole-open' : 'lock-keyhole',
      submit,
      'primary',
    )
    function update() {
      const length = [...input.value.normalize('NFC')].length
      counter.textContent = length + (length >= 10 ? ' ✓' : '')
      counter.classList.toggle('danger', length > 0 && length < 10)
      dots.textContent = '●'.repeat(pin.length) + '○'.repeat(4 - pin.length)
      ok.disabled = running || length < 10 || pin.length !== 4
      for (const button of pad.children)
        button.disabled =
          running ||
          (button.dataset.digit !== undefined ? pin.length >= 4 : !pin)
    }
    function reset() {
      pin = ''
      input.value = ''
      update()
      input.focus()
    }
    async function submit() {
      if (ok.disabled || running) return
      const value = input.value.normalize('NFC') + pin
      if (setup && !first) {
        first = value
        heading.textContent = t('비밀번호 확인')
        ok.querySelector('span').textContent = t('암호화')
        error.textContent = ''
        reset()
        return
      }
      if (setup && value !== first) {
        error.textContent = t('비밀번호가 일치하지 않습니다. 다시 설정하세요.')
        first = ''
        heading.textContent = title
        ok.querySelector('span').textContent = t('다음')
        reset()
        return
      }
      running = true
      cancel.disabled = input.disabled = true
      first = pin = input.value = ''
      error.textContent = ''
      ok.querySelector('span').textContent = t('처리 중…')
      update()
      try {
        result = await handler(value)
        d.close()
      } catch (e) {
        running = false
        cancel.disabled = input.disabled = false
        error.textContent =
          e.name === 'OperationError'
            ? t('비밀번호가 다르거나 데이터가 손상되었습니다.')
            : e.message
        heading.textContent = title
        ok.querySelector('span').textContent = action
        reset()
      }
    }
    for (const key of [
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      'clear',
      '0',
      'back',
    ]) {
      const digit = key.length === 1
      const b = btn(
        digit ? key : key === 'clear' ? t('지우기') : t('한 자리 삭제'),
        key === 'back' ? 'delete' : null,
        () => {
          if (digit) pin = (pin + key).slice(0, 4)
          else pin = key === 'back' ? pin.slice(0, -1) : ''
          update()
        },
        digit ? '' : 'plain',
        key === 'back',
      )
      if (digit) b.dataset.digit = key
      pad.append(b)
    }
    input.oninput = update
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault()
        input.blur()
        if (!ok.disabled) submit()
      }
    }
    form.append(label, status, pad, note, error, ok)
    d.append(head, form)
    d.setAttribute('aria-label', title)
    $('#app').append(d)
    d.oncancel = (e) => {
      if (running) e.preventDefault()
    }
    d.onclose = () => {
      first = pin = input.value = ''
      d.remove()
      resolve(result)
    }
    update()
    refresh()
    d.showModal()
    input.focus()
  })
}
export function setupVault(visibility) {
  return keypad(
    t('문서 비밀번호 설정'),
    true,
    (password) => create(password, crypto.randomUUID()),
    null,
    visibility,
  )
}
export function readVault(api, doc) {
  return keypad(t('암호화 문서'), false, async (password) => {
    const env = await api('vault/' + doc.id)
    const vault = await unlock(password, doc, env)
    vault.files = await loadVersion(api, vault, vault.history.versions.at(-1))
    return vault
  })
}
export async function loadVersion(api, vault, version) {
  const ids = [...new Set(version.files.map(([, key]) => key))]
  const values = await api('vault/' + vault.id + '/read', 'POST', { ids })
  const blobs = new Map()
  for (const [i, key] of ids.entries())
    blobs.set(key, await unseal(vault, key, values[i]))
  return new Map(
    version.files.map(([p, key, type]) => [
      p,
      new Blob([blobs.get(key)], { type }),
    ]),
  )
}
export function decrypted(doc, vault) {
  const { kind, versions } = vault.history
  const { entry } = versions.at(-1)
  return {
    ...doc,
    kind,
    entry,
    vault,
    files: [...vault.files.keys()].map((path) => ({ path })),
  }
}
async function encryptedIndex(vault, history) {
  const version = history.versions.at(-1)
  return seal(
    vault,
    'index/' + version.revision,
    utf8.encode(JSON.stringify(history)),
  )
}
export async function snapshot(doc, title, changes, removed, restore) {
  const { vault } = doc
  const blobs = []
  const files = new Map(restore?.files ?? vault.files)
  const refs = new Map(
    (restore?.version ?? vault.history.versions.at(-1))?.files.map(
      ([p, ...ref]) => [p, ref],
    ),
  )
  for (const p of removed) {
    files.delete(p)
    refs.delete(p)
  }
  for (const [p, file] of changes) files.set(p, file)
  if (
    !files.has(doc.entry) ||
    files.size > 3000 ||
    [...files.values()].reduce((s, b) => s + b.size, 0) > 134217728
  )
    throw Error(t('문서당 최대 128 MiB, 3,000개 파일까지 가능합니다.'))
  for (const [p, file] of changes) {
    const key = crypto.randomUUID()
    refs.set(p, [key, file.type])
    blobs.push([key, await seal(vault, key, await file.arrayBuffer())])
  }
  const version = {
    title,
    entry: doc.entry,
    modified: Date.now(),
    revision: (doc.revision ?? 0) + 1,
    files: [...refs].map(([path, ref]) => [path, ...ref]),
  }
  const history = {
    ...vault.history,
    kind: doc.kind,
    versions: [...vault.history.versions, version],
  }
  const body = {
    request: crypto.randomUUID(),
    title,
    index: await encryptedIndex(vault, history),
    blobs,
    ...(doc.id
      ? { revision: doc.revision }
      : {
          ...vault.header,
          id: vault.id,
          parent: doc.parent,
          visibility: doc.visibility,
        }),
  }
  return { history, files, body }
}
export function convertVault(api, doc) {
  return keypad(
    t('문서 암호화'),
    true,
    async (password) => {
      const vault = await create(password, doc.id)
      const data = await api('vault/' + doc.id + '/prepare')
      if (data.revision !== doc.revision)
        throw Error(t('문서가 변경됐습니다. 새로고침 후 다시 시도하세요.'))
      const ids = new Map(),
        blobs = []
      for (const [digest, b64] of data.blobs) {
        const key = crypto.randomUUID()
        ids.set(digest, key)
        blobs.push([key, await seal(vault, key, bytes(b64))])
      }
      const versions = data.versions
      for (const version of versions) {
        version.files = version.files.map(([path, digest]) => {
          if (!ids.has(digest))
            throw Error(
              t('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.'),
            )
          return [path, ids.get(digest), '']
        })
      }
      versions.push({
        ...versions.at(-1),
        revision: doc.revision + 1,
        modified: Date.now(),
      })
      const history = { versions, comments: data.comments, kind: data.kind }
      const index = await encryptedIndex(vault, history)
      // Verify the password envelope, the index and every file locally before
      // asking the server to atomically replace the existing plaintext.
      const revision = doc.revision + 1
      const verified = await unlock(
        password,
        { ...doc, revision },
        { ...vault.header, index, revision },
      )
      for (const [i, [key, cipher]] of blobs.entries()) {
        if (encode(await unseal(verified, key, cipher)) !== data.blobs[i][1])
          throw Error(t('암호화 검증 실패'))
      }
      const saved = await api('vault/' + doc.id, 'POST', {
        ...vault.header,
        request: crypto.randomUUID(),
        title: doc.title,
        revision: doc.revision,
        stamp: data.stamp,
        index,
        blobs,
      })
      return saved
    },
    'encrypt',
    doc.visibility,
    doc.kind,
  )
}

// Portable Markdown blocks have independent salts. Their authenticated
// namespace is distinct from the document key, manifest and file envelopes.
export async function blockKey(password, salt = encode(random(16))) {
  if (!window.isSecureContext || !crypto.subtle || !window.WebAssembly)
    throw Error(t('HTTPS와 WebAssembly를 지원하는 브라우저가 필요합니다.'))
  if (salt.length !== 24 || bytes(salt).length !== 16) throw Error()
  const key = await derive(password.normalize('NFC'), salt)
  return { id: 'block/' + salt, key, salt }
}
export async function sealBlock(context, markdown) {
  const cipher = await seal(context, 'markdown', utf8.encode(markdown))
  return 'WC1:' + context.salt + ':' + cipher
}
export async function openBlock(password, packet) {
  try {
    const [format, salt, cipher, ...extra] = packet.trim().split(':')
    if (format !== 'WC1' || extra.length || !cipher) throw Error()
    const context = await blockKey(password, salt)
    const raw = await unseal(context, 'markdown', cipher)
    return { context, markdown: new TextDecoder().decode(raw) }
  } catch {
    throw Error(t('비밀번호가 다르거나 데이터가 손상되었습니다.'))
  }
}

// Explicitly removing protection re-authenticates the owner and verifies all
// versions locally. The key and password never go in this one plaintext upload.
export function removeVault(api, doc) {
  return keypad(
    t('문서 암호화 해제'),
    false,
    async (password) => {
      const endpoint = 'vault/' + doc.id
      const env = await api(endpoint)
      const vault = await unlock(password, doc, env)
      if (
        !['md', 'html'].includes(vault.history.kind) ||
        vault.history.kind !== doc.kind
      )
        throw Error(t('암호화 검증 실패'))
      const { comments } = vault.history
      const keys = new Set()
      const versions = vault.history.versions.map(
        ({ title, entry, revision, modified, files }) => ({
          title,
          entry,
          revision,
          modified,
          files: files.map(([path, key]) => {
            keys.add(key)
            return [path, key]
          }),
        }),
      )
      const blobs = []
      let size = 0
      // Read each unique ciphertext once, in batches no larger than a version.
      for (const version of versions) {
        const ids = []
        for (const [, key] of version.files) if (keys.delete(key)) ids.push(key)
        if (!ids.length) continue
        const packets = await api(endpoint + '/read', 'POST', { ids })
        for (const [i, key] of ids.entries()) {
          const file = await unseal(vault, key, packets[i])
          size += file.length
          if (size > 128 * 1024 * 1024)
            throw Error(
              t('버전과 첨부파일을 포함한 암호화 용량을 초과했습니다.'),
            )
          blobs.push([key, encode(file)])
        }
      }
      return api(endpoint + '/decrypt', 'POST', {
        revision: doc.revision,
        versions,
        comments,
        blobs,
      })
    },
    'decrypt',
    doc.visibility,
    doc.kind,
  )
}
