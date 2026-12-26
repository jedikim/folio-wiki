// Exclude unused cloud integrations from the self-hosted browser bundle.
// Never print the matching contents. This validates generated files, not user data.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

function inspect(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (
      entry.isSymbolicLink() ||
      /^(?:\.env.*|.*\.(?:env|key|pk8|pem|wcb|sqlite.*|db))$/i.test(entry.name)
    )
      throw Error('Unexpected private file in ' + dir)
    if (entry.isDirectory()) {
      inspect(path)
      continue
    }
    if (!/\.(?:js|mjs|json|html|txt|css|svg|xml|map)$/i.test(path)) continue
    const source = readFileSync(path, 'utf8')
    let output = source
    if (path.startsWith(join('dist', '_astro')) && path.endsWith('.js')) {
      output = output.replace(
        /VITE_APP_FIREBASE_CONFIG:\x60[^`]*\x60/g,
        'VITE_APP_FIREBASE_CONFIG:"{}"',
      )
    }
    if (path.startsWith(join('dist', 'draw')) && path.endsWith('.js')) {
      output = output.replace(
        /TrelloClient\.prototype\.key\s*=\s*['"][a-f0-9]{32}['"]/gi,
        'TrelloClient.prototype.key=""',
      )
    }
    if (
      /AIza[\w-]{35}|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|TrelloClient\.prototype\.key\s*=\s*['"][^'"]+['"]|(?:ghp_|github_pat_)[a-zA-Z0-9_]{35,}/.test(
        output,
      )
    )
      throw Error('Credential pattern detected in ' + path)
    if (output !== source) writeFileSync(path, output)
  }
}
inspect('dist')
