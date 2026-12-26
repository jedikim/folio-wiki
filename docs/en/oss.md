# Open-source components

[Wikigent](../../README.en.md) · [한국어](../ko/oss.md)

Wikigent uses the [MIT license](../../LICENSE). This list covers [direct dependencies](../../package.json) including build and browser packages. Versions and license metadata come from [the lockfile](../../package-lock.json). The server uses SQLite built into Node.js.

| Package | Version | License metadata | Purpose |
| --- | --- | --- | --- |
| [@aws-sdk/client-s3](https://www.npmjs.com/package/@aws-sdk/client-s3) | 3.1197.0 | Apache-2.0 | S3 compatible object storage |
| [@aws-sdk/lib-storage](https://www.npmjs.com/package/@aws-sdk/lib-storage) | 3.1197.0 | Apache-2.0 | Multipart snapshot upload |
| [@kreuzberg/node](https://www.npmjs.com/package/@kreuzberg/node) | 4.10.2 | MIT | Local document extraction |
| [fflate](https://www.npmjs.com/package/fflate) | 0.8.4 | MIT | ZIP handling |
| [mdast-util-from-markdown](https://www.npmjs.com/package/mdast-util-from-markdown) | 2.1.0 | MIT | Markdown syntax tree |
| [mime-types](https://www.npmjs.com/package/mime-types) | 3.0.2 | MIT | File content types |
| [parse5](https://www.npmjs.com/package/parse5) | 8.1.1 | MIT | Static HTML parsing |
| [ws](https://www.npmjs.com/package/ws) | 8.23.4 | MIT | Whiteboard WebSockets |
| [zod](https://www.npmjs.com/package/zod) | 4.6.7 | MIT | Runtime schema validation |
| [@astrojs/markdown-remark](https://www.npmjs.com/package/@astrojs/markdown-remark) | 7.4.0 | MIT | Markdown processing |
| [@astrojs/starlight](https://www.npmjs.com/package/@astrojs/starlight) | 0.43.4 | MIT | Page shell |
| [@excalidraw/excalidraw](https://www.npmjs.com/package/@excalidraw/excalidraw) | 0.18.1 | MIT | Collaborative whiteboard editor |
| [@floating-ui/dom](https://www.npmjs.com/package/@floating-ui/dom) | 1.8.1 | MIT | Contextual tool positioning |
| [@mermaid-js/plugin-hand-drawn](https://www.npmjs.com/package/@mermaid-js/plugin-hand-drawn) | 13.0.0 | MIT | Hand-drawn diagram styles |
| [@milkdown/crepe](https://www.npmjs.com/package/@milkdown/crepe) | 7.27.0 | MIT | Visual Markdown editor |
| [@milkdown/kit](https://www.npmjs.com/package/@milkdown/kit) | 7.27.0 | MIT | Editor schemas, commands and plugins |
| [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk) | 1.32.3 | MIT | Local stdio MCP server |
| [@playwright/test](https://www.npmjs.com/package/@playwright/test) | 1.66.1 | Apache-2.0 | Browser regression tests |
| [@shikijs/themes](https://www.npmjs.com/package/@shikijs/themes) | 4.8.2 | MIT | Code highlighting themes |
| [astro](https://www.npmjs.com/package/astro) | 7.5.3 | MIT | Static web build |
| [cookie](https://www.npmjs.com/package/cookie) | 2.0.2 | MIT | Cookie parsing utilities |
| [diff](https://www.npmjs.com/package/diff) | 9.0.0 | BSD-3-Clause | Revision comparison |
| [hash-wasm](https://www.npmjs.com/package/hash-wasm) | 4.13.0 | MIT | Browser Argon2id key derivation |
| [jodit](https://www.npmjs.com/package/jodit) | 4.22.4 | MIT | Visual HTML editor |
| [katex](https://www.npmjs.com/package/katex) | 0.19.1 | MIT | Math rendering |
| [lucide](https://www.npmjs.com/package/lucide) | 1.96.0 | ISC | Interface icons |
| [mermaid](https://www.npmjs.com/package/mermaid) | 13.0.0 | MIT | Diagrams from text |
| [pdfjs-dist](https://www.npmjs.com/package/pdfjs-dist) | 6.5.438 | Apache-2.0 | PDF.js viewer and worker |
| [prettier](https://www.npmjs.com/package/prettier) | 3.10.3 | MIT | Source formatting |
| [react](https://www.npmjs.com/package/react) | 19.3.1 | MIT | Whiteboard components |
| [react-dom](https://www.npmjs.com/package/react-dom) | 19.3.1 | MIT | Board DOM rendering |
| [rolldown](https://www.npmjs.com/package/rolldown) | 1.5.1 | MIT | Browser bundling |
| [shiki](https://www.npmjs.com/package/shiki) | 4.8.2 | MIT | Syntax highlighting |
| [yaml](https://www.npmjs.com/package/yaml) | 2.9.1 | ISC | Diagram metadata |
| [draw.io](https://github.com/jgraph/drawio/tree/v33.0.9) | 33.0.9 | Apache-2.0 | Self-hosted diagram editor |

[The download script](../../ops/drawio.sh) pins draw.io and its digest. [The notice generator](../../ops/notices.mjs) collects component licenses at build time. Before redistribution, inspect `dist/NOTICE.txt`, `dist/draw/LICENSE`, [font notices](../../ops/licenses/fonts.txt) and [OFL](../../ops/licenses/OFL.txt). Google Gemini and external media players are optional hosted services.
