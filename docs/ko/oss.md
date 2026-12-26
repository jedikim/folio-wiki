# 사용된 오픈소스 및 라이선스

[한국어 README](../../README.md) · [English](../en/oss.md)

Wikigent에는 [MIT 라이선스](../../LICENSE)가 적용됩니다. 아래 표에는 [package.json](../../package.json)에 직접 등록한 패키지와 별도로 설치하는 draw.io를 정리했습니다. 패키지 버전과 라이선스는 [package-lock.json](../../package-lock.json)을 기준으로 합니다. 서버는 Node.js에 내장된 SQLite 모듈을 사용합니다.

| 패키지 | 버전 | 라이선스 표기 | 역할 |
| --- | --- | --- | --- |
| [@aws-sdk/client-s3](https://www.npmjs.com/package/@aws-sdk/client-s3) | 3.1197.0 | Apache-2.0 | S3 호환 API |
| [@aws-sdk/lib-storage](https://www.npmjs.com/package/@aws-sdk/lib-storage) | 3.1197.0 | Apache-2.0 | 대용량 백업 업로드 |
| [@kreuzberg/node](https://www.npmjs.com/package/@kreuzberg/node) | 4.10.2 | MIT | 문서 본문 추출 |
| [fflate](https://www.npmjs.com/package/fflate) | 0.8.4 | MIT | ZIP 처리 |
| [mdast-util-from-markdown](https://www.npmjs.com/package/mdast-util-from-markdown) | 2.1.0 | MIT | Markdown 구문 트리 |
| [mime-types](https://www.npmjs.com/package/mime-types) | 3.0.2 | MIT | 파일의 MIME 유형 확인 |
| [parse5](https://www.npmjs.com/package/parse5) | 8.1.1 | MIT | 정적 HTML 파싱 |
| [ws](https://www.npmjs.com/package/ws) | 8.23.4 | MIT | 화이트보드 실시간 통신 |
| [zod](https://www.npmjs.com/package/zod) | 4.6.7 | MIT | 입출력 검증 |
| [@astrojs/markdown-remark](https://www.npmjs.com/package/@astrojs/markdown-remark) | 7.4.0 | MIT | Markdown 처리 도구 |
| [@astrojs/starlight](https://www.npmjs.com/package/@astrojs/starlight) | 0.43.4 | MIT | 페이지 기본 레이아웃 |
| [@excalidraw/excalidraw](https://www.npmjs.com/package/@excalidraw/excalidraw) | 0.18.1 | MIT | 공동 편집 화이트보드 |
| [@floating-ui/dom](https://www.npmjs.com/package/@floating-ui/dom) | 1.8.1 | MIT | 선택한 항목 옆에 도구 모음 배치 |
| [@mermaid-js/plugin-hand-drawn](https://www.npmjs.com/package/@mermaid-js/plugin-hand-drawn) | 13.0.0 | MIT | 손그림 다이어그램 스타일 |
| [@milkdown/crepe](https://www.npmjs.com/package/@milkdown/crepe) | 7.27.0 | MIT | Markdown 위지윅 편집 |
| [@milkdown/kit](https://www.npmjs.com/package/@milkdown/kit) | 7.27.0 | MIT | 스키마, 명령과 플러그인 |
| [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk) | 1.32.3 | MIT | 로컬 MCP 서버 |
| [@playwright/test](https://www.npmjs.com/package/@playwright/test) | 1.66.1 | Apache-2.0 | 브라우저 회귀 테스트 |
| [@shikijs/themes](https://www.npmjs.com/package/@shikijs/themes) | 4.8.2 | MIT | 구문 강조 테마 |
| [astro](https://www.npmjs.com/package/astro) | 7.5.3 | MIT | 정적 웹 앱 빌드 |
| [cookie](https://www.npmjs.com/package/cookie) | 2.0.2 | MIT | 쿠키 처리 도구 |
| [diff](https://www.npmjs.com/package/diff) | 9.0.0 | BSD-3-Clause | 버전 비교 |
| [hash-wasm](https://www.npmjs.com/package/hash-wasm) | 4.13.0 | MIT | 브라우저에서 Argon2id로 암호화 키 생성 |
| [jodit](https://www.npmjs.com/package/jodit) | 4.22.4 | MIT | HTML 위지윅 편집 |
| [katex](https://www.npmjs.com/package/katex) | 0.19.1 | MIT | 수식 렌더링 |
| [lucide](https://www.npmjs.com/package/lucide) | 1.96.0 | ISC | 아이콘 |
| [mermaid](https://www.npmjs.com/package/mermaid) | 13.0.0 | MIT | 텍스트 기반 다이어그램 |
| [pdfjs-dist](https://www.npmjs.com/package/pdfjs-dist) | 6.5.438 | Apache-2.0 | PDF.js 뷰어와 워커 |
| [prettier](https://www.npmjs.com/package/prettier) | 3.10.3 | MIT | 개발용 코드 정리 |
| [react](https://www.npmjs.com/package/react) | 19.3.1 | MIT | 화이트보드 컴포넌트 |
| [react-dom](https://www.npmjs.com/package/react-dom) | 19.3.1 | MIT | 화이트보드 DOM 렌더링 |
| [rolldown](https://www.npmjs.com/package/rolldown) | 1.5.1 | MIT | 브라우저 번들 생성 |
| [shiki](https://www.npmjs.com/package/shiki) | 4.8.2 | MIT | 코드 구문 강조 |
| [yaml](https://www.npmjs.com/package/yaml) | 2.9.1 | ISC | 다이어그램 메타데이터 |
| [draw.io](https://github.com/jgraph/drawio/tree/v33.0.9) | 33.0.9 | Apache-2.0 | 다이어그램 편집기 |

[draw.io 다운로드 스크립트](../../ops/drawio.sh)에서 사용할 버전과 해시를 지정합니다. [라이선스 고지 파일 생성 스크립트](../../ops/notices.mjs)는 빌드할 때 패키지별 라이선스 파일을 모읍니다.

재배포 전에는 `dist/NOTICE.txt`와 `dist/draw/LICENSE`, [글꼴별 라이선스 고지](../../ops/licenses/fonts.txt), [SIL 오픈 폰트 라이선스](../../ops/licenses/OFL.txt)를 확인합니다. Google Gemini와 외부 미디어 플레이어는 필요할 때 연결하는 외부 서비스입니다.
