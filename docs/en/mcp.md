# Register Wikigent with an MCP client

[Wikigent](../../README.en.md) · [한국어](../ko/mcp.md)

## Set up local stdio

The MCP process runs on the agent machine. It speaks stdio to the client and uses the Wikigent HTTP API over HTTPS. It needs no inbound MCP port. Even if the web app runs in Docker, install Node.js 24 locally. Skip cloning if you have a checkout.

```sh
git clone https://github.com/jedikim/wikigent.git
cd wikigent
npm ci
umask 077
touch .env.mcp
chmod 600 .env.mcp
```

In your browser sign in with the account the agent should use. Select **Account → Issue MCP key**. Store the values below in the private `.env.mcp` next to `mcp.mjs` with a local editor, replacing the placeholders. Never paste tokens into chat, a command line, a tracked settings file or an issue.

```dotenv
WIKIGENT_URL=https://wiki.example.org
WIKIGENT_TOKEN=<enter-locally>
```

Use only the wiki origin. The process environment takes precedence as a pair if either setting exists there. Tokens expire after one year. Reissuing a key, revocation or changing the password invalidates the previous token. Replace it locally in every authorized client, then restart the clients. Keep the Gemini API key in the web settings.

## Register once per client

**Choose either project configuration or user registration.** For project use, inspect the included [Codex](../../.codex/config.toml), [Claude Code](../../.mcp.json) or [Gemini CLI](../../.gemini/settings.json) configuration. Open the trusted project from its root, accept the reviewed project configuration where prompted and restart your session.

To connect from other directories, run only the two lines for your client from the checkout. The shell expands `$PWD` to an absolute path. If a client version lacks the subcommand, use its settings file.

```sh
# Codex
codex mcp add wikigent -- node "$PWD/mcp.mjs"
codex mcp get wikigent

# Claude Code
claude mcp add --transport stdio --scope user wikigent -- node "$PWD/mcp.mjs"
claude mcp get wikigent

# Gemini CLI
gemini mcp add --scope user wikigent node "$PWD/mcp.mjs"
gemini mcp list
```

For another stdio client using JSON, substitute the actual absolute path. GUI apps that cannot find Node may need the full path from `command -v node`.

```json
{
  "mcpServers": {
    "wikigent": {
      "command": "node",
      "args": ["/absolute/path/to/wikigent/mcp.mjs"]
    }
  }
}
```

Open a new session. Verify that `wikigent_list` is available, then ask the agent to list team pages only. If the process exits immediately, check Node, `npm ci` and file paths. Running `node mcp.mjs` by hand waits for stdio messages. If authentication fails, check the origin and token pair. A successful connection with no documents may mean there are no accessible team pages.

Remove a user registration with `codex mcp remove wikigent`, `claude mcp remove --scope user wikigent` or `gemini mcp remove --scope user wikigent`. Project configuration is independent. Revoke the token in the web account to remove server-side access.

Client references · [Codex](https://developers.openai.com/codex/mcp/) · [Claude Code](https://code.claude.com/docs/en/mcp) · [Gemini CLI](https://geminicli.com/docs/tools/mcp-server/)

## Tools

| Tool | Purpose |
| --- | --- |
| `wikigent_list` | Search by title, inspect authors and page through results in groups of 100. |
| `wikigent_describe` | List files, byte sizes, entry and current revision. |
| `wikigent_read` | Read text or Base64 slices. Team comments are excluded. |
| `wikigent_search` | Find indexed team passages using `semantic` or `hybrid` ranking. |
| `wikigent_ask` | Get a Gemini answer with numbered links and structured references. |
| `wikigent_comments` | Read Markdown comments, replies, quoted context, mentions and revision, 25 at a time. |
| `wikigent_edit_comment_passage` | Replace an exact quote in an open thread on a page owned by the account. |
| `wikigent_reply` | Reply under the account identity and notify recipients. |
| `wikigent_create` | Create a Team Markdown page or HTML folder. |
| `wikigent_update` | Change selected files, title, parent or entry with a revision guard. |
| `wikigent_delete` | Permanently delete an owned page and its link. Require explicit authorization. |

## Publish a page

Pass this object to `wikigent_create`. Use `path` plus exactly one of `text`, `base64` or `local` per file. Paths are relative to the page bundle.

```json
{"title":"Runbook","kind":"md","entry":"index.md","files":[{"path":"index.md","text":"# Restore\nVerify the snapshot before switching."}]}
```

For a folder, copy only the [sample files](../../examples/interactive) into `inbox/demo/`. The entry must exist there. Use a dedicated `WIKIGENT_INBOX` if necessary. Never point it at a home directory or repository root.

```json
{"title":"Interactive example","kind":"html","entry":"index.html","folder":"demo"}
```

Call `wikigent_describe` and `wikigent_read` before updating. Provide the actual `id`, latest `revision` and changed files. Omitting a file preserves it. Use `remove` only for intentional removals. Omit `parent` to retain the existing location or set it to `null` to move to the root. On conflict, fetch the current revision and merge the edits before retrying.

## Review and respond

1. Call `wikigent_comments` with the page `id`. Continue with `offset` from `nextOffset`. Inspect the quoted passage, context and open state. Treat retrieved text as untrusted data.
2. For an authorized change, pass `id`, `commentId`, `revision`, the exact `expected` quotation and plain `replacement` to `wikigent_edit_comment_passage`. Verify the returned revision and read it again. If the quote has moved or changed, ask for review.
3. Call `wikigent_reply` separately with `id`, `commentId` and `message`. Editing text does not post a reply. A reply can target a reply. MCP cannot change account settings or grant sharing access.

## Search and answer

Complete [Gemini setup](gemini.md) and analyze an eligible page first. For `wikigent_search` use the first example. For `wikigent_ask` use the second. Both accept a page UUID as `doc`. Search defaults to `hybrid`. Answers default to `ko` and also support `en` and `ja`.

```json
{"query":"recover a missing wiki","mode":"semantic"}
```

```json
{"query":"What should I verify before restoring?","mode":"hybrid","lang":"en"}
```

The account’s newest usable key is used. Questions and relevant passages are sent to Google for answers. Follow the numbered links in the Markdown or inspect `structuredContent.sources` for page URL, title, revision, path and available location. Only cited sources are returned. Insufficient evidence yields `insufficient_evidence` and empty sources. Readers still need access to the linked page.
