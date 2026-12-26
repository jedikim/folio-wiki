import { v1 } from '../compat.mjs'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'
import { btn, close, el, modal } from './ui'
import { t } from './i18n'

let worker,
  sequence = 0
const requests = new Map()
function query(language, text) {
  if (!worker) {
    worker = new Worker(new URL('./syntax-worker.js', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = ({ data: { id, result } }) => {
      requests.get(id)?.(result)
      requests.delete(id)
    }
    worker.onerror = () => {
      for (const resolve of requests.values()) resolve([])
      requests.clear()
      worker.terminate()
      worker = null
    }
  }
  const id = ++sequence
  return new Promise((resolve) => {
    requests.set(id, resolve)
    worker.postMessage({ id, language, text })
  })
}

// Color ranges are view-only. Never write HTML into editable DOM or into Markdown.
const plugin = new PluginKey('wikigentSyntax')
export const syntax = $prose(
  () =>
    new Plugin({
      key: plugin,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          return (
            tr.getMeta(plugin) ??
            (tr.docChanged ? set.map(tr.mapping, tr.doc) : set)
          )
        },
      },
      props: {
        decorations(state) {
          return this.getState(state)
        },
      },
      view(view) {
        const cache = new WeakMap()
        let timer,
          dead = false
        async function paint() {
          const { doc } = view.state
          const jobs = []
          doc.descendants((node, pos) => {
            if (node.type.name !== 'code_block') return
            const lang = (node.attrs.language || '').toLowerCase()
            if (
              !lang ||
              [
                'mermaid',
                'math',
                'whiteboard',
                'wikigent-encrypted',
                v1 + '-encrypted',
                'text',
                'plaintext',
                'txt',
              ].includes(lang) ||
              !node.content.size ||
              node.content.size > 100000
            )
              return false
            if (!cache.has(node)) cache.set(node, query(lang, node.textContent))
            jobs.push(
              cache.get(node).then((spans) =>
                spans.map(([start, end, color]) =>
                  Decoration.inline(pos + 1 + start, pos + 1 + end, {
                    style: 'color:' + color,
                    class: 'code-token',
                  }),
                ),
              ),
            )
            return false
          })
          const ranges = (await Promise.all(jobs)).flat()
          if (dead || view.state.doc !== doc) return
          if (view.composing) return schedule()
          if (
            !ranges.length &&
            plugin.getState(view.state) === DecorationSet.empty
          )
            return
          view.dispatch(
            view.state.tr
              .setMeta(plugin, DecorationSet.create(doc, ranges))
              .setMeta('addToHistory', false),
          )
        }
        function schedule() {
          clearTimeout(timer)
          timer = setTimeout(paint, 100)
        }
        schedule()
        return {
          update(view, prev) {
            if (prev.doc !== view.state.doc) schedule()
          },
          destroy() {
            dead = true
            clearTimeout(timer)
          },
        }
      },
    }),
)

const popular = [
  'javascript',
  'typescript',
  'python',
  'java',
  'c',
  'cpp',
  'csharp',
  'go',
  'rust',
  'kotlin',
  'swift',
  'php',
  'ruby',
  'shellscript',
  'sql',
  'html',
  'css',
  'json',
  'yaml',
  'markdown',
]
export async function chooseLanguage(current, apply) {
  const box = modal(t('코드 언어'))
  const search = el('input')
  search.type = 'search'
  search.placeholder = t('언어 검색')
  search.setAttribute('aria-label', search.placeholder)
  const list = el('div', null, 'code-languages')
  box.append(search, list)
  search.focus()
  const all = await query()
  if (!list.isConnected) return
  const rank = (id) =>
    popular.includes(id) ? popular.indexOf(id) : popular.length
  const choices = all
    .filter((x) => x.id !== 'mermaid')
    .sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))
  choices.unshift({
    id: '',
    name: t('일반 텍스트'),
    aliases: ['plain', 'text', 'plaintext', 'txt'],
  })
  function render() {
    const value = search.value.trim()
    const term = value.toLowerCase()
    const matches = choices.filter(({ id, name, aliases }) =>
      [id, name, ...aliases].some((s) => s.toLowerCase().includes(term)),
    )
    const exact = ({ id, name, aliases }) =>
      [id, name.toLowerCase(), ...aliases].includes(term)
    if (term) matches.sort((a, b) => Number(exact(b)) - Number(exact(a)))
    if (
      !matches.some(exact) &&
      /^[\w+#.-]{1,48}$/.test(value) &&
      !['whiteboard', 'mermaid', 'math'].includes(term)
    )
      matches.push({ id: value, name: value, aliases: [] })
    list.replaceChildren()
    for (const { id, name, aliases } of matches) {
      const item = btn(
        name,
        null,
        () => {
          close()
          apply(id)
        },
        'plain',
      )
      item.dataset.language = id
      item.setAttribute(
        'aria-pressed',
        String([id, ...aliases].includes(current.toLowerCase())),
      )
      item.append(el('small', id))
      list.append(item)
    }
    if (!matches.length) list.append(el('p', t('검색 결과가 없습니다')))
    list.scrollTop = 0
  }
  search.oninput = render
  search.onkeydown = list.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter' && e.target === search) {
      e.preventDefault()
      list.querySelector('button')?.click()
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next =
        e.key === 'ArrowDown'
          ? e.target === search
            ? list.firstElementChild
            : e.target.nextElementSibling
          : e.target === search
            ? list.lastElementChild
            : e.target.previousElementSibling
      ;(next || search).focus()
    }
  }
  render()
}
