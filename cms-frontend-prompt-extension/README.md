# Gentics CMP Prompt Capture (Chrome extension)

Captures change requests while you browse a portal (GPU-2792). Each prompt starts a GenAIx session in the
background; GenAIx proposes a plan and waits. You approve, adjust or discard the plans in the Workspace, under
"Captured on the portal".

Admin documentation: `cms-oss-doc/src/main/source/admin_frontend_prompt.textile`.

## How it works

0. **Several CMS.** The options hold a list of CMS installations (name, URL, portal hosts), or the administrator sets
   it with the policy `cmsInstances`. A prompt goes to the CMS whose portal hosts match the page (`*.example.com`
   covers example.com and every subdomain). When none or several match, the popup asks and remembers the choice for
   that host; with a single CMS it is always that one. Every CMS has its own connection, and a CMS that is not
   connected only holds back its own prompts.
1. **Connect (per CMS, once per token lifetime).** "Connect" in the options asks for access to the CMS origin and
   opens `/workspace/#/connect-extension?extension=<id>` with
   `chrome.identity.launchWebAuthFlow`. After login and "Connect", the Workspace creates an API token of the user
   (`frontend_prompt.tokenLifetimeDays`) and redirects to `https://<id>.chromiumapp.org/#token=…&expires=…`, which
   only this extension receives. The token is kept in `chrome.storage.local`.
2. **Capture.** The popup (toolbar button, `Alt+Shift+P`) takes the prompt, the page URL and title, and the selected
   text, and queues it. Query and fragment of the URL are dropped right away: portals can carry sensitive values
   there, and the CMS page is found by host and path alone. Up to 5 files (25 MB each, the types GenAIx accepts) can
   be attached: picked, dropped onto the prompt, pasted as images, or a screenshot of the visible page
   (`chrome.tabs.captureVisibleTab`, allowed by `activeTab`). Their content waits in IndexedDB (`src/lib/files.js`)
   until the prompt is delivered or removed. `Ctrl+Enter` sends; the popup closes.
3. **Deliver (service worker).** For every queued prompt, with the extension's token:
   `GET /rest/proxy/genaix/mcp/connections?connector=cms` → `POST /rest/admin/token` (a token for this session,
   2 hours, pruned on expiry) → `POST /rest/proxy/genaix/sessions` with the label `frontend-prompt`, the page URL as
   `url` context reference, the message and the session token. With files, the session starts without a message,
   each file is uploaded (`POST /sessions/{id}/files`, mode `source`), then the message refers to them
   (`POST /sessions/{id}/messages`, `files`). The queue keeps the session id and the uploaded file ids, so a retry
   goes on where it stopped; it registers a fresh session token (`PUT /sessions/{id}/authorizations/{connection}`). The custom proxy replaces the extension's token by the
   CMS identity assertion, so GenAIx never sees it. Network errors, 429 and 5xx are retried with backoff
   (`chrome.alarms`); a 401 asks to connect again and keeps the prompts; other refusals keep the prompt as failed
   with its reason (retry or remove it in the popup or the options).
4. **Approve.** The Workspace registers a fresh token for the session before a plan runs, so the 2-hour token
   suffices.

None of the GenAIx `POST`s is idempotent, and an answer can get lost after GenAIx did the work. So every step is
recorded in the queue before it is sent and after it is confirmed, prompt by prompt as it goes. A retry asks GenAIx
before it repeats a step that was sent but not confirmed: the session by its label `capture:<prompt id>`, an upload by
its SHA-256 among the session's uploads, the message by the session's user messages. A delivered prompt leaves the
queue first; only then are its files deleted.

## Install for development

1. `chrome://extensions` → Developer mode → "Load unpacked" → this folder.
2. Add the shown extension ID to `frontend_prompt.extensionIds` in the configuration of every CMS.
3. Options of the extension → name, CMS URL and portal hosts per CMS → "Connect".

## Distribution

Not via the Chrome Web Store: pack the folder (`chrome://extensions` → "Pack extension", keep the key so the ID
stays the same) and force-install it for the selected users with the policy `ExtensionInstallForcelist`. Set the
CMS installations with the policy for the extension's managed storage (`managed_schema.json`): `cmsInstances`, a
list of `{name, cmsUrl, portalHosts}`, or `cmsUrl` for a single CMS. The administrator's list replaces the user's.

```json
{
  "cmsInstances": [
    { "name": "WKO", "cmsUrl": "https://cms.wko.at", "portalHosts": ["*.wko.at"] },
    { "name": "AK", "cmsUrl": "https://cms.arbeiterkammer.at", "portalHosts": ["*.arbeiterkammer.at"] }
  ]
}
```

## Tests

No dependencies, no build: `npm test` (Node.js `node --test`) covers the pure logic in `src/lib/capture.js`,
`src/lib/instances.js`, `src/lib/deliver.js` and `src/lib/queue.js`, including the delivery with files. Popup, options and service worker use the `chrome.*` APIs and are
tested manually.
