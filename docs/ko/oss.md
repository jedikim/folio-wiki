# 오픈소스 구성 요소

[Wikigent](../../README.md) · [English](../en/oss.md)

Wikigent 애플리케이션은 [MIT](../../LICENSE)입니다. 아래 표는 [직접 의존성](../../package.json)과 [잠금 파일](../../package-lock.json)의 설치 버전 및 라이선스 필드를 정리합니다. 빌드 도구와 브라우저 번들도 포함합니다. 서버의 SQLite는 Node.js 내장 모듈을 사용합니다.

| 패키지 | 버전 | 라이선스 표기 | 역할 |
| --- | --- | --- | --- |
| [@aws-sdk/client-s3](https://www.npmjs.com/package/@aws-sdk/client-s3) | 3.1197.0 | Apache-2.0 | S3 호환 API |
| [@aws-sdk/lib-storage](https://www.npmjs.com/package/@aws-sdk/lib-storage) | 3.1197.0 | Apache-2.0 | 대용량 백업 업로드 |
| [@kreuzberg/node](https://www.npmjs.com/package/@kreuzberg/node) | 4.10.2 | MIT | 문서 본문 추출 |
| [fflate](https://www.npmjs.com/package/fflate) | 0.8.4 | MIT | ZIP 처리 |
| [mdast-util-from-markdown](https://www.npmjs.com/package/mdast-util-from-markdown) | 2.1.0 | MIT | Markdown 구문 트리 |
| [mime-types](https://www.npmjs.com/package/mime-types) | 3.0.2 | MIT | 파일 MIME 판별 |
| [parse5](https://www.npmjs.com/package/parse5) | 8.1.1 | MIT | 정적 HTML 파싱 |
| [ws](https://www.npmjs.com/package/ws) | 8.23.4 | MIT | 화이트보드 실시간 통신 |
| [zod](https://www.npmjs.com/package/zod) | 4.6.7 | MIT | 입출력 검증 |
| [@astrojs/markdown-remark](https://www.npmjs.com/package/@astrojs/markdown-remark) | 7.4.0 | MIT | Markdown 처리 도구 |
| [@astrojs/starlight](https://www.npmjs.com/package/@astrojs/starlight) | 0.43.4 | MIT | 페이지 기본 레이아웃 |
| [@excalidraw/excalidraw](https://www.npmjs.com/package/@excalidraw/excalidraw) | 0.18.1 | MIT | 공동 편집 화이트보드 |
| [@floating-ui/dom](https://www.npmjs.com/package/@floating-ui/dom) | 1.8.1 | MIT | 문맥 도구 위치 계산 |
| [@mermaid-js/plugin-hand-drawn](https://www.npmjs.com/package/@mermaid-js/plugin-hand-drawn) | 13.0.0 | MIT | 손그림 다이어그램 스타일 |
| [@milkdown/crepe](https://www.npmjs.com/package/@milkdown/crepe) | 7.27.0 | MIT | Markdown 화면 편집 |
| [@milkdown/kit](https://www.npmjs.com/package/@milkdown/kit) | 7.27.0 | MIT | 스키마, 명령과 플러그인 |
| [@modelcontextprotocol/sdk](https://www.npmjs.com/package/@modelcontextprotocol/sdk) | 1.32.3 | MIT | 로컬 MCP 서버 |
| [@playwright/test](https://www.npmjs.com/package/@playwright/test) | 1.66.1 | Apache-2.0 | 브라우저 회귀 테스트 |
| [@shikijs/themes](https://www.npmjs.com/package/@shikijs/themes) | 4.8.2 | MIT | 구문 강조 테마 |
| [astro](https://www.npmjs.com/package/astro) | 7.5.3 | MIT | 정적 웹 앱 빌드 |
| [cookie](https://www.npmjs.com/package/cookie) | 2.0.2 | MIT | 쿠키 처리 도구 |
| [diff](https://www.npmjs.com/package/diff) | 9.0.0 | BSD-3-Clause | 버전 비교 |
| [hash-wasm](https://www.npmjs.com/package/hash-wasm) | 4.13.0 | MIT | 브라우저 Argon2id 키 파생 |
| [jodit](https://www.npmjs.com/package/jodit) | 4.22.4 | MIT | HTML 화면 편집 |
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
| [draw.io](https://github.com/jgraph/drawio/tree/v33.0.9) | 33.0.9 | Apache-2.0 | 자체 호스팅 도형 편집기 |

[다운로드 스크립트](../../ops/drawio.sh)가 draw.io 버전과 해시를 고정합니다. [고지 생성기](../../ops/notices.mjs)는 빌드 때 Apache·MIT 등 패키지별 라이선스 파일을 모읍니다. 재배포할 때 `dist/NOTICE.txt`, `dist/draw/LICENSE`와 [글꼴별 고지](../../ops/licenses/fonts.txt), [OFL](../../ops/licenses/OFL.txt)을 확인하세요. Google Gemini와 외부 미디어 플레이어는 선택적으로 연결하는 외부 서비스입니다.
