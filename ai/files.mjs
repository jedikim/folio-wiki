import { compatible } from '../compat.mjs'
import { parse } from 'parse5'
import { unzipSync } from 'fflate'
import { fold } from '../search.mjs'

const media = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  wav: 'audio/wav',
  mp3: 'audio/mp3',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  mov: 'video/mov',
  webm: 'video/webm',
  mpeg: 'video/mpeg',
  mpg: 'video/mpeg',
  avi: 'video/avi',
  m4a: 'audio/m4a',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
  wmv: 'video/wmv',
  flv: 'video/x-flv',
  m4v: 'video/mp4',
  opus: 'audio/opus',
  '3gp': 'video/3gpp',
}
const textual = new Set(
  'md markdown txt csv tsv html htm json xml yaml yml js ts jsx tsx css py java sql log rst go rs sh rb c cpp h toml jsonl ndjson ini conf cfg properties srt vtt ass tex org adoc asciidoc ipynb svg drawio mmd mermaid graphql gql swift kt kts scala cs php lua r dart groovy pl ps1 bat cmd bash zsh vue svelte astro mjs cjs scss less hpp cc hh hs erl clj zig diff patch dockerfile makefile gradle mdx rmd vcs ics vcf'.split(
    ' ',
  ),
)
const office = new Set(['docx', 'pptx', 'xlsx'])
export const documentTypes = new Set(
  'pdf doc docx docm xls xlsx xlsm xlsb ppt pps pptx pptm rtf odt ods odp epub eml msg hwp hwpx'.split(
    ' ',
  ),
)
export const extension = (path) =>
  path.split('/').pop().split('.').pop().toLowerCase()
export function supported(path, size) {
  const ext = extension(path)
  if (!size) return false
  if (['html', 'htm'].includes(ext)) return size <= 12 * 1024 * 1024
  return Object.hasOwn(media, ext) || documentTypes.has(ext)
    ? size <= 12 * 1024 * 1024
    : textual.has(ext) && size <= 512 * 1024
}
function htmlText(s) {
  const out = []
  const stack = [parse(s)]
  while (stack.length) {
    const n = stack.pop()
    if (
      ['script', 'style', 'head', 'template', 'noscript', 'svg'].includes(
        n.tagName,
      )
    )
      continue
    if (n.nodeName === '#text') out.push(n.value)
    else if (n.childNodes)
      for (let i = n.childNodes.length - 1; i >= 0; i--)
        stack.push(n.childNodes[i])
  }
  return out.join('\n')
}
// OOXML text only. No file extraction to disk, external links or macros.
function officeText(ext, bytes) {
  const accept = {
    docx: /^word\/document\.xml$/,
    pptx: /^ppt\/slides\/slide\d+\.xml$/,
    xlsx: /^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/,
  }[ext]
  let budget = 5 * 1024 * 1024,
    count = 0
  const zip = unzipSync(bytes, {
    filter: (f) => {
      if (!accept.test(f.name)) return false
      budget -= Math.max(f.originalSize, f.size)
      if (budget < 0 || ++count > 256) throw Error()
      return true
    },
  })
  const decode = (body) =>
    body.replace(/<[^>]{0,1200}>/g, '').replace(
      /&(?:lt|gt|quot|apos|amp);/g,
      (c) =>
        ({
          '&lt;': '<',
          '&gt;': '>',
          '&quot;': '"',
          '&apos;': "'",
          '&amp;': '&',
        })[c],
    )
  const read = (p) => new TextDecoder().decode(zip[p])
  const shared = 'xl/sharedStrings.xml'
  const strings = zip[shared]
    ? Array.from(read(shared).matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g), (m) =>
        decode(m[1]),
      )
    : []
  return Object.keys(zip)
    .filter((p) => p !== shared)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((path) => {
      let body = read(path)
      if (ext === 'xlsx')
        body = body.replace(
          /<c\b([^>]*)>([\s\S]*?)<\/c>/g,
          (_, attrs, value) => {
            const inner = decode(value.replace(/<f\b[^>]*>[\s\S]*?<\/f>/g, ''))
            return (
              (/\bt="s"/.test(attrs) ? strings[Number(inner)] || '' : inner) +
              '\t'
            )
          },
        )
      return path + '\n' + decode(body.replace(/<\/(w:p|a:p|row)>/g, '\n'))
    })
    .join('\n')
}

export function clean(text) {
  // Keep offsets for references. Exclude entire nested secret fences, including
  // malformed ones. Never pass raw encrypted blocks or CC metadata to a model.
  const lines = text
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, (s) => s.replace(/[^\n]/g, ''))
    .split('\n')
  let fence
  return lines
    .map((line) => {
      if (fence) {
        if (line.replace(/^[\s>]+/, '').startsWith(fence)) fence = null
        return ''
      }
      line = line.replace(
        compatible(/!\[Encrypted\]\(#wikigent-encrypted-[^\s)]*\)/gi),
        '',
      )
      const start = line.match(
        compatible(/(`{3,}|~{3,})\s*wikigent-encrypted/i),
      )
      if (start) fence = start[1]
      if (fence || compatible(/wikigent-encrypted|WC1:|\[\/?CC\]/i).test(line))
        return ''
      line = line.replace(
        compatible(/#wikigent-block-(?:mermaid|math|code):([^\s)]{1,100000})/g),
        (_, value) => {
          try {
            return decodeURIComponent(value).replace(/\s+/g, ' ')
          } catch {
            return ''
          }
        },
      )
      return line.replace(/data:[^\s()]*;base64,[\w+/=]+/gi, '').trimEnd()
    })
    .join('\n')
}
export function extract(path, bytes, check, indexedText) {
  check(
    supported(path, bytes.length) && bytes.length > 0,
    400,
    '지원하지 않는 파일 형식이거나 크기 제한을 초과했습니다.',
  )
  const ext = extension(path)
  if (Object.hasOwn(media, ext))
    return {
      inlineData: {
        mimeType: media[ext],
        data: Buffer.from(bytes).toString('base64'),
      },
    }
  let text
  try {
    text =
      indexedText !== undefined
        ? indexedText
        : office.has(ext)
          ? officeText(ext, bytes)
          : new TextDecoder('utf8', { fatal: true }).decode(bytes)
    if (['htm', 'html'].includes(ext)) text = htmlText(text)
    text = clean(text)
  } catch {
    check(false, 400, '파일에서 텍스트를 읽을 수 없습니다.')
  }
  check(
    text.trim() && !text.includes('\0'),
    400,
    '파일에서 텍스트를 읽을 수 없습니다.',
  )
  check(
    text.length <= 128000,
    413,
    '텍스트가 128,000자를 넘습니다. 나누어 첨부하세요.',
  )
  return { text }
}

export function sections(text) {
  const rows = []
  let section = '',
    lineNo = 0
  for (const line of text.split('\n')) {
    lineNo++
    const heading = line.match(/^#{1,6}\s+(.+)/)
    if (heading) section = heading[1].slice(0, 80)
    for (let i = 0; i < line.length; i += 1200) {
      const value = line.slice(i, i + 1200).trim()
      if (!value) continue
      const last = rows.at(-1)
      if (!last || heading || last.text.length + value.length >= 1400) {
        rows.push({ line: lineNo, location: section, text: value })
      } else last.text += '\n' + value
    }
  }
  return rows
}

export const queryText = (q) => 'task: search result | query: ' + q
export const sourceText = (title, part) =>
  'title: ' + title + ' | text: ' + part.location + ' ' + part.text

// Exact substring and short Korean words supplement cosine ranking. Fuse
// ranks, since lexical scores and embedding similarities have different scales.
export function rank(rows, q, vector, scoped, retrieval = 'hybrid') {
  const query = fold(q)
  const terms = [...new Set(query.match(/[\p{L}\p{N}_]+/gu) || [])].slice(0, 36)
  const words = terms
    .filter(
      (t) =>
        t.length > 1 &&
        !/^(the|where|what|who|are|this|that|and|for|how|we|do|is|to|in|it|on|of|can|which|with|어디|무엇|있는|있어|어떤|알려줘|뭐야|어떻게)$/.test(
          t,
        ),
    )
    .map((t) =>
      t.replace(
        /(?<=[가-힣]{2})(?:이란|에서|으로|은|는|이|가|을|를|의|에|와|과)$/u,
        '',
      ),
    )
  const scored = rows.map((row) => {
    const name = fold(row.title + ' ' + row.path + ' ' + row.location)
    const body = fold(row.text)
    let lexical =
      (name.includes(query) ? 8 : 0) + (body.includes(query) ? 12 : 0)
    for (const w of words)
      lexical += (name.includes(w) ? 1 : 0) + (body.includes(w) ? 2 : 0)
    let similarity = 0
    if (vector)
      for (let i = 0; i < vector.length; i++)
        similarity += vector[i] * row.vector[i]
    return { row, lexical, similarity, score: 0 }
  })
  for (const [field, filtered] of [
    [
      'lexical',
      retrieval === 'semantic' ? [] : scored.filter((r) => r.lexical > 0),
    ],
    [
      'similarity',
      vector ? scored.filter((r) => scoped || r.similarity > 0.28) : [],
    ],
  ]) {
    filtered
      .sort((a, b) => b[field] - a[field] || b.similarity - a.similarity)
      .slice(0, 50)
      .forEach(
        (r, i) => (r.score += (field === 'similarity' ? 1.3 : 1) / (20 + i)),
      )
  }
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.similarity - a.similarity)
    .slice(0, 10)
    .map(({ row }) => {
      const { vector, ...info } = row
      return info
    })
}
