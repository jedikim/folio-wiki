import { $ } from './ui'

// The controls belong to their node view but are outside document flow.
// Resolve only the innermost target, especially for an image in a cell.
const objectSelector = '.media-block,.block,.board-embed'
export function floatingTools(view) {
  const root = view.dom
  const events = new AbortController()
  const on = (node, type, fn) =>
    node?.addEventListener(type, fn, { capture: true, signal: events.signal })
  let selectedTable,
    tableIntent = false
  let host, bar, timer, frame
  const resize = new ResizeObserver(queue)
  function close() {
    clearTimeout(timer)
    resize.disconnect()
    if (bar) bar.hidden = true
    host = bar = null
    tableIntent = false
  }
  function queue() {
    if (bar && !frame) frame = requestAnimationFrame(position)
  }
  function position() {
    frame = 0
    if (!host || !host.isConnected || !bar.isConnected) return close()
    const viewport = window.visualViewport
    const left = viewport?.offsetLeft || 0
    const right =
      left + (viewport?.width || document.documentElement.clientWidth)
    const top = Math.max(
      viewport?.offsetTop || 0,
      $('#format').getBoundingClientRect().bottom,
      $('#top').getBoundingClientRect().bottom,
    )
    const bottom =
      (viewport?.offsetTop || 0) + (viewport?.height || innerHeight)
    const box = host.getBoundingClientRect()
    const width = bar.offsetWidth,
      height = bar.offsetHeight
    // Prefer the outside edge. If both ends are off-screen, keep the
    // controls available at the end farthest from the active cell.
    let y = box.top - height - 1
    if (y < top + 3) {
      if (box.bottom + height + 4 <= bottom) y = box.bottom + 3
      else {
        const cell = host.querySelector('.current-cell,.selectedCell')
        const row = cell?.getBoundingClientRect()
        y = row && row.top < top + height + 6 ? bottom - height - 4 : top + 3
      }
    }
    const x = host.matches('.milkdown-table-block')
      ? box.left
      : box.right - width
    bar.style.left = Math.max(left + 5, Math.min(x, right - width - 5)) + 'px'
    bar.style.top = y + 'px'
    bar.style.visibility =
      box.bottom <= top ||
      box.top >= bottom ||
      box.right <= left ||
      box.left >= right
        ? 'hidden'
        : 'visible'
  }
  function show(node, tools) {
    clearTimeout(timer)
    if (!tools || (bar === tools && host === node)) return
    close()
    host = node
    bar = tools
    tableIntent = bar.id === 'tableTools'
    bar.hidden = false
    for (const item of [host, bar, root, $('#format')]) resize.observe(item)
    position()
  }
  function object(node) {
    return root.contains(node) && node.closest(objectSelector)
  }
  function showObject(node) {
    show(node, node.querySelector(':scope > .object-tools'))
  }
  function update(table) {
    selectedTable = table
    // ProseMirror can replace the cell DOM when its decoration changes.
    // Follow the selected image across this replacement on the same tap.
    if (host && !host.isConnected && !tableIntent) {
      const selection = view.state.selection
      const replacement = selection.node && view.nodeDOM(selection.from)
      if (replacement?.matches?.(objectSelector)) showObject(replacement)
      else close()
    }
    if (tableIntent && table) show(table.parentElement, table)
    else if (tableIntent && bar) close()
    if (bar) queue()
  }
  function activate(e) {
    if (bar?.contains(e.target)) return
    const node = object(e.target)
    if (node) return showObject(node)
    close()
    if (root.contains(e.target) && e.target.closest('.milkdown-table-block')) {
      tableIntent = true
      // The browser may put the caret in the same cell without dispatching a transaction.
      if (selectedTable?.parentElement?.contains(e.target))
        update(selectedTable)
    }
  }
  on(document, 'focusin', (e) => {
    if (e.target.closest('dialog')) close()
  })
  on(document, 'pointerdown', activate)
  on(root, 'click', activate)
  on(root, 'focusin', (e) => {
    const node = object(e.target)
    if (node) showObject(node)
  })
  on(root, 'pointerover', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons) return
    if (bar?.contains(e.target)) return clearTimeout(timer)
    const node = object(e.target)
    if (node) showObject(node)
  })
  on(root, 'pointerout', (e) => {
    if (
      !host ||
      tableIntent ||
      e.pointerType !== 'mouse' ||
      host.contains(e.relatedTarget)
    )
      return
    clearTimeout(timer)
    timer = setTimeout(() => {
      // A tall diagram scrolls to its source when opened. That layout
      // change can fire pointerout while the user is still editing it.
      if (bar?.querySelector('button[aria-expanded="true"]')) return
      if (!bar?.contains(document.activeElement)) close()
    }, 160)
  })
  on(document, 'keydown', (e) => {
    if (e.key === 'Escape' && bar) {
      if (bar.contains(document.activeElement)) view.focus()
      close()
      return
    }
    if (e.key === 'Tab' || e.key.startsWith('Arrow')) {
      if (root.contains(e.target) && !bar?.contains(e.target)) {
        if (host && !tableIntent) close()
        tableIntent = true
      }
    }
  })
  on(window, 'scroll', queue)
  on(window, 'resize', queue)
  on(window.visualViewport, 'resize', queue)
  on(window.visualViewport, 'scroll', queue)
  on(window, 'blur', (e) => {
    if (e.target === window) close()
  })
  return {
    update,
    destroy() {
      events.abort()
      cancelAnimationFrame(frame)
      close()
    },
  }
}
