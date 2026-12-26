import { compatible, v1 } from '../compat.mjs'
import { TextSelection } from '@milkdown/kit/prose/state'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { isInTable } from '@milkdown/kit/prose/tables'
import { closeHistory } from '@milkdown/kit/prose/history'
import { blockKey, sealBlock, openBlock } from './vault'
import { t } from './i18n'
import { $, btn, el, refresh, toast } from './ui'

export const blockLanguage = 'wikigent-encrypted'
export const isLocked = (language) =>
  language === blockLanguage || language === v1 + '-encrypted'
const inlineLock = '#' + blockLanguage + '-'
export const lockPrefix = compatible(/^#wikigent-encrypted-/)
export const lockAttrs = (cipher) => ({
  src: inlineLock + cipher,
  alt: 'Encrypted',
})

// Never mount decrypted content in the editor, its undo buffer, or the
// review/annotation root. Only render inert text, even for remote images.
function preview(markdown) {
  const tags = {
    paragraph: 'p',
    strong: 'strong',
    emphasis: 'em',
    listItem: 'li',
    blockquote: 'blockquote',
    code: 'pre',
    inlineCode: 'code',
    thematicBreak: 'hr',
    break: 'br',
  }
  function render(n) {
    const tag =
      n.type === 'heading'
        ? 'h' + n.depth
        : n.type === 'list'
          ? n.ordered
            ? 'ol'
            : 'ul'
          : tags[n.type]
    const out = el(tag || 'span', n.value ?? n.alt)
    for (const child of n.children || []) out.append(render(child))
    return out
  }
  const box = el('div', null, 'secret-preview')
  if (markdown.length > 2 * 1024 * 1024) {
    box.append(el('pre', markdown))
    return box
  }
  try {
    for (const node of fromMarkdown(markdown).children) box.append(render(node))
  } catch {
    box.append(el('pre', markdown))
  }
  return box
}

function secretDialog({ packet, initial = '', replace, restore, valid }) {
  if ($('.secret-dialog')) return
  const dialog = el('dialog', null, 'secret-dialog')
  const title = el('h2', packet ? t('암호화 블록') : t('블록 암호화'))
  const head = el('div', null, 'row')
  const body = el('div', null, 'secret-body')
  const error = el('p', null, 'vault-error')
  error.setAttribute('role', 'alert')
  const password = el('input')
  password.type = 'password'
  password.autocomplete = 'off'
  password.autocapitalize = 'off'
  password.spellcheck = false
  password.placeholder = t('비밀번호')
  password.setAttribute('aria-label', t('비밀번호'))
  const reveal = btn(
    t('비밀번호 표시'),
    'eye',
    () => {
      password.type = password.type === 'password' ? 'text' : 'password'
      reveal.setAttribute('aria-pressed', String(password.type === 'text'))
      password.focus()
    },
    'plain',
    true,
  )
  const row = el('div', null, 'row secret-password')
  row.append(password, reveal)
  const text = el('textarea')
  text.rows = 7
  text.autocomplete = 'off'
  text.autocapitalize = 'off'
  text.spellcheck = false
  text.placeholder = t('암호화할 Markdown을 입력하세요.')
  text.setAttribute('aria-label', 'Markdown')
  text.value = initial
  let context,
    running = false,
    original = initial
  const close = () => dialog.close()
  const dismiss = btn(t('닫기'), 'x', close, 'plain', true)
  head.append(title, dismiss)
  dialog.append(head, body, error)
  dialog.setAttribute('aria-label', title.textContent)
  dialog.oncancel = (e) => {
    if (running) e.preventDefault()
  }
  dialog.onclose = () => {
    password.value = text.value = original = initial = ''
    context = null
    dialog.replaceChildren()
    dialog.remove()
  }
  $('#app').append(dialog)
  const actions = el('div', null, 'row secret-actions')
  const submit = btn(
    packet ? t('잠금 해제') : t('암호화'),
    'lock-keyhole',
    run,
    'primary',
  )
  function update() {
    submit.disabled =
      running ||
      (!context && !password.value.trim()) ||
      ((context || !packet) && !text.value.trim())
  }
  function edit() {
    body.replaceChildren(text, actions)
    submit.querySelector('span').textContent = t('암호화하여 저장')
    actions.replaceChildren(btn(t('취소'), null, close, 'plain'), submit)
    update()
    text.focus()
  }
  function show() {
    actions.replaceChildren()
    if (restore)
      actions.append(
        btn(
          t('블록 암호화 해제'),
          null,
          () => {
            if (!valid())
              throw Error(
                t('문서가 변경됐습니다. 새로고침 후 다시 시도하세요.'),
              )
            if (
              !confirm(
                t(
                  '이 블록을 일반 Markdown으로 바꿀까요? 문서와 함께 저장되며 공유받은 사람도 읽을 수 있습니다.',
                ),
              )
            )
              return
            restore(original)
            close()
          },
          'plain danger',
        ),
      )
    if (replace) actions.append(btn(t('편집'), 'pencil', edit, 'plain'))
    actions.append(btn(t('다시 잠그기'), 'lock-keyhole', close, 'primary'))
    body.replaceChildren(preview(original), actions)
    refresh()
    dismiss.focus()
  }
  async function run() {
    if (submit.disabled || running) return
    running = true
    error.textContent = ''
    body.inert = dismiss.disabled = true
    try {
      if (packet && !context) {
        const opened = await openBlock(password.value, packet)
        if (!dialog.open || !valid()) return close()
        context = opened.context
        original = text.value = opened.markdown
        password.value = ''
        show()
      } else {
        const key = context || (await blockKey(password.value))
        const encrypted = await sealBlock(key, text.value)
        if (!dialog.open || !valid())
          throw Error(t('문서가 변경됐습니다. 새로고침 후 다시 시도하세요.'))
        replace(encrypted)
        close()
      }
    } catch (e) {
      error.textContent = e.message
      if (!context) password.select()
    } finally {
      running = false
      body.inert = dismiss.disabled = false
      update()
    }
  }
  text.oninput = password.oninput = update
  password.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      run()
    }
  }
  actions.append(btn(t('취소'), null, close, 'plain'), submit)
  if (!packet) {
    if (initial) {
      dialog.dataset.selection = 'true'
      body.append(
        el('p', t('이전 버전이나 댓글에 이미 저장된 원문은 남습니다.')),
      )
    }
    body.append(text)
  }
  body.append(row)
  if (!packet)
    body.append(
      el(
        'p',
        t(
          '이 블록의 텍스트만 암호화합니다. 첨부파일은 포함되지 않습니다. 비밀번호를 잊으면 복구할 수 없습니다.',
        ),
      ),
    )
  body.append(actions)
  update()
  refresh()
  dialog.showModal()
  ;(packet || initial ? password : text).focus()
  return dialog
}

export function encryptSelection(view, serialize, insert) {
  const { doc, selection, schema } = view.state
  const { $from, $to, from, to } = selection
  const single =
    $from.sameParent($to) &&
    $from.parent.inlineContent &&
    !$from.parent.type.spec.code
  if (isInTable(view.state) && !single)
    return toast(t('표의 내용은 새 암호화 블록에 직접 입력하세요.'))
  const inline =
    single &&
    (isInTable(view.state) ||
      $from.node(-1)?.type.name === 'list_item' ||
      $from.parent.content.size > 0 ||
      $from.parent.type.name !== 'paragraph')
  const initial = selection.empty
    ? ''
    : serialize(
        schema.nodes.doc.create(
          null,
          inline
            ? schema.nodes.paragraph.create(
                null,
                $from.parent.content.cut($from.parentOffset, $to.parentOffset),
              )
            : selection.content().content,
        ),
      ).replace(/\n$/, '')
  return secretDialog({
    initial,
    valid: () => !view.isDestroyed && view.state.doc === doc,
    replace: (cipher) => {
      // Dialog focus can change the selection. Replace exactly the range
      // captured before opening it and never put cleartext in a node attr.
      if (inline) {
        const atom = schema.nodes.image.create(lockAttrs(cipher))
        const tr = closeHistory(view.state.tr).replaceWith(from, to, atom)
        tr.setSelection(TextSelection.create(tr.doc, from + atom.nodeSize))
        view.dispatch(tr.scrollIntoView())
      } else {
        if (!view.state.selection.eq(selection))
          view.dispatch(view.state.tr.setSelection(selection))
        insert(
          schema.nodes.code_block.create(
            { language: blockLanguage },
            schema.text(cipher),
          ),
        )
      }
    },
  })
}

export function lockedBlock(node, view, getPos, parser) {
  const inline = node.isInline
  const packet = inline
    ? node.attrs.src.replace(lockPrefix, '')
    : node.textContent
  const dom = inline
    ? el('span', null, 'locked-block inline-lock')
    : el('div', null, 'locked-block')
  dom.contentEditable = 'false'
  let dialog
  const valid = () => {
    const pos = getPos()
    return (
      !view.isDestroyed && pos != null && view.state.doc.nodeAt(pos) === node
    )
  }
  function replace(content) {
    const pos = getPos()
    const tr = closeHistory(view.state.tr).replaceWith(
      pos,
      pos + node.nodeSize,
      content,
    )
    view.dispatch(tr.scrollIntoView())
  }
  const open = btn(
    t('암호화 블록'),
    'lock-keyhole',
    () => {
      if (!packet.trim())
        return toast(t('비밀번호가 다르거나 데이터가 손상되었습니다.'))
      dialog = secretDialog({
        packet,
        valid,
        replace: view.editable
          ? (cipher) =>
              replace(
                inline
                  ? node.type.create(lockAttrs(cipher))
                  : node.type.create(
                      node.attrs,
                      view.state.schema.text(cipher),
                    ),
              )
          : null,
        restore: view.editable
          ? (markdown) => {
              const parsed = parser()(markdown)
              if (!parsed?.childCount)
                throw Error(t('Markdown을 열 수 없습니다.'))
              if (!inline) return replace(parsed.content)
              if (
                parsed.childCount === 1 &&
                parsed.firstChild.type.name === 'paragraph'
              )
                return replace(parsed.firstChild.content)
              // A cell cannot contain block nodes. Preserve the full source
              // as literal inline Markdown if it has several paragraphs.
              replace(view.state.schema.text(markdown.replace(/\r?\n/g, ' ')))
            }
          : null,
      })
    },
    'plain secret-open',
  )
  if (!inline) open.append(el('small', t('잠금 해제')))
  dom.append(open)
  queueMicrotask(refresh)
  return {
    dom,
    stopEvent: () => true,
    ignoreMutation: () => true,
    destroy() {
      dialog?.close()
    },
  }
}
