import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
export default defineConfig({
  vite: {
    worker: { format: 'es' },
    plugins: [
      {
        name: 'wikicrew-local-excalidraw-fonts',
        enforce: 'pre',
        transform(code, id) {
          // The editor appends an esm.sh mirror even with an explicit asset
          // path. Keep both font sources local, including in SVG export.
          if (
            !id.includes('/@excalidraw/excalidraw/dist/prod/') ||
            !code.includes('ASSETS_FALLBACK_URL')
          )
            return
          const local = code.replace(
            /\x60https:\/\/esm\.sh\/\$\{[^;]+?\/dist\/prod\/\x60/,
            "new URL('/board/',window.location.origin).href",
          )
          if (local !== code) return { code: local, map: null }
        },
      },
    ],
  },
  integrations: [
    starlight({
      title: 'WikiCrew',
      favicon: '/favicon.svg',
      head: [
        {
          tag: 'link',
          attrs: {
            rel: 'apple-touch-icon',
            sizes: '180x180',
            href: '/apple-touch-icon.png',
          },
        },
        {
          tag: 'link',
          attrs: {
            rel: 'icon',
            type: 'image/png',
            sizes: '32x32',
            href: '/favicon-32.png',
          },
        },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#073d38' } },
      ],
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
