# <img src="public/favicon.svg" width="38" alt=""> Wikigent · Wiki for Agent

[**한국어 README**](README.md) · **English** · [日本語](docs/ja/README.md)

**A self-hosted wiki where people work in a browser and AI agents use MCP to read and edit the same pages.** Leave a question on a sentence. An agent can find relevant sources, suggest or apply a change within your permissions, and reply in the thread.

[Quick start](#quick-start) · [Detailed guides](#detailed-guides) · [Gemini setup](docs/en/gemini.md) · [MCP registration](docs/en/mcp.md)

## Features

- **MCP** — connect Claude Code, Codex, Gemini CLI or another client to `wikigent`.
  - Create, save and edit Markdown and HTML pages, including folders with JavaScript, CSS and images.
  - Run Gemini **semantic search** or combine it with keywords in **hybrid search**. Ask a question with `wikigent_ask` to get a cited answer with links, file paths and revisions.
  - Read comments, edit a quoted passage with revision checks and reply to a thread.
- **Per-page encryption** — choose Private or Team independently. Encrypt or decrypt Markdown and HTML with a separate password. The browser unlocks the body and files. Authorized readers can still search titles and tags.
- **Markdown editing** — visual and source modes, autosave, slash commands, drag and drop, multiline tables and nested task lists.
  - **Inline comments** — select a word or sentence to start a discussion, reply in the thread and mention teammates with @ to notify them.
  - **Encrypted text** — use `/encrypt` to protect a password, key or other sensitive text.
  - **Diagrams and code** — draw.io, styled Mermaid diagrams, Excalidraw boards, syntax-highlighted code blocks and KaTeX math.
  - **Media and files** — images, video, embedded YouTube, Vimeo, Loom, SoundCloud and Spotify players, a built-in PDF viewer on click and attachment cards for Word, PowerPoint, Excel and other files.
  - **Links and dates** — type `[[` for page links, add external URLs, schedule a date and time or insert a status.
- **HTML and JavaScript** — edit with Jodit or in source mode. Agents can generate interactive HTML pages such as filterable tables and charts.
- **Live whiteboards** — account-based access, concurrent drawing, autosave, reconnect and Markdown embeds.
- **Knowledge management** — collapsible trees, favorites, current page, all files and tag search, Markdown version comparison and restoration.
- **S3 backup and recovery** — schedule encrypted full snapshots of the database and server key store with download verification. A separate SQLite clone is also available.
- **한국어, English and 日本語** — switch at sign-in or in the sidebar. The default is Korean. Changing languages leaves your documents untouched.

## Quick start

You need macOS or Linux and Docker. No Gemini key is required to start.

### 1. Start Docker

On a Mac, install and launch either [Docker Desktop](https://docs.docker.com/desktop/) or [OrbStack](https://docs.orbstack.dev/quick-start). On Linux, install [Docker Engine](https://docs.docker.com/engine/install/) with the [Compose plugin](https://docs.docker.com/compose/install/linux/). Check that both commands succeed in a terminal.

```sh
docker compose version
docker info
```

### 2. Download and run the installer

[**Download the installer ZIP**](https://github.com/jedikim/wikigent/releases/download/v0.16.0/wikigent-0.16.0-compose.zip). Extract it into a new directory. Open a terminal in the folder containing **`compose.yaml` and `install.sh`**. On macOS you can type `cd` followed by a space, drag the folder into Terminal, then press Enter.

```sh
bash install.sh en
```

The installer downloads the image. At `admin >` type a new **10–200 character password** and press Enter. Type it again when asked. Characters are intentionally hidden. Avoid single quotes and backslashes. Wait for **Ready**. Keep the installation folder private. Its hidden `.env.compose` contains the initial password in plaintext. Never commit or share it.

### 3. Sign in

On the same machine open **[Wikigent](http://127.0.0.1:18740)**. Select English, sign in as **`admin`** with the password you chose, then select **New page → Markdown**. Add a title and some text, then save. Local editing is ready to use.

Next time, start Docker and open the same address. If you stopped the container manually, run `docker compose --env-file .env.compose start` in the installation directory. Run the installer only once.

For remote access, Portainer, alternative installs and recovery, see [Operations](docs/en/operations.md). To add AI tools, follow [Gemini](docs/en/gemini.md) and [register MCP](docs/en/mcp.md).

## Detailed guides

| Task | English | 한국어 |
| --- | --- | --- |
| Install, use Portainer, update, back up and recover | [Operations](docs/en/operations.md) | [설치·운영](docs/ko/operations.md) |
| Manage accounts, pages, permissions, comments and search | [User guide](docs/en/guide.md) | [사용법](docs/ko/guide.md) |
| Edit Markdown, HTML, embeds and whiteboards | [Editors](docs/en/editor.md) | [에디터](docs/ko/editor.md) |
| Configure API keys, models, indexing, quotas and retrieval | [Gemini](docs/en/gemini.md) | [Gemini](docs/ko/gemini.md) |
| Connect an agent and use the tools | [MCP](docs/en/mcp.md) | [MCP](docs/ko/mcp.md) |
| Follow the data flows and access checks in Mermaid | [Architecture](docs/en/architecture.md) | [구조](docs/ko/architecture.md) |
| Inspect components and licenses | [Dependencies](docs/en/oss.md) | [구성 요소](docs/ko/oss.md) |

Wikigent uses the [MIT license](LICENSE). Bundled dependencies and fonts retain their own licenses.
