import { refreshQueue } from './refresh.mjs'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { embedding, gemini, models } from './gemini.mjs'
import {
  extract,
  documentTypes,
  extension,
  rank,
  sections,
  sourceText,
  queryText,
  supported,
} from './files.mjs'

const uuid = z.string().uuid()
const file = z.string().min(1).max(768)
const setup = z.object({
  key: uuid,
  model: z.enum(models),
  lang: z.enum(['ko', 'en', 'ja']),
})
const version = z.object({
  doc: uuid,
  revision: z.number().int().positive(),
  path: file,
})
const search = setup.extend({
  mode: z.enum(['search', 'ask']),
  retrieval: z.enum(['hybrid', 'semantic']).default('hybrid'),
  query: z.string().trim().min(1).max(1400),
  sources: z.array(uuid).max(3000).min(1).optional(),
  doc: uuid.optional(),
})
// Only allow read-only retrieval options. The server chooses the requesting
// account's key and the site's default model, never values from an MCP client.
const mcpQuery = search
  .pick({ mode: true, retrieval: true, query: true, doc: true })
  .extend({ lang: z.enum(['ko', 'en', 'ja']).default('ko') })
  .strict()
const changed = '문서 또는 자료가 변경됐습니다. 다시 열어 주세요.'
export function assistant({
  db,
  one,
  all,
  run,
  check,
  getDoc,
  credentials,
  fileIndex,
  notify,
}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_sources(
      id TEXT PRIMARY KEY, doc TEXT NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
      path TEXT NOT NULL, summary TEXT NOT NULL, model TEXT NOT NULL, embedding TEXT NOT NULL,
      created INTEGER NOT NULL, parts TEXT NOT NULL, vectors BLOB NOT NULL, UNIQUE(doc,path));
    CREATE TRIGGER IF NOT EXISTS ai_visibility AFTER UPDATE OF kind,visibility ON docs
      WHEN NEW.visibility != 'team' OR NEW.kind NOT IN ('md','html')
      BEGIN DELETE FROM ai_sources WHERE doc=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS ai_file_delete AFTER DELETE ON files
      BEGIN DELETE FROM ai_sources WHERE doc=OLD.doc AND path=OLD.path; END;
    CREATE TRIGGER IF NOT EXISTS ai_file_write AFTER INSERT ON files
      BEGIN DELETE FROM ai_sources WHERE doc=NEW.doc AND path=NEW.path; END;
    CREATE TRIGGER IF NOT EXISTS ai_file_update AFTER UPDATE ON files
      BEGIN DELETE FROM ai_sources WHERE doc=OLD.doc AND path=OLD.path; END;
  `)
  const eligible = "d.visibility='team' AND d.kind IN ('md','html')"
  const from =
    ' FROM ai_sources a JOIN docs d ON d.id=a.doc JOIN files f ON f.doc=a.doc AND f.path=a.path WHERE ' +
    eligible
  const pending = new Set()
  const limits = new Map()
  const inflight = new Set()
  const searching = new Map()
  function cancel(doc) {
    for (const job of pending) if (job.docs.has(doc)) job.controller.abort()
  }
  function page(id, user) {
    const d = getDoc(uuid.parse(id), user)
    check(
      d.visibility === 'team' && ['md', 'html'].includes(d.kind),
      403,
      '팀 공개 일반 문서만 분석할 수 있습니다.',
    )
    return d
  }
  async function persist(model, x, doc, filePath, input, validate) {
    const { summary, sections: derived } = await model.analyze(input)
    const parts = input.text ? sections(input.text) : derived
    check(
      parts.length <= 160,
      413,
      '분석할 단락이 너무 많습니다. 파일을 나누세요.',
    )
    // Keep actual text passages for text files, model observations for media.
    const entries = [{ text: summary, location: '', summary: true }, ...parts]
    const vectors = await model.vectors(
      entries.map((part) => sourceText(filePath, part)),
    )
    validate()
    const id = randomUUID()
    run(
      'INSERT OR REPLACE INTO ai_sources VALUES(?,?,?,?,?,?,?,?,?)',
      id,
      doc,
      filePath,
      summary,
      x.model,
      embedding,
      Date.now(),
      JSON.stringify(entries),
      Buffer.concat(vectors.map((v) => Buffer.from(v.buffer))),
    )
    return { id, summary }
  }
  const refresh = refreshQueue({
    db,
    one,
    all,
    run,
    check,
    pending,
    inflight,
    cancel,
    index(options, doc, filePath, bytes) {
      options.validate()
      const input = extract(filePath, bytes, check)
      return persist(
        gemini({ ...options, credentials, check }),
        options,
        doc,
        filePath,
        input,
        options.validate,
      )
    },
  })
  const connection = (user) =>
    one(
      'SELECT 1 FROM tokens WHERE hash=? AND expiry>? AND kind=?',
      user.hash,
      Date.now(),
      user.kind,
    )
  return {
    cancel,
    async route(path, user, method, body, res) {
      const owner = user.name
      if (user.kind !== 'web') {
        check(
          user.kind === 'mcp' &&
            method === 'POST' &&
            path === 'ai/query' &&
            ['search', 'ask'].includes(body?.mode),
          403,
        )
        const params = mcpQuery.parse(body)
        const key = credentials.list(owner).keys.find((k) => k.usable)?.id
        check(key, 403, 'Gemini 키를 등록하세요.')
        body = { ...params, key, model: models[0] }
      }
      if (method === 'GET' && path === 'ai/coverage')
        return refresh.coverage(owner)
      if (method === 'GET' && path === 'ai/settings')
        return {
          ...credentials.list(owner),
          models,
          embedding,
          dimensions: 768,
        }
      if (method === 'GET' && path === 'ai/library') {
        return all(
          'SELECT a.id,a.doc,a.path,d.title,d.revision,a.created' +
            from +
            ' ORDER BY d.modified DESC,a.path',
        )
      }
      check(method === 'POST', 405)
      if (path === 'ai/watch') {
        const { enabled, files } = z
          .object({
            enabled: z.boolean(),
            files: z.array(version).min(1).max(3000),
          })
          .parse(body)
        return refresh.configure(
          owner,
          files,
          enabled ? setup.parse(body) : null,
        )
      }
      if (path === 'ai/keys') return credentials.add(owner, body)
      if (path === 'ai/remove') return credentials.remove(owner, body.id)
      if (path === 'ai/files') {
        const d = page(body.doc, user)
        return {
          revision: d.revision,
          files: all(
            `SELECT f.path,length(f.content) AS size,a.id,a.summary,a.model,a.created,length(t.body) AS extracted
        FROM files f LEFT JOIN ai_sources a ON a.doc=f.doc AND a.path=f.path LEFT JOIN file_text t ON t.doc=f.doc AND t.path=f.path WHERE f.doc=? ORDER BY f.path`,
            d.id,
          ).map((f) => {
            const ext = extension(f.path)
            const document = documentTypes.has(ext)
            const textUnavailable =
              document &&
              ext !== 'pdf' &&
              (f.extracted === 0 || f.extracted > 128000)
            return {
              ...f,
              document,
              supported: !textUnavailable && supported(f.path, f.size),
            }
          }),
        }
      }
      if (path === 'ai/forget') {
        const x = version.parse(body),
          d = page(x.doc, user)
        check(d.owner === owner, 403)
        check(d.revision === x.revision, 409, changed)
        run('DELETE FROM ai_watch WHERE doc=? AND path=?', d.id, x.path)
        run('DELETE FROM ai_sources WHERE doc=? AND path=?', d.id, x.path)
        cancel(d.id)
        notify()
        return {}
      }
      check(['ai/test', 'ai/index', 'ai/query'].includes(path), 404)
      const x = setup.parse(body)
      const querying = path === 'ai/query'
      if (querying)
        check((searching.get(owner) || 0) < 4, 429, '잠시 후 다시 시도하세요.')
      else check(!inflight.has(owner), 409, '다른 AI 작업이 진행 중입니다.')
      const now = Date.now()
      const used = (limits.get(owner) || []).filter(
        (time) => now - time < 60000,
      )
      check(used.length < 40, 429, '잠시 후 다시 시도하세요.')
      limits.set(owner, [...used, now])
      const docs = new Map()
      const sourceIds = new Set()
      const controller = new AbortController()
      const job = { docs, controller }
      const abort = () => controller.abort()
      function validate() {
        check(!controller.signal.aborted && connection(user), 409, changed)
        check(
          one('SELECT id FROM ai_keys WHERE owner=? AND id=?', owner, x.key),
          403,
          'Gemini 키를 다시 등록하세요.',
        )
        for (const [id, rev] of docs)
          check(
            one(
              'SELECT 1 FROM docs d WHERE ' +
                eligible +
                ' AND id=? AND revision=?',
              id,
              rev,
            ),
            409,
            changed,
          )
        for (const id of sourceIds)
          check(one('SELECT 1 FROM ai_sources WHERE id=?', id), 409, changed)
      }
      const model = gemini({
        credentials,
        check,
        owner,
        validate,
        ...x,
        signal: controller.signal,
      })
      if (querying) searching.set(owner, (searching.get(owner) || 0) + 1)
      else inflight.add(owner)
      pending.add(job)
      res.once('close', abort)
      try {
        if (path === 'ai/test') {
          await model.vectors([queryText('Wikigent')])
          await model.analyze({ text: 'Wikigent is a wiki.' })
          return { ok: true, embedding, model: x.model }
        }
        if (path === 'ai/index') {
          const { doc, path: filePath, revision } = version.parse(body)
          const d = page(doc, user)
          check(d.owner === owner, 403)
          check(d.revision === revision, 409, changed)
          const meta = one(
            'SELECT length(content) AS size FROM files WHERE doc=? AND path=?',
            doc,
            filePath,
          )
          check(meta, 404)
          check(
            supported(filePath, meta.size),
            413,
            '지원하지 않는 파일 형식이거나 크기 제한을 초과했습니다.',
          )
          docs.set(doc, revision)
          const ext = extension(filePath)
          const indexed =
            documentTypes.has(ext) && ext !== 'pdf'
              ? ((await fileIndex.get(doc, filePath)) ?? '')
              : undefined
          validate()
          const input = extract(
            filePath,
            one(
              'SELECT content FROM files WHERE doc=? AND path=?',
              doc,
              filePath,
            ).content,
            check,
            indexed,
          )
          return await persist(model, x, doc, filePath, input, validate)
        }
        const params = search.parse(body)
        const mcpAnswer = user.kind === 'mcp' && params.mode === 'ask'
        if (params.doc) page(params.doc, user)
        const filter = params.sources && new Set(params.sources)
        const selectFiles = () =>
          all(
            'SELECT a.id,a.doc,a.path,d.title,d.revision,d.entry,a.embedding' +
              from +
              (params.doc ? ' AND a.doc=?' : ''),
            ...(params.doc ? [params.doc] : []),
          ).filter((row) => !filter || filter.has(row.id))
        let files = selectFiles()
        check(!filter || filter.size === files.length, 409, changed)
        check(files.length, 400, '먼저 문서에서 분석할 자료를 선택하세요.')
        // Embed the question before taking a snapshot. Unrelated uploads
        // must not invalidate a search while the provider is responding.
        let vector, warning
        try {
          ;[vector] = await model.vectors([queryText(params.query)])
        } catch (e) {
          if (
            mcpAnswer ||
            params.retrieval === 'semantic' ||
            ![502, 429].includes(e.status)
          )
            throw e
          warning = e.message
        }
        validate()
        files = selectFiles()
        check(files.length, 409, changed)
        const passages = []
        for (const row of files) {
          const item = one(
            'SELECT parts,vectors FROM ai_sources WHERE id=?',
            row.id,
          )
          const parts = JSON.parse(item.parts)
          const values = new Float32Array(
            item.vectors.buffer.slice(
              item.vectors.byteOffset,
              item.vectors.byteOffset + item.vectors.byteLength,
            ),
          )
          for (const [i, part] of parts.entries())
            passages.push({
              ...row,
              ...part,
              vector: values.subarray(768 * i, 768 * (i + 1)),
            })
          check(
            passages.length <= 12000,
            413,
            '분석할 단락이 너무 많습니다. 파일을 나누세요.',
          )
        }
        const hits = rank(
          passages,
          params.query,
          vector,
          !!params.doc || files.length === 1,
          params.retrieval,
        )
        for (const hit of hits) {
          docs.set(hit.doc, hit.revision)
          sourceIds.add(hit.id)
        }
        validate()
        let answer = []
        if (params.mode === 'ask' && hits.length && !warning) {
          try {
            answer = await model.ask(params.query, hits)
          } catch (e) {
            if (mcpAnswer || ![502, 429].includes(e.status)) throw e
            warning = e.message
          }
        }
        validate()
        return {
          ...(mcpAnswer ? { model: x.model } : {}),
          hits,
          answer,
          warning,
          hybrid: !!vector && params.retrieval === 'hybrid',
          retrieval: vector ? params.retrieval : 'keyword',
          fileCount: files.length,
        }
      } finally {
        pending.delete(job)
        if (querying) {
          const left = searching.get(owner) - 1
          if (left) searching.set(owner, left)
          else searching.delete(owner)
        } else inflight.delete(owner)
        res.off('close', abort)
      }
    },
  }
}
