import './migrate-storage'
import translations from './translations.json'

export const languages = { ko: '한국어', en: 'English', ja: '日本語' }
export const lang = Object.hasOwn(languages, localStorage.wikigentLanguage)
  ? localStorage.wikigentLanguage
  : 'ko'
export function t(key, n) {
  if (!Object.hasOwn(translations, key)) return key
  const value =
    lang === 'ko' ? key : (translations[key]?.[lang === 'en' ? 0 : 1] ?? key)
  return n === undefined ? value : value.replaceAll('{n}', String(n))
}
