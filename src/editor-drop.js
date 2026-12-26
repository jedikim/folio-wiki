import { compatible } from '../compat.mjs'
import { TextSelection } from '@milkdown/kit/prose/state'
import { closeHistory } from '@milkdown/kit/prose/history'
import { linkAtom, cellBlock } from './inline'
import { isLocked, lockAttrs } from './locked-block'
import { player } from './players'
import { el, toast, btn, refresh } from './ui'
import { t } from './i18n'

// Browser tabs and links often carry the page title as plain text.
export function transferURL(data) {
  const uri = data
    .getData('text/uri-list')
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith('#'))
  const plain = data.getData('text/plain').trim()
  const html = data.getData('text/html')
  const anchor =
    /^\s*(?:<!--StartFragment-->)?\s*<a\s[^>]*?\bhref=["']([^"']+)["'][^>]*>(?:(?!<a\s)[\s\S])*<\/a>\s*(?:<!--EndFragment-->)?\s*$/i.exec(
      html,
    )
  const href = uri.length === 1 ? uri[0].trim() : plain || ''
  return player(href)
    ? href
    : anchor && player(anchor[1])
      ? anchor[1].replace(/&amp;/gi, '&')
      : href
}

// ProseMirror can replace its DOM during a selection change. Resolve the
// real node position at pointerdown, including inside lists and table cells.
const positions = new WeakMap()
export function movable(view, getPos, nodeView) {
  const { dom } = nodeView
  if (
    !view.editable ||
    !dom.matches(
      '.media-block,.board-embed,.locked-block,.block:has(.embed-preview),.inline-chip',
    )
  )
    return nodeView
  positions.set(dom, getPos)
  dom.classList.add('movable-embed')
  const grip = btn(
    t('미디어 이동'),
    'grip-vertical',
    (e) => e.stopPropagation(),
    'plain move-media',
    true,
  )
  grip.contentEditable = 'false'
  const caption = dom.querySelector('.player-caption')
  if (caption) caption.prepend(grip)
  else dom.prepend(grip)
  queueMicrotask(refresh)
  return nodeView
}

// Anchor the drop to the actual paragraph under the pointer. A browser can
// return the adjacent cell if the pointer lands on padding or a list marker.
function locate(view, e, source) {
  const { clientX: left, clientY: top } = e
  const target = document.elementFromPoint(left, top)
  if (!view.dom.contains(target)) return
  if (target.closest('pre, .object-tools, .milkdown-block-handle')) return
  const { doc, schema } = view.state
  const fence = target.closest('.block,.board-embed,.locked-block')
  const paragraph = target.closest('p,h1,h2,h3,h4,h5,h6')
  // Keep standalone diagrams as ordinary fenced Markdown between blocks.
  // A list or table needs an inline atom at the exact text caret.
  const edge =
    fence && !fence.closest('p,td,th,li')
      ? fence
      : source?.node.isBlock && paragraph?.parentElement === view.dom
        ? paragraph
        : null
  if (edge && view.dom.contains(edge)) {
    const start = view.posAtDOM(
      edge.parentNode,
      Array.prototype.indexOf.call(edge.parentNode.childNodes, edge),
    )
    const node = doc.nodeAt(start)
    if (node?.isBlock) {
      const r = edge.getBoundingClientRect()
      const after = top > r.top + r.height / 2
      return { pos: start + (after ? node.nodeSize : 0), doc, edge, after }
    }
  }
  const block =
    target.closest('p,h1,h2,h3,h4,h5,h6') ??
    target.closest('td,th,li')?.querySelector('p')
  const hit = view.posAtCoords({ left, top })
  let pos = hit?.pos
  if (block && view.dom.contains(block)) {
    const start = view.posAtDOM(block, 0)
    const end = view.posAtDOM(block, block.childNodes.length)
    const rect = block.getBoundingClientRect()
    if (pos == null || pos < start || pos > end)
      pos = left < rect.left + rect.width / 2 ? start : end
    const media = target.closest('.movable-embed')
    if (media && media.parentNode === block) {
      const r = media.getBoundingClientRect()
      const index = Array.prototype.indexOf.call(block.childNodes, media)
      pos = view.posAtDOM(block, index + (left > r.left + r.width / 2 ? 1 : 0))
    }
  }
  if (pos == null) return
  if (!doc.resolve(pos).parent.inlineContent) {
    if (block) return
    pos = TextSelection.near(
      doc.resolve(pos),
      pos === doc.content.size ? -1 : 1,
    ).from
  }
  const point = doc.resolve(pos)
  if (
    !point.parent.inlineContent ||
    !point.parent.canReplaceWith(
      point.index(),
      point.index(),
      schema.nodes.image,
    )
  )
    return
  return { pos, doc, block }
}

export function editorDrop(view, mediaNode) {
  const events = new AbortController()
  const listen = (node, type, cb) =>
    node.addEventListener(type, cb, { capture: true, signal: events.signal })
  const marker = el('div', null, 'drop-caret')
  const outline = el('div', null, 'drop-target')
  marker.hidden = outline.hidden = true
  document.body.append(marker, outline)
  let drag, timer, frame
  function clear() {
    clearTimeout(timer)
    marker.hidden = true
    outline.hidden = true
  }
  function preview(e) {
    clear()
    const point = locate(view, e, drag)
    if (!point) return false
    if (point.edge) {
      const r = point.edge.getBoundingClientRect()
      Object.assign(marker.style, {
        top: (point.after ? r.bottom : r.top) + 'px',
        left: r.left + 'px',
        width: r.width + 'px',
        height: '3px',
      })
      marker.hidden = false
      if (!drag) timer = setTimeout(clear, 450)
      return true
    }
    const { pos, block } = point
    const { top, left, bottom } = view.coordsAtPos(pos)
    // Avoid changing classes on ProseMirror's contentDOM during a native
    // drag. Its mutation observer can replace the drop target mid-drag.
    const highlighted = block?.closest('td,th') || block
    if (highlighted) {
      const box = highlighted.getBoundingClientRect()
      Object.assign(outline.style, {
        left: box.left + 'px',
        top: box.top + 'px',
        width: box.width + 'px',
        height: box.height + 'px',
      })
      outline.hidden = false
    }
    Object.assign(marker.style, {
      width: '3px',
      top: top + 'px',
      left: left + 'px',
      height: Math.max(18, Math.min(60, bottom - top)) + 'px',
    })
    marker.hidden = false
    if (!drag) timer = setTimeout(clear, 450)
    return true
  }
  function insert(point, nodes, source) {
    if (!point || view.isDestroyed || view.state.doc !== point.doc) return
    const tr = closeHistory(view.state.tr)
    if (source) {
      if (
        source.doc !== point.doc ||
        (source.from <= point.pos && point.pos <= source.to)
      )
        return
      tr.delete(source.from, source.to)
    }
    const dest = tr.mapping.map(point.pos)
    const { schema } = view.state
    if (point.edge && nodes[0].isInline)
      nodes = [schema.nodes.paragraph.create(null, nodes)]
    else if (!point.edge && nodes[0].isBlock) {
      const node = nodes[0]
      const key = node.attrs.language.toLowerCase()
      const attrs = isLocked(key)
        ? lockAttrs(node.textContent)
        : cellBlock(key, node.textContent)
      nodes = [schema.nodes.image.create(attrs)]
    }
    tr.insert(dest, nodes)
    const end = dest + nodes.reduce((sum, n) => sum + n.nodeSize, 0)
    // Don't put the next keystroke into a diagram's hidden source.
    if (
      nodes[0].isBlock &&
      (!tr.doc.nodeAt(end) ||
        tr.doc.nodeAt(end).type === schema.nodes.code_block)
    )
      tr.insert(end, schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.near(tr.doc.resolve(end)))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }
  function files(e) {
    const point = locate(view, e)
    return (list) => {
      if (!point || view.isDestroyed || view.state.doc !== point.doc)
        return toast(t('편집할 문단이나 표 셀에 파일을 놓으세요.'))
      insert(point, list.map(mediaNode))
    }
  }
  listen(view.dom, 'dragstart', (e) => {
    if (drag) e.preventDefault()
  })
  listen(view.dom, 'dragover', (e) => {
    if (
      e.dataTransfer?.types.some(
        (type) => type === 'text/uri-list' || type === 'text/plain',
      ) &&
      !view.dragging
    ) {
      e.preventDefault()
      e.stopPropagation()
      preview(e)
    }
  })
  function dropPlayer(e) {
    const raw = transferURL(e.dataTransfer)
    const info = player(raw)
    clear()
    if (!info) return false
    e.preventDefault()
    e.stopImmediatePropagation()
    const atom = view.state.schema.nodes.image.create(
      linkAtom(raw, info.name, true),
    )
    let range
    const { doc, selection } = view.state
    if (
      view.dragging?.move &&
      !selection.empty &&
      selection.$from.sameParent(selection.$to) &&
      doc.textBetween(selection.from, selection.to, '', '\uFFFC') === raw
    )
      range = { doc, from: selection.from, to: selection.to }
    insert(locate(view, e), [atom], range)
    view.dragging = null
    return true
  }
  listen(view.dom, 'drop', dropPlayer)
  // Direct image dragging and a touch-friendly grip on media with native
  // controls use the same transaction. No upload, URL rewrite or second copy.
  function stop() {
    cancelAnimationFrame(frame)
    document.body.classList.remove('moving-object')
    drag = null
    clear()
  }
  listen(view.dom, 'pointerdown', (e) => {
    if (e.button !== 0 || e.isPrimary === false) return
    // Editable anchors are ordinarily text selections. A pointer drag
    // converts just that anchor to a player and moves it in one undo step.
    const anchor = e.target.closest('a')
    if (
      anchor &&
      !anchor.closest('.movable-embed') &&
      e.pointerType !== 'touch' &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey
    ) {
      const info = player(anchor.href)
      if (!info) return
      const from = view.posAtDOM(anchor, 0)
      const to = view.posAtDOM(anchor, anchor.childNodes.length)
      if (to <= from) return
      const node = view.state.schema.nodes.image.create(
        linkAtom(anchor.href, info.name, true),
      )
      drag = {
        doc: view.state.doc,
        node,
        from,
        to,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
      }
      e.preventDefault()
      return
    }
    const grip = e.target.closest('.move-media')
    const host = e.target.closest('.movable-embed')
    if (!host || e.target.closest('.object-tools, a, pre, .load-player')) return
    if (
      !grip &&
      (e.pointerType === 'touch' ||
        !e.target.closest(
          'img,video,.file-chip,.embed-preview,.player-caption,.board-embed,.secret-open,.inline-chip',
        ))
    )
      return
    if (
      !grip &&
      e.target.matches('video') &&
      e.clientY > e.target.getBoundingClientRect().bottom - 48
    )
      return
    const from = positions.get(host)?.()
    if (from == null) return
    const doc = view.state.doc,
      node = doc.nodeAt(from)
    if (
      !node ||
      (node.type !== view.state.schema.nodes.image &&
        !(
          node.type === view.state.schema.nodes.code_block &&
          compatible(/^(mermaid|math|whiteboard|wikigent-encrypted)$/i).test(
            node.attrs.language,
          )
        ))
    )
      return
    drag = {
      doc,
      node,
      from,
      to: from + node.nodeSize,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
    }
    if (grip || !e.target.matches('video')) e.preventDefault()
  })
  function scroll() {
    if (!drag?.active) return
    const y = drag.pointer.clientY
    const dy = y < 78 ? -12 : y > innerHeight - 50 ? 12 : 0
    if (dy) {
      window.scrollBy(0, dy)
      preview(drag.pointer)
    }
    frame = requestAnimationFrame(scroll)
  }
  listen(window, 'pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    drag.pointer = e
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return
      drag.active = true
      document.body.classList.add('moving-object')
      if (view.dom.isConnected && e.buttons)
        view.dom.setPointerCapture(e.pointerId)
      scroll()
    }
    e.preventDefault()
    preview(e)
  })
  listen(window, 'pointerup', (e) => {
    if (!drag || drag.id !== e.pointerId) return
    const source = drag
    const point = source.active && locate(view, e, source)
    stop()
    if (!source.active) return
    e.preventDefault()
    e.stopImmediatePropagation()
    insert(point, [source.node], source)
  })
  listen(window, 'pointercancel', stop)
  listen(window, 'blur', (e) => {
    if (e.target === window) stop()
  })
  listen(window, 'keydown', (e) => {
    if (e.key === 'Escape') stop()
  })
  listen(window, 'dragend', stop)
  return {
    files,
    dropPlayer,
    preview,
    clear,
    destroy() {
      events.abort()
      stop()
      marker.remove()
      outline.remove()
    },
  }
}
