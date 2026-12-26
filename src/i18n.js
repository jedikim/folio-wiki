import { lang, languages, t } from './locale'
export { lang, t }

// Only the initial application shell is localized. Document text, assets and filenames
// are never sent to a translation service or processed by this traversal.
const shell = document.getElementById('app')
document.documentElement.lang = lang
document.querySelector('main').lang = lang
const walk = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT)
while (walk.nextNode()) {
  const text = walk.currentNode
  const key = text.data.trim()
  if (key) text.data = text.data.replace(key, t(key))
}
for (const el of shell.querySelectorAll('[title],[aria-label],[placeholder]')) {
  for (const key of ['title', 'aria-label', 'placeholder']) {
    if (el.hasAttribute(key)) el.setAttribute(key, t(el.getAttribute(key)))
  }
}
const skipLink = document.querySelector('.sl-skip-link')
if (skipLink) skipLink.textContent = t('콘텐츠로 이동')
document.title = t('Wikigent · 팀 문서함')
for (const slot of shell.querySelectorAll('.language')) {
  const select = document.createElement('select')
  select.setAttribute('aria-label', t('언어'))
  for (const [code, label] of Object.entries(languages))
    select.add(new Option(label, code, false, lang === code))
  select.onchange = () => {
    localStorage.wikigentLanguage = select.value
    location.reload()
  }
  slot.append(select)
}
