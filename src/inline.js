import { compatible, v1 } from '../compat.mjs'
import { imageSchema, linkSchema } from '@milkdown/kit/preset/commonmark'
import { player } from './players'
import { el, btn, modal, close, refresh } from './ui'
import { t } from './i18n'

// Use an inline atom while editing. Outside Wikigent an attachment or
// embedded player is still an ordinary Markdown link.
const fileTitle = 'wikigent-file'
const playerTitle = 'wikigent-player'
const isFile = (title) => title === fileTitle || title === v1 + '-file'
const isPlayer = (title) => title === playerTitle || title === v1 + '-player'
export const linkAtom = (href, label, external = false) => ({
  src: href,
  alt: label,
  title: external ? playerTitle : fileTitle,
})
export const attachment = (attrs) => isFile(attrs.title)
export const embedded = (attrs) => isPlayer(attrs.title) && player(attrs.src)
export const atomToLink = imageSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx)
  return {
    ...base,
    toMarkdown: {
      ...base.toMarkdown,
      runner(state, node, ...args) {
        const { src, alt, title } = node.attrs
        if (attachment(node.attrs) || embedded(node.attrs))
          return state.addNode(
            'link',
            [{ type: 'text', value: alt }],
            undefined,
            { url: src, title },
          )
        return base.toMarkdown.runner(state, node, ...args)
      },
    },
  }
})
export const linkToAtom = linkSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx)
  return {
    ...base,
    parseMarkdown: {
      ...base.parseMarkdown,
      runner(state, node, ...args) {
        if (
          (isFile(node.title) || (isPlayer(node.title) && player(node.url))) &&
          node.children?.length === 1 &&
          node.children[0].type === 'text'
        ) {
          return state.addNode(imageSchema.type(ctx), {
            src: node.url,
            alt: node.children[0].value,
            title: node.title,
          })
        }
        return base.parseMarkdown.runner(state, node, ...args)
      },
    },
  }
})

// Pipe cells cannot contain fenced blocks, line breaks, or unescaped pipes.
// Store the source with the cell, so moving the row moves its source as well.
export function cellBlock(language, source) {
  const encoded = encodeURIComponent(source).replace(
    /[()']/g,
    (c) => '%' + c.charCodeAt(0).toString(16),
  )
  return { src: '#wikigent-block-' + language + ':' + encoded, alt: language }
}
export function readBlock(src) {
  const match = compatible(
    /^#wikigent-block-(mermaid|math|whiteboard|code):(.+)$/,
  ).exec(src)
  if (!match) return
  try {
    return { key: match[1], value: decodeURIComponent(match[2]) }
  } catch {
    return
  }
}
export function urlDialog(insert) {
  const body = modal(t('임베드 URL'))
  const input = el('input')
  input.type = 'url'
  input.placeholder = 'https://…'
  input.setAttribute('aria-label', t('링크 주소'))
  const hint = el('p', 'YouTube · Vimeo · Spotify · SoundCloud · Loom')
  const add = btn(
    t('삽입'),
    'link',
    () => {
      const raw = input.value.trim()
      if (
        !/^https?:\/\/\S+$/i.test(raw) ||
        !URL.canParse(raw) ||
        new URL(raw).username ||
        new URL(raw).password
      )
        throw Error(t('올바른 링크를 입력하세요.'))
      close()
      insert(null, raw)
    },
    'primary',
  )
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      add.click()
    }
  }
  body.append(
    input,
    hint,
    el('p', t('지원하지 않는 주소는 일반 링크로 삽입합니다.')),
    add,
  )
  refresh()
  input.focus()
}
export function playerElement(info, url, protectedPage) {
  const box = el('span', null, 'web-player')
  if (info.audio) box.classList.add('audio')
  const holder = el('span', null, 'player-stage')
  const caption = el('span', null, 'player-caption')
  const site = el('small', info.name)
  const original = el('a', t('원본 열기') + ' ↗')
  original.href = url
  original.rel = 'noreferrer noopener'
  original.target = '_blank'
  caption.append(site, original)
  box.append(holder, caption)
  function mount() {
    const frame = el('iframe')
    frame.title = info.name
    frame.referrerPolicy = 'strict-origin'
    frame.allow = 'encrypted-media; picture-in-picture; fullscreen'
    frame.setAttribute(
      'sandbox',
      'allow-scripts allow-same-origin allow-popups',
    )
    frame.loading = 'lazy'
    frame.src = info.src
    holder.replaceChildren(frame)
    site.textContent = info.name
  }
  // Decrypted URLs must not leave the browser simply because a user unlocks a page.
  if (protectedPage) {
    const load = btn(t('플레이어 열기'), 'film', mount, 'load-player')
    load.prepend(el('strong', info.name))
    holder.append(load)
    site.textContent = t('플레이어를 열면 해당 사이트에 연결됩니다.')
    queueMicrotask(refresh)
  } else mount()
  return box
}
