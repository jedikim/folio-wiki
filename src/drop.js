import { t } from './i18n'
import { $, guard } from './ui'

// Read all batches. Chromium returns at most 100 entries per readEntries call.
async function collect(transfer) {
  const items = [...transfer.items].filter((i) => i.kind === 'file')
  const entries = items.map((i) => i.webkitGetAsEntry?.())
  // WebKit may return a FileSystemEntry with no backing path for an in-memory file.
  if (!entries.some((e) => e?.isDirectory)) return [...transfer.files]
  if (entries.some((e) => !e))
    throw Error(t('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.'))
  const files = []
  let bytes = 0
  const single = entries.length === 1 && entries[0].isDirectory
  async function visit(entry, prefix) {
    if (
      entry.name.startsWith('.') ||
      ['node_modules', '__MACOSX'].includes(entry.name)
    )
      return
    const name = prefix + entry.name
    if (entry.isFile) {
      const file = await new Promise((ok, fail) => entry.file(ok, fail))
      if ((bytes += file.size) > 134217728 || files.length >= 3000)
        throw Error(t('문서당 최대 128 MiB, 3,000개 파일까지 가능합니다.'))
      if (prefix)
        Object.defineProperty(file, 'webkitRelativePath', {
          value: single ? name : 'drop/' + name,
        })
      files.push(file)
      return
    }
    const reader = entry.createReader()
    for (;;) {
      const batch = await new Promise((ok, fail) =>
        reader.readEntries(ok, fail),
      )
      if (!batch.length) break
      for (const child of batch) await visit(child, name + '/')
    }
  }
  for (const entry of entries) await visit(entry, '')
  return files
}
export function enableDrop({ active, editing, receive, context, editor }) {
  const cover = $('#dropCover')
  let timer
  function clear() {
    editor()?.clear()
    cover.hidden = true
    document.body.classList.remove('drag-files')
    clearTimeout(timer)
  }
  function isFiles(e) {
    return e.dataTransfer?.types.includes('Files') && active()
  }
  document.addEventListener(
    'dragover',
    (e) => {
      if (!isFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'copy'
      const drop = editor()
      if (drop) {
        cover.hidden = true
        e.dataTransfer.dropEffect = drop.preview(e) ? 'copy' : 'none'
        document.body.classList.add('drag-files')
        clearTimeout(timer)
        timer = setTimeout(clear, 450)
        return
      }
      const owner = $('#modal').open ? $('#modal') : $('#app')
      if (cover.parentNode !== owner) owner.append(cover)
      cover.textContent = editing() ? t('놓아서 첨부') : t('놓아서 가져오기')
      cover.hidden = false
      document.body.classList.add('drag-files')
      clearTimeout(timer)
      timer = setTimeout(clear, 450)
    },
    true,
  )
  document.addEventListener(
    'drop',
    guard(async (e) => {
      if (!isFiles(e)) return
      e.preventDefault()
      e.stopPropagation()
      clear()
      // A link dragged from another app can include a thumbnail file.
      if (
        e.dataTransfer.types.includes('text/uri-list') &&
        editor()?.dropPlayer(e)
      )
        return
      const insert = editor()?.files(e)
      const start = context()
      const files = await collect(e.dataTransfer)
      if (!active() || context() !== start) return
      if (!files.length)
        throw Error(t('파일을 열 수 없습니다. 새로고침 후 다시 시도하세요.'))
      if (
        insert &&
        files.every(
          (file) => !file.webkitRelativePath && !file.name.includes('/'),
        )
      )
        return insert(files)
      await receive(files)
    }),
    true,
  )
  window.addEventListener('dragend', clear)
}
