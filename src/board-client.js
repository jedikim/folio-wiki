import './migrate-storage'
import { createElement } from 'react'
import { person } from './identity'
import { createRoot } from 'react-dom/client'
import {
  Excalidraw,
  reconcileElements,
  CaptureUpdateAction,
} from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'
import './board.css'

const params = new URLSearchParams(location.search)
const id = params.get('id')
const preview = params.has('preview')
const lang = localStorage.wikigentLanguage === 'en' ? 'en' : 'ko'
const token = localStorage.wikigent
document.documentElement.lang = lang
document.body.classList.toggle('preview', preview)
const root = createRoot(document.querySelector('#canvas'))
const notice = document.querySelector('#notice')
const post = (data) =>
  parent.postMessage({ wikigentBoard: id, ...data }, location.origin)
const text = (ko, en) => (lang === 'en' ? en : ko)
let api,
  ws,
  ready = false,
  write = false,
  stopped = false,
  client,
  account,
  board,
  initial,
  background
let seq = 0,
  flight,
  saveTimer,
  retryTimer,
  attempt = 0,
  throttle = 0,
  blocked = false
const seen = new Map(),
  knownFiles = new Set(),
  peers = new Map()
const signature = (e) => e.version + ':' + e.versionNonce
const pending = new Map(),
  uploads = new Map()
let color, draftKey
const hasDraft = () => !!(pending.size || uploads.size || color)
const payload = () => ({
  elements: [...pending.values()],
  files: [...uploads.values()],
  background: color,
})
const send = (data) => ws.send(JSON.stringify(data))
function state(status) {
  if (blocked) status = 'invalid'
  post({ type: 'state', status, board, write, dirty: hasDraft(), account })
}
function remember() {
  if (!draftKey) return
  try {
    if (hasDraft()) sessionStorage.setItem(draftKey, JSON.stringify(payload()))
    else sessionStorage.removeItem(draftKey)
  } catch {
    sessionStorage.removeItem(draftKey)
  }
}
function flush() {
  clearTimeout(saveTimer)
  saveTimer = null
  remember()
  if (
    !ready ||
    !write ||
    !hasDraft() ||
    flight ||
    blocked ||
    ws.readyState !== 1
  )
    return
  const change = { type: 'patch', seq: ++seq, ...payload() }
  const data = JSON.stringify(change)
  if (new Blob([data]).size > 32 * 1024 * 1024) {
    failure('limit')
    return
  }
  // Excalidraw mutates elements in place during a gesture. An acknowledgement
  // only covers versions that were serialized, never edits made in transit.
  flight = {
    seq: change.seq,
    versions: change.elements.map((e) => [e.id, signature(e)]),
    files: change.files.map((file) => file.id),
    background: change.background,
  }
  ws.send(data)
}
function schedule() {
  if (!ready || !write) return
  state('saving')
  if (!flight && !saveTimer)
    saveTimer = setTimeout(() => {
      saveTimer = null
      flush()
    }, 85)
}
function onChange(elements, app, files) {
  if (!api || !write || blocked || app.isLoading) return
  let edited = false
  for (const e of elements) {
    const sig = signature(e)
    if (seen.get(e.id) === sig) continue
    seen.set(e.id, sig)
    pending.set(e.id, e)
    edited = true
  }
  for (const f of Object.values(files))
    if (!knownFiles.has(f.id)) {
      knownFiles.add(f.id)
      uploads.set(f.id, f)
      edited = true
    }
  if (app.viewBackgroundColor !== background) {
    color = background = app.viewBackgroundColor
    edited = true
  }
  if (edited) {
    if (!ready) {
      remember()
      state('offline')
    } else schedule()
  }
}
function pointer({ pointer, button }) {
  if (
    !ready ||
    preview ||
    ws.readyState !== 1 ||
    performance.now() - throttle < 42
  )
    return
  throttle = performance.now()
  send({ type: 'cursor', x: pointer.x, y: pointer.y, down: button === 'down' })
}
function fit() {
  if (!api?.getSceneElements().length) return
  api.scrollToContent(api.getSceneElements(), {
    fitToContent: true,
    animate: false,
    viewportZoomFactor: 0.85,
  })
}
const never = CaptureUpdateAction.NEVER
function collaborators() {
  if (api && !preview)
    api.updateScene({ collaborators: new Map(peers), captureUpdate: never })
}
function mount() {
  root.render(
    createElement(Excalidraw, {
      langCode: lang === 'ko' ? 'ko-KR' : 'en',
      initialData: initial,
      excalidrawAPI: (instance) => {
        if (api === instance) return
        api = instance
        collaborators()
        if (preview) requestAnimationFrame(fit)
      },
      onChange,
      onPointerUpdate: pointer,
      viewModeEnabled: !write,
      isCollaborating: !preview,
      validateEmbeddable: false,
      onLinkOpen: (e, event) => {
        if (!/^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(e.link || ''))
          event.preventDefault()
      },
      UIOptions: {
        canvasActions: {
          saveToActiveFile: false,
          loadScene: false,
          export: { saveFileToDisk: true },
          toggleTheme: false,
        },
      },
    }),
  )
}
function apply(elements, files, bg, replace = false) {
  const local = replace ? [] : api.getSceneElementsIncludingDeleted()
  const merged = reconcileElements(local, elements, api.getAppState())
  const remote = new Map(elements.map((e) => [e.id, signature(e)]))
  for (const e of merged)
    if (remote.get(e.id) === signature(e)) seen.set(e.id, signature(e))
  if (files?.length) {
    for (const f of files) knownFiles.add(f.id)
    api.addFiles(files)
  }
  const update = { elements: merged, captureUpdate: never }
  if (bg) {
    background = bg
    update.appState = { viewBackgroundColor: bg }
  }
  api.updateScene(update)
  if (preview) requestAnimationFrame(fit)
}
function start(msg) {
  if (account && account !== msg.name) {
    ws.close(4401)
    return
  }
  client = msg.client
  account = msg.name
  write = msg.write
  board = msg.board
  peers.clear()
  if (!draftKey && write) {
    draftKey = 'wikigent-draft:' + account + ':' + id
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey))
      if (draft) {
        draft.elements.forEach((e) => pending.set(e.id, e))
        draft.files.forEach((f) => uploads.set(f.id, f))
        color = draft.background
      }
    } catch {
      sessionStorage.removeItem(draftKey)
    }
  }
  const scene = msg.scene
  if (!write) {
    pending.clear()
    uploads.clear()
    color = undefined
    remember()
  }
  if (pending.size)
    scene.elements = reconcileElements(
      scene.elements,
      [...pending.values()],
      {},
    )
  for (const f of uploads.values()) scene.files[f.id] = f
  if (color) scene.appState.viewBackgroundColor = color
  background = scene.appState.viewBackgroundColor
  seen.clear()
  knownFiles.clear()
  scene.elements.forEach((e) => seen.set(e.id, signature(e)))
  Object.keys(scene.files).forEach((key) => knownFiles.add(key))
  initial = { ...scene, scrollToContent: true }
  if (api) apply(scene.elements, Object.values(scene.files), background, true)
  mount()
  notice.hidden = true
  ready = true
  attempt = 0
  state(hasDraft() ? 'saving' : write ? 'saved' : 'readonly')
  flush()
}
function failure(reason) {
  blocked = true
  state(reason)
  notice.textContent =
    reason === 'limit'
      ? text(
          '32 MiB 또는 도형 3만 개를 초과했습니다. 내보내기로 보관하세요.',
          'Board limit reached. Export a local copy.',
        )
      : text(
          '저장에 실패했습니다. 내보내기로 보관하세요.',
          'Could not save. Export a local copy.',
        )
  notice.hidden = false
}
function receive(m) {
  if (m.type === 'init') return start(m)
  if (!ready) return
  if (m.board) board = m.board
  if (m.type === 'patch') {
    if (api) apply(m.elements, m.files, color || m.background)
    else return ws.close()
    state(hasDraft() ? 'saving' : write ? 'saved' : 'readonly')
  }
  if (m.type === 'saved' && m.seq === flight?.seq) {
    for (const [id, version] of flight.versions)
      if (version === signature(pending.get(id) || {})) pending.delete(id)
    for (const id of flight.files) uploads.delete(id)
    if (color === flight.background) color = undefined
    flight = null
    if (m.conflicts.length) apply(m.conflicts)
    remember()
    if (hasDraft()) schedule()
    else state('saved')
  }
  if (m.type === 'presence') {
    const online = new Set(m.users.map((u) => u.client))
    for (const key of peers.keys()) if (!online.has(key)) peers.delete(key)
    for (const u of m.users)
      if (u.client !== client)
        peers.set(u.client, {
          ...peers.get(u.client),
          username: person(u.name, u.displayName),
          id: u.client,
        })
    collaborators()
    post({
      type: 'presence',
      users: [...new Set(m.users.map((u) => person(u.name, u.displayName)))],
    })
  }
  if (m.type === 'cursor' && peers.has(m.client)) {
    Object.assign(peers.get(m.client), {
      pointer: { x: m.x, y: m.y, tool: 'pointer' },
      button: m.down ? 'down' : 'up',
    })
    collaborators()
  }
  if (m.type === 'permission' || m.type === 'readonly') {
    write = m.write === true
    if (!write && hasDraft()) {
      ws.close()
      return
    }
    mount()
    state(write ? 'saved' : 'readonly')
  }
  if (['limit', 'invalid'].includes(m.type)) failure(m.type)
}
// The same collaboration room is available through authenticated HTTPS when
// the reverse proxy does not forward a WebSocket upgrade. Polls wait for events.
// No repeated scene downloads or timers that rewrite the whole board.
function longPoll() {
  let session,
    sendingCursor = false,
    nextCursor
  const controller = new AbortController()
  const request = async (action, extra = {}) => {
    const closing = action === 'close'
    const response = await fetch('/api/collab/' + id, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, client: session, ...extra }),
      signal: closing
        ? undefined
        : AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
      keepalive: closing,
    })
    if (!response.ok) throw response.status
    return response.json()
  }
  const fail = (err) => {
    if (err === 400 || err === 413) {
      failure(err === 413 ? 'limit' : 'invalid')
      return
    }
    socket.close(err === 401 ? 4401 : err === 404 ? 4404 : 1006)
  }
  function cursor(message) {
    if (sendingCursor) {
      nextCursor = message
      return
    }
    sendingCursor = true
    request('send', { message })
      .then(() => {
        sendingCursor = false
        if (nextCursor && socket.readyState === 1) {
          const m = nextCursor
          nextCursor = null
          cursor(m)
        }
      })
      .catch(fail)
  }
  const socket = {
    readyState: 0,
    send(raw) {
      const message = JSON.parse(raw)
      if (message.type === 'cursor') cursor(message)
      else request('send', { message }).catch(fail)
    },
    close(code = 1000) {
      if (socket.readyState > 1) return
      socket.readyState = 3
      controller.abort()
      if (session) request('close').catch(() => {})
      queueMicrotask(() => socket.onclose({ code }))
    },
  }
  async function listen() {
    let data = await request('open', { preview })
    session = data.client
    if (socket.readyState !== 0) return
    socket.readyState = 1
    while (socket.readyState === 1) {
      if (data.code) return socket.close(data.code)
      for (const message of data.messages) {
        if (socket !== ws || socket.readyState !== 1) return
        receive(message)
      }
      if (preview) await new Promise((resolve) => setTimeout(resolve, 100))
      if (socket.readyState !== 1) return
      data = await request('poll')
    }
  }
  listen().catch(fail)
  return socket
}
let useHttp = false
function connect() {
  if (stopped) return
  if (ws && ws.readyState < 2) ws.close()
  clearTimeout(retryTimer)
  ready = false
  flight = null
  const url = new URL('/collab/' + id, location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  document.body.dataset.transport = useHttp ? 'http' : 'ws'
  ws = useHttp ? longPoll() : new WebSocket(url)
  const socket = ws
  const startup = setTimeout(() => {
    if (socket === ws && !ready) socket.close()
  }, 12000)
  ws.onopen = () => {
    if (socket === ws) send({ token, preview })
  }
  ws.onmessage = (event) => {
    if (socket === ws) receive(JSON.parse(event.data))
  }
  ws.onclose = (e) => {
    clearTimeout(startup)
    if (socket !== ws || stopped) return
    if (!useHttp && !ready && e.code === 1006 && navigator.onLine) {
      useHttp = true
      connect()
      return
    }
    ready = false
    flight = null
    remember()
    if (e.code === 4401 || e.code === 4404 || localStorage.wikigent !== token) {
      stopped = true
      root.unmount()
      const missing = e.code === 4404
      notice.textContent = missing
        ? text('삭제된 화이트보드입니다.', 'Board removed.')
        : text('로그인이 필요합니다.', 'Sign in to continue.')
      notice.hidden = false
      state(missing ? 'missing' : 'login')
      return
    }
    state('offline')
    retryTimer = setTimeout(connect, Math.min(7000, 450 * 2 ** attempt++))
  }
}
window.addEventListener('offline', () => {
  ready = false
  remember()
  state('offline')
  ws?.close()
})
window.addEventListener('online', () => {
  if (!ready) connect()
})
window.addEventListener('pagehide', () => {
  remember()
  stopped = true
  ws?.close()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    stopped = false
    connect()
  }
})
window.addEventListener('storage', (e) => {
  if (e.key === 'wikigent' && localStorage.wikigent !== token) ws?.close(4401)
})
window.addEventListener('message', (e) => {
  if (e.source !== parent || e.origin !== location.origin) return
  if (e.data === 'fit') fit()
  if (e.data === 'retry' && !ready) connect()
})
window.addEventListener(
  'keydown',
  (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      flush()
    }
  },
  true,
)
if (token && /^[a-f0-9-]{36}$/.test(id)) connect()
