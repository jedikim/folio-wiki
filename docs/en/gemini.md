# Gemini setup, indexing and cited answers

[Wikigent](../../README.en.md) · [한국어](../ko/gemini.md)

## Decide what may leave your server

Local file search, editing and backups work without Google. AI search uses material explicitly analyzed on **unencrypted Team pages**. Index summaries are shared with the team. Confirm that the selected text and files may be sent to Google under the applicable [terms](https://ai.google.dev/gemini-api/terms). Use a synthetic page for your first test.

| Action | What is sent to Google |
| --- | --- |
| Test key | A sample sentence for embedding and generation |
| Analyze selected | Selected text, extracted text or supported files such as PDFs and media |
| Enable auto-update | Current and subsequently changed Markdown or HTML text of approved files |
| Find sources | A request to embed the query |
| Ask Gemini or `wikigent_ask` | Query and relevant retrieved passages for generation |

## Create and restrict a key

1. Open [API keys in Google AI Studio](https://aistudio.google.com/api-keys). Create a project or import the Google Cloud project that will own the usage. Check the project identity before proceeding.
2. Choose **Create API key**. Give it a recognizable name. Review [key restrictions](https://ai.google.dev/gemini-api/docs/api-key) and confirm access to both generation and embedding. Ask your project administrator for the relevant permissions if the controls are disabled.
3. Review billing and rate limits in that project. Tests consume requests too. Extra keys in a single project may share quotas. Avoid sensitive data on the free tier.
4. Save the value in a private credential manager. Keep it out of source control, Docker build arguments, Compose, chat and MCP configuration. The server needs outbound HTTPS access to `generativelanguage.googleapis.com`.

## Register it in Wikigent

1. Sign in over HTTPS or a local loopback address. Select your account at the bottom of the sidebar and open **Gemini settings**.
2. Enter a unique label (up to 24 characters). Paste the value only in the API key field. Choose **Encrypt and save**. An account can register up to ten keys.
3. Under **Model for connection test**, select **Gemini 3.5 Flash-Lite** and choose **Test key**. Confirm success for both embedding and generation. This tests the connection without uploading your library.
4. Select a key and model in the web panel. MCP uses the account’s newest usable key and default model. The server does not switch keys automatically to bypass a quota.

Registration uses a fresh AES-256-GCM key wrapped with the server’s RSA-OAEP public key. The database stores the encrypted envelope. The server private key lives in a separate volume. **The server decrypts the API credential in memory to authenticate requests.** Page passwords have a different boundary. Registered values cannot be displayed again. To rotate, test the replacement, reassign scheduled files, then remove the old registration. Revoke compromised credentials at Google as well.

## Verify retrieval with one page

1. Save a Team Markdown page containing “Before recovery, store the primary database and key store separately.” Avoid real secrets.
2. In read mode open **Sources**, select the page text and click **Analyze selected**. Review the upload prompt. After completion, expand **Show summary** and compare with the page.
3. In **Search → AI search**, restrict the scope to that page. Choose **Semantic search**, ask “Which items should I keep apart for disaster preparedness?” and click **Find sources**. Look for the relevant passage even though its words differ.
4. Choose **Hybrid search** and enter “database recovery” to include exact text ranking. Select **Ask Gemini**, open a numbered reference and compare the answer with its page, file, position and revision.
5. For HTML, include the key facts in static page text. The indexer skips scripts and styles and does not execute JavaScript to discover generated content. Use the same steps for an attachment supported by the Sources panel.

## Keep approved files current

Expand **My team files**, select the owned Markdown and HTML files, then **Enable auto-update**. This approves the current text and future edits. After about 15 quiet seconds a changed file becomes eligible for processing. A catch-up check at **04:00 Asia/Seoul** looks for missing analysis. Unchanged, current content reuses its embeddings. Failures retry with increasing delays. **Stop** disables future updates while preserving existing analyses. Use **Remove analysis** to remove stored results.

- The default generation model is `gemini-3.5-flash-lite`. Test any alternate model against your project first. Changing only the answer model reuses the search vectors.
- Search uses `gemini-embedding-2` with 768 dimensions. Semantic ranking measures similarity of meaning. Hybrid ranking also rewards exact strings such as product codes, error numbers and names.
- Local text indexing covers filenames and up to 512,000 extracted characters per supported document up to 32 MiB. AI input limits include 512 KiB for UTF-8 text, 12 MiB for HTML, PDFs and media, and 128,000 extracted characters. Split large files. The page bundle limit is 128 MiB.

## Troubleshoot

| Symptom | What to check |
| --- | --- |
| No eligible files | Confirm ownership, Team visibility, encryption state, file type and selected files. |
| No evidence | Verify analysis completed after the last edit, narrow the question, review selected sources and inspect the summary. Scans may lack extractable text. |
| Keyword-only result | The web hybrid mode can fall back during provider errors. Test the key and try again. |
| Key unavailable | Check that both volumes came from the same installation and the server can read the key file. Preserve existing files. |
| 403, 429 or model error | Review access, billing and quota for the selected project. Retry later. Do not put keys in logs or tickets. |
| MCP only fails | Confirm the token belongs to the account holding the key, verify the latest key and restart the MCP client. |

Provider references · [Google AI Studio](https://aistudio.google.com/api-keys) · [API keys](https://ai.google.dev/gemini-api/docs/api-key) · [Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) · [Embeddings](https://ai.google.dev/gemini-api/docs/embeddings) · [Rate limits](https://ai.google.dev/gemini-api/docs/rate-limits) · [Billing](https://ai.google.dev/gemini-api/docs/billing) · [Terms](https://ai.google.dev/gemini-api/terms)
