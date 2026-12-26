export function textRange(root, start, length) {
  const range = document.createRange()
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let pos = 0,
    node
  while ((node = nodes.nextNode())) {
    const end = pos + node.length
    if (pos <= start && start < end) range.setStart(node, start - pos)
    if (start + length <= end) {
      range.setEnd(node, start + length - pos)
      return range
    }
    pos = end
  }
}
export function showRange(range, highlight) {
  range.startContainer.parentElement.scrollIntoView({
    behavior: 'instant',
    block: 'center',
  })
  const rect = range.getBoundingClientRect()
  if (rect.top < 80 || rect.bottom > innerHeight)
    window.scrollBy(0, rect.top - innerHeight / 3)
  if (CSS.highlights && window.Highlight)
    CSS.highlights.set(highlight, new Highlight(range))
  else {
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  }
}
