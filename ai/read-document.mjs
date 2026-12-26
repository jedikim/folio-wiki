// Short-lived reader. Only the file and its extension cross the process
// boundary. Never give parsers service credentials, user paths, or URLs.
import { extractBytes } from '@kreuzberg/node'
import { unzipSync } from 'fflate'
import mime from 'mime-types'
import { parse } from 'parse5'

const type = process.argv[2]
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const data = Buffer.concat(chunks)

function xmlText() {
  const match =
    type === 'odp' ? /^content\.xml$/ : /^Contents\/section\d+\.xml$/
  let remaining = 8 * 1024 * 1024,
    count = 0
  const zip = unzipSync(data, {
    filter(entry) {
      if (!match.test(entry.name)) return false
      remaining -= Math.max(entry.size, entry.originalSize)
      if (remaining < 0 || ++count > 128) throw Error()
      return true
    },
  })
  return Object.keys(zip)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((path) => {
      const body = new TextDecoder().decode(zip[path])
      const out = [],
        stack = [parse(body)]
      while (stack.length) {
        const n = stack.pop()
        if (n.nodeName === '#text') out.push(n.value)
        if (n.childNodes)
          for (let i = n.childNodes.length - 1; i >= 0; i--)
            stack.push(n.childNodes[i])
      }
      return out.join(' ')
    })
    .join('\n')
}
try {
  const mediaType = type === 'hwp' ? 'application/x-hwp' : mime.lookup(type)
  const text =
    type === 'odp' || type === 'hwpx'
      ? xmlText()
      : (
          await extractBytes(data, mediaType, {
            useCache: false,
            disableOcr: true,
            outputFormat: 'plain',
            maxArchiveDepth: 1,
            securityLimits: {
              maxArchiveSize: 48 * 1024 * 1024,
              maxCompressionRatio: 250,
              maxFilesInArchive: 2500,
              maxNestingDepth: 90,
              maxXmlDepth: 90,
              maxContentSize: 32 * 1024 * 1024,
              maxTableCells: 250000,
            },
          })
        ).content
  if (text) process.stdout.write(text.slice(0, 512001))
} catch {
  process.exitCode = 1
}
