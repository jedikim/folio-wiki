const greetings = {
  ko: '첫 문서에 오신 것을 환영합니다.',
  en: 'Welcome to your first page.',
  ja: '最初のページへようこそ。',
}
const buttons = document.querySelectorAll('button[lang]')
for (const button of buttons) {
  button.addEventListener('click', () => {
    document.documentElement.lang = button.lang
    document.querySelector('h1').textContent = greetings[button.lang]
    for (const item of buttons)
      item.setAttribute('aria-pressed', String(button === item))
  })
}
