import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
export default defineConfig({
  integrations: [
    starlight({
      title: 'Folio',
      defaultLocale: 'root',
      locales: { root: { label: '한국어', lang: 'ko' } },
      pagefind: false,
      components: {
        Header: './src/Empty.astro',
        PageTitle: './src/Empty.astro',
        Footer: './src/Empty.astro',
        ThemeProvider: './src/Light.astro',
      },
    }),
  ],
})
