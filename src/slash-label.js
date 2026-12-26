import { lang, t } from './i18n'

// Crepe filters the visible label. Keep the English command searchable in
// every locale, including commands whose toolbar names differ from the alias.
export function slashLabel(english, local) {
  return lang === 'en' || english === local ? english : english + ' · ' + local
}
const names = {
  whiteboard: 'Whiteboard',
  date: 'Date and time',
  status: 'Status',
  page: 'Link to page',
  image: 'Image',
  video: 'Video',
  file: 'File attachment · PDF',
  embed: 'Embed URL · YouTube',
  drawio: 'Drawio',
  math: 'Math',
  encrypt: 'Encrypt',
  task: 'Task list',
  bullet: 'Bullet list',
  ordered: 'Ordered list',
  indent: 'Indent',
  outdent: 'Outdent',
  table: 'Table',
  code: 'Code block',
  link: 'Link',
  quote: 'Quote',
  divider: 'Divider',
}
export function commandLabel(label, alias) {
  const id = alias.split(' ')[0]
  const english = /^h[1-6]$/.test(id) ? 'Heading ' + id[1] : names[id] || label
  return slashLabel(english, label)
}
export function slashGroups() {
  const item = (en, key) => ({ label: slashLabel(en, t(key)) })
  return {
    textGroup: {
      ...item('Text', '텍스트'),
      text: item('Plain text', '일반 텍스트'),
      ...Object.fromEntries(
        Array.from({ length: 6 }, (_, i) => [
          'h' + (i + 1),
          {
            label: slashLabel('Heading ' + (i + 1), t('제목') + ' ' + (i + 1)),
          },
        ]),
      ),
      quote: item('Quote', '인용문'),
      divider: item('Divider', '구분선'),
    },
    listGroup: {
      ...item('List', '목록'),
      bulletList: item('Bullet list', '글머리 목록'),
      orderedList: item('Ordered list', '번호 목록'),
      taskList: item('Task list', '체크리스트'),
    },
    advancedGroup: {
      ...item('More', '고급'),
      table: item('Table', '표'),
      codeBlock: item('Code block', '코드 블록'),
    },
  }
}
