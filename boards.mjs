import { WebSocketServer, WebSocket } from 'ws'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

const limit = 32 * 1024 * 1024
const key = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,128}$/)
  .refine((k) => !Object.hasOwn(Object.prototype, k))
const element = z
  .object({
    id: key,
    type: z.enum([
      'rectangle',
      'ellipse',
      'diamond',
      'text',
      'line',
      'arrow',
      'freedraw',
      'image',
      'frame',
      'magicframe',
      'embeddable',
      'iframe',
    ]),
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
    version: z.number().int().nonnegative(),
    versionNonce: z.number().int(),
    isDeleted: z.boolean(),
    index: z.string().max(256).nullable().optional(),
  })
  .passthrough()
const image = z
  .object({
    id: key,
    dataURL: z
      .string()
      .regex(
        /^data:image\/(?:png|jpeg|webp|gif|svg\+xml|avif);base64,[a-zA-Z0-9+/=]+$/,
      ),
    mimeType: z.string().startsWith('image/'),
    created: z.number(),
  })
  .passthrough()
const patch = z.object({
  seq: z.number().int(),
  elements: z.array(element).max(30000),
  files: z.array(image).max(1000),
  background: z
    .string()
    .regex(/^#[\da-fA-F]{3,8}$/)
    .optional(),
})
const newer = (a, b) =>
  !b ||
  a.version > b.version ||
  (a.version === b.version && a.versionNonce < b.versionNonce)
export const emptyScene = () => ({
  type: 'excalidraw',
  version: 2,
  source: 'WikiCrew',
  elements: [],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {},
})

// One authority for both persistent scenes and room membership. No client
// supplies its username, target board, revision or permissions in an edit.
export function boards({
  one,
  profiles,
  nameFor,
  run,
  transaction,
  check,
  hash,
  titleSchema,
}) {
  const ws = new WebSocketServer({
    noServer: true,
    maxPayload: limit,
    perMessageDeflate: false,
  })
  const rooms = new Map()
  const sessions = new Map()
  const lookup = (id) =>
    one(
      "SELECT id,title,owner,visibility,revision,modified,(SELECT displayName FROM profiles WHERE name=docs.owner) AS ownerDisplayName FROM docs WHERE kind='board' AND id=?",
      id,
    )
  const access = (id) =>
    JSON.parse(
      one('SELECT editors FROM board_access WHERE doc=?', id)?.editors ??
        'null',
    )
  const allowed = (board, name) =>
    board.owner === name ||
    (board.visibility === 'team' && (access(board.id)?.includes(name) ?? true))
  const valid = (c) =>
    one(
      "SELECT 1 FROM tokens JOIN docs ON docs.id=? WHERE hash=? AND tokens.kind='web' AND expiry>? AND (visibility='team' OR owner=tokens.name)",
      c.id,
      c.token,
      Date.now(),
    )
  function send(c, obj) {
    if (c.readyState !== WebSocket.OPEN) return
    if (c.bufferedAmount > limit) return c.close(1013)
    if (c.enqueue) c.enqueue(obj)
    else c.send(JSON.stringify(obj))
  }
  function broadcast(id, data, except) {
    for (const c of rooms.get(id) || []) {
      if (c === except) continue
      if (!valid(c)) c.close(4401)
      else send(c, data)
    }
  }
  function presence(id) {
    const members = [...(rooms.get(id) || [])].filter(
      (c) => !c.preview && c.readyState === WebSocket.OPEN,
    )
    broadcast(id, {
      type: 'presence',
      users: members.map(({ client, name, displayName, write }) => ({
        client,
        name,
        displayName,
        write,
      })),
    })
  }
  function settings(id, user, body) {
    const board = lookup(id)
    check(
      board && (board.visibility === 'team' || board.owner === user.name),
      404,
    )
    check(user.kind === 'web' && user.name === board.owner, 403)
    if (body) {
      const title = titleSchema.parse(body.title)
      const editors = z
        .array(z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/))
        .max(500)
        .nullable()
        .parse(body.editors)
      check(
        editors === null ||
          editors.every((n) => one('SELECT 1 FROM users WHERE name=?', n)),
      )
      transaction(() => {
        run(
          'INSERT OR REPLACE INTO board_access VALUES (?,?)',
          id,
          JSON.stringify(editors),
        )
        run(
          'UPDATE docs SET title=?,revision=revision+1,modified=? WHERE id=?',
          title,
          Date.now(),
          id,
        )
      })
      const next = lookup(id)
      for (const c of rooms.get(id) || []) {
        c.write = !c.preview && allowed(next, c.name)
        send(c, { type: 'permission', board: next, write: c.write })
      }
      presence(id)
    }
    const team = profiles().filter((u) => u.name !== user.name)
    return {
      ...lookup(id),
      editors: access(id),
      users: team.map((u) => u.name),
      displayNames: Object.fromEntries(
        team.map((u) => [u.name, u.displayName]),
      ),
    }
  }
  function readScene(id) {
    return JSON.parse(
      Buffer.from(
        one(
          'SELECT content FROM files WHERE doc=? AND path=?',
          id,
          'board.excalidraw',
        ).content,
      ).toString(),
    )
  }
  function persist(c, message) {
    const board = lookup(c.id)
    if (!board) return c.close(4404)
    if (!c.write || !allowed(board, c.name))
      return send(c, { type: 'readonly' })
    const data = patch.parse(message)
    // Merge only changed elements. Deletion markers are retained: a stale
    // browser replaying an offline change cannot silently replace the board.
    const scene = readScene(c.id)
    const byId = new Map(scene.elements.map((e) => [e.id, e]))
    const changed = [],
      files = [],
      conflicts = []
    for (const e of data.elements) {
      const old = byId.get(e.id)
      if (newer(e, old)) {
        if (e.link && !/^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(e.link))
          e.link = null
        byId.set(e.id, e)
        changed.push(e)
      } else if (
        old.version !== e.version ||
        old.versionNonce !== e.versionNonce
      )
        conflicts.push(old)
    }
    for (const f of data.files)
      if (!Object.hasOwn(scene.files, f.id)) {
        scene.files[f.id] = f
        files.push(f)
      }
    const background =
      data.background !== scene.appState.viewBackgroundColor
        ? data.background
        : undefined
    if (changed.length || files.length || background) {
      scene.elements = [...byId.values()].sort((a, b) =>
        a.index === b.index ? 0 : a.index < b.index ? -1 : 1,
      )
      if (background) scene.appState.viewBackgroundColor = background
      const bytes = Buffer.from(JSON.stringify(scene))
      if (bytes.length > limit - 65536 || scene.elements.length > 30000)
        return send(c, { type: 'limit' })
      board.modified = Date.now()
      board.revision++
      transaction(() => {
        run(
          'UPDATE files SET content=? WHERE doc=? AND path=?',
          bytes,
          c.id,
          'board.excalidraw',
        )
        run(
          'UPDATE docs SET revision=?,modified=? WHERE id=?',
          board.revision,
          board.modified,
          c.id,
        )
      })
      broadcast(
        c.id,
        { type: 'patch', board, elements: changed, files, background },
        c,
      )
    }
    send(c, { type: 'saved', board, seq: data.seq, conflicts })
  }
  function leave(c) {
    const room = rooms.get(c.id)
    if (!room?.delete(c)) return
    if (!room.size) rooms.delete(c.id)
    else presence(c.id)
  }
  function join(c, id, name, preview) {
    const board = lookup(id)
    if (!board || (board.visibility !== 'team' && board.owner !== name))
      return c.close(4404)
    c.id = id
    c.name = name
    c.displayName = nameFor(name)
    c.client = randomUUID()
    c.preview = preview === true
    c.write = !c.preview && allowed(board, c.name)
    if (!rooms.has(id)) rooms.set(id, new Set())
    rooms.get(id).add(c)
    send(c, {
      type: 'init',
      board,
      client: c.client,
      name: c.name,
      write: c.write,
      scene: readScene(id),
    })
    presence(id)
  }
  function handle(c, msg) {
    if (msg.type === 'patch') persist(c, msg)
    if (
      msg.type === 'cursor' &&
      !c.preview &&
      Number.isFinite(msg.x) &&
      Number.isFinite(msg.y)
    ) {
      broadcast(
        c.id,
        {
          type: 'cursor',
          client: c.client,
          x: msg.x,
          y: msg.y,
          down: msg.down === true,
        },
        c,
      )
    }
  }
  // HTTPS long polling for hosts without an Upgrade-capable reverse proxy.
  // A session is bound to one login token, not just to an account or board.
  function http(id, user, body) {
    if (body.action === 'open') {
      const board = lookup(id)
      check(
        board && (board.visibility === 'team' || board.owner === user.name),
        404,
      )
      let queue = [],
        wake
      const c = {
        readyState: WebSocket.OPEN,
        token: user.hash,
        bufferedAmount: 0,
        touched: Date.now(),
        enqueue(msg) {
          if (c.preview && msg.type === 'cursor') return
          if (queue.length > 500) return c.close(1013)
          this.bufferedAmount += Buffer.byteLength(JSON.stringify(msg))
          queue.push(msg)
          wake?.()
        },
        drain() {
          const messages = queue
          queue = []
          this.bufferedAmount = 0
          return { messages, client: c.client, code: c.code }
        },
        poll() {
          check(!wake, 409)
          if (queue.length) return c.drain()
          return new Promise((resolve) => {
            const timeout = setTimeout(() => wake?.(), c.preview ? 1300 : 9500)
            wake = () => {
              clearTimeout(timeout)
              wake = null
              resolve(c.drain())
            }
          })
        },
        close(code = 1000) {
          if (c.readyState !== WebSocket.OPEN) return
          c.readyState = WebSocket.CLOSED
          c.code = code
          queue = []
          wake?.()
          sessions.delete(c.client)
          leave(c)
        },
      }
      join(c, id, user.name, body.preview)
      sessions.set(c.client, c)
      return c.drain()
    }
    const c = sessions.get(body.client)
    check(c && c.token === user.hash && c.id === id, 410)
    c.touched = Date.now()
    if (body.action === 'poll') return c.poll()
    if (body.action === 'close') c.close()
    else {
      check(body.action === 'send' && body.message)
      handle(c, body.message)
    }
    return {}
  }
  ws.on('connection', (c, id) => {
    c.alive = true
    c.on('pong', () => {
      c.alive = true
    })
    c.on('error', () => c.terminate())
    const timeout = setTimeout(() => {
      if (!c.name) c.close(4401)
    }, 8000)
    c.on('close', () => {
      clearTimeout(timeout)
      leave(c)
    })
    c.on('message', (buf, binary) => {
      if (c.readyState !== WebSocket.OPEN) return
      try {
        if (binary || (!c.name && buf.length > 1024)) return c.close(4400)
        const msg = JSON.parse(buf.toString())
        if (!c.name) {
          c.token = hash(z.string().max(256).parse(msg.token))
          const user = one(
            "SELECT name FROM tokens WHERE kind='web' AND hash=? AND expiry>?",
            c.token,
            Date.now(),
          )
          if (!user) return c.close(4401)
          return join(c, id, user.name, msg.preview)
        }
        if (!valid(c)) return c.close(4401)
        handle(c, msg)
      } catch (e) {
        if (e instanceof z.ZodError) send(c, { type: 'invalid' })
        else if (e instanceof SyntaxError) c.close(4400)
        else {
          console.error('Board write failed', e.name)
          c.close(1011)
        }
      }
    })
  })
  const timer = setInterval(() => {
    for (const c of sessions.values()) {
      if (!valid(c)) c.close(4401)
      else if (Date.now() - c.touched > 25000) c.close(1001)
    }
    for (const c of ws.clients) {
      if (c.readyState !== WebSocket.OPEN) continue
      if (!c.alive) c.terminate()
      else if (c.name && !valid(c)) c.close(4401)
      else {
        c.alive = false
        c.ping()
      }
    }
  }, 15000)
  timer.unref()
  return {
    settings,
    http,
    rename(name, displayName) {
      for (const [id, room] of rooms) {
        let changed = false
        for (const c of room) {
          if (c.name !== name) continue
          c.displayName = displayName
          changed = true
        }
        if (changed) presence(id)
      }
    },
    remove(id) {
      for (const c of rooms.get(id) || []) c.close(4404)
    },
    revoke() {
      for (const c of sessions.values()) if (!valid(c)) c.close(4401)
      for (const c of ws.clients) if (c.name && !valid(c)) c.close(4401)
    },
    attach(server) {
      server.on('upgrade', (req, socket, head) => {
        const match = /^\/collab\/([a-f0-9-]{36})$/.exec(req.url)
        if (
          !match ||
          ![
            'https://' + req.headers.host,
            'http://' + req.headers.host,
          ].includes(req.headers.origin)
        )
          return socket.destroy()
        ws.handleUpgrade(req, socket, head, (c) =>
          ws.emit('connection', c, match[1]),
        )
      })
    },
    close() {
      clearInterval(timer)
      for (const c of sessions.values()) c.close(1001)
      for (const c of ws.clients) c.terminate()
      ws.close()
    },
  }
}
