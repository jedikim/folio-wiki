// The client searches rendered text, the server searches Markdown text nodes.
// Retain the occurrence number only as a tie breaker for identical passages.
export function occurrence(text, quote, offset) {
  let matches = 0,
    ordinal = 0
  if (!quote) return {}
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    matches++
    if (i === offset) ordinal = matches
    if (matches > 10000) return {}
  }
  return ordinal ? { matches, ordinal } : {}
}
export function anchorOffset(text, anchor, unchanged = false) {
  const { quote, before, after, offset, matches, ordinal } = anchor
  if (!quote) return -1
  if (unchanged && text.startsWith(quote, offset)) return offset
  let best = -1,
    score = -1,
    count = 0,
    tied = false,
    original = -1,
    originalScore = -1
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    if (++count > 10000) return -1
    let left = 0,
      right = 0
    while (left < before.length && before.at(-1 - left) === text[i - 1 - left])
      left++
    while (
      right < after.length &&
      after[right] === text[i + quote.length + right]
    )
      right++
    const weight = left + right
    if (ordinal === count) {
      original = i
      originalScore = weight
    }
    if (weight > score) {
      score = weight
      best = i
      tied = false
    } else if (weight === score) tied = true
  }
  if (tied) return matches === count && originalScore === score ? original : -1
  if (matches > count && score < Math.min(8, before.length + after.length))
    return -1
  return best
}
