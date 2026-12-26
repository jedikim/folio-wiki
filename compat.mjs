// Data written by the previous release must remain readable. Keep all
// historical identifiers here. Never use these names for display.
import metadata from './compat.json' with { type: 'json' }
export const v1Name = metadata.previousName
export const v1 = v1Name.toLowerCase()
export const oldEnv = (source, key) => source[v1.toUpperCase() + '_' + key]
// Preserve the pattern flags and capture numbering in old Markdown links.
export function compatible(pattern) {
  return new RegExp(
    pattern.source.replaceAll('wikigent', '(?:wikigent|' + v1 + ')'),
    pattern.flags,
  )
}
