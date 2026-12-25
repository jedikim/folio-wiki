import { bundledLanguagesInfo } from 'shiki/langs'
import { createHighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import light from '@shikijs/themes/github-light'

const languages = bundledLanguagesInfo.map(({ id, name, aliases = [] }) => ({
  id,
  name,
  aliases,
}))
const byName = new Map()
for (const item of bundledLanguagesInfo)
  for (const key of [item.id, ...(item.aliases || [])])
    byName.set(key.toLowerCase(), item)
const loading = new Map()
let engine
async function highlight(language, text) {
  const grammar = byName.get(language)
  if (!grammar) return []
  engine ??= createHighlighterCore({
    themes: [light],
    engine: createOnigurumaEngine(import('shiki/wasm')),
  })
  const shiki = await engine
  const lang = grammar.id
  if (!loading.has(lang))
    loading.set(lang, shiki.loadLanguage(grammar.import()))
  await loading.get(lang)
  const { tokens, fg } = shiki.codeToTokens(text, { lang, theme: light.name })
  const spans = []
  for (const line of tokens)
    for (const { offset, content, color } of line)
      if (color && color !== fg && content.trim())
        spans.push([offset, offset + content.length, color])
  return spans
}
self.onmessage = async ({ data: { id, language, text } }) => {
  try {
    const result = language ? await highlight(language, text) : languages
    self.postMessage({ id, result })
  } catch {
    // Unsupported grammars and failed chunk loads must leave the source editable.
    self.postMessage({ id, result: [] })
  }
}
