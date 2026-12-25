import {
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
  statSync,
} from 'node:fs'
const { packages } = JSON.parse(readFileSync('package-lock.json'))
const notices = [
  readFileSync('LICENSE', 'utf8'),
  ...['Excalidraw', 'fonts', 'OFL'].map((name) =>
    readFileSync('ops/licenses/' + name + '.txt', 'utf8'),
  ),
  'draw.io v33.0.9 — https://github.com/jgraph/drawio — see /draw/LICENSE and the individual libraries under /draw/.',
]
for (const [dir, meta] of Object.entries(packages)) {
  if (!dir || !existsSync(dir)) continue
  const files = readdirSync(dir).filter(
    (x) =>
      /^(licen[sc]e|notice|copyright)(\.(txt|md))?$/i.test(x) &&
      statSync(dir + '/' + x).isFile(),
  )
  if (files.length)
    notices.push(
      dir.split('node_modules/').pop() +
        ' ' +
        meta.version +
        '\n' +
        files.map((x) => readFileSync(dir + '/' + x, 'utf8')).join('\n'),
    )
}
writeFileSync('dist/NOTICE.txt', notices.join('\n\n-----\n\n'))
