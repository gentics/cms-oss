# Gentics CMP Prompt Capture (Chrome extension)

Captures change requests while you browse a portal (GPU-2792). Each prompt starts a GenAIx session in the
background; GenAIx proposes a plan and waits. You approve, adjust or discard the plans in the Workspace, under
"Captured on the portal".

Admin documentation: `cms-oss-doc/src/main/source/admin_frontend_prompt.textile`.

## How it works

1. **Connect (once per token lifetime).** The options page asks for the CMS URL (or takes it from the policy), asks
   for access to that origin and opens `/workspace/#/connect-extension?extension=<id>` with
   `chrome.identity.launchWebAuthFlow`. After login and "Connect", the Workspace creates an API token of the user
   (`frontend_prompt.tokenLifetimeDays`) and redirects to `https://<id>.chromiumapp.org/#token=…&expires=…`, which
   only this extension receives. The token is kept in `chrome.storage.local`.
2. **Capture.** The popup (toolbar button, `Alt+Shift+P`) takes the prompt, the page URL and title, and the selected
   text, and queues it. `Ctrl+Enter` sends; the popup closes.
3. **Deliver (service worker).** For every queued prompt, with the extension's token:
   `GET /rest/proxy/genaix/mcp/connections?connector=cms` → `POST /rest/admin/token` (a token for this session,
   2 hours, pruned on expiry) → `POST /rest/proxy/genaix/sessions` with the label `frontend-prompt`, the page URL as
   `url` context reference, the message and the session token. The custom proxy replaces the extension's token by the
   CMS identity assertion, so GenAIx never sees it. Network errors, 429 and 5xx are retried with backoff
   (`chrome.alarms`); a 401 asks to connect again and keeps the prompts; other refusals keep the prompt as failed
   with its reason (retry or remove it in the popup or the options).
4. **Approve.** The Workspace registers a fresh token for the session before a plan runs, so the 2-hour token
   suffices.

`POST /sessions` has no idempotency key: a network error after GenAIx received the request can, on retry, create
the session twice.

## Install for development

1. `chrome://extensions` → Developer mode → "Load unpacked" → this folder.
2. Add the shown extension ID to `frontend_prompt.extensionIds` in the CMS configuration.
3. Options of the extension → CMS URL → "Connect".

## Distribution

Not via the Chrome Web Store: pack the folder (`chrome://extensions` → "Pack extension", keep the key so the ID
stays the same) and force-install it for the selected users with the policy `ExtensionInstallForcelist`. Set the
CMS URL with the policy for the extension's managed storage (`managed_schema.json`, property `cmsUrl`).

## Tests

No dependencies, no build: `npm test` (Node.js `node --test`) covers the pure logic in `src/lib/capture.js`,
`src/lib/deliver.js` and `src/lib/queue.js`. Popup, options and service worker use the `chrome.*` APIs and are
tested manually.
