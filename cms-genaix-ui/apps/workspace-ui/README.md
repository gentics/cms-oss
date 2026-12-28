# Workspace UI

One of the GenAIx UIs in `cms-genaix-ui/` (see its README). Install dependencies at the root of `cms-genaix-ui/` (`npm ci`); shared code lives in `libs/shared` and is imported with `@shared/`.

## Local GenAIx API

The Workspace calls GenAIx only through the CMS custom proxy, at the same-origin path `/rest/proxy/genaix`. In production the proxy calls GenAIx in proxied mode: it adds the installation token (`X-GenAIx-Installation: sk_gnx_...`) and the user's CMS identity assertion (`Authorization: Bearer <RS256 JWT>`), so the browser never holds either (`.claude/contracts/genaix-docs/09-integration-guide.md`, section 3).

In development the Vite dev server plays the proxy in direct mode (`server.proxy` in `vite.config.ts`, from `libs/shared/vite/genaixDevProxy.ts`, which the Design Studio uses too), for a GenAIx installation without a CMS key. It forwards `/rest/proxy/genaix/*` to `GENAIX_API_URL`, removes the browser's `Cookie` and `X-GenAIx-Installation` (which would switch the request into proxied mode), and overwrites `Authorization` with the installation token and `X-GCMS-Subject` with a fixed subject.

1. Set `GENAIX_API_URL`, `GENAIX_API_TOKEN` and `GENAIX_SUBJECT` in `.env.local` (direct mode), or `CMS_PROXY_TARGET` and `GENAIX_VIA_CMS` (proxied mode); see the table below.
2. Start the app: `npm run dev`. For debugging, `npm run dev:debug` (Vite mode `debug`) starts the same dev server and shows the session's events beside the chat, one row per event with its type and a button that copies its JSON.
3. Call `http://localhost:5173/rest/proxy/genaix/me` from the browser or with `curl`.

Configuration is read from `.env.local` (see `.env.example`); `.env.example` itself is not loaded. No variable has a default. Without `GENAIX_API_URL` (and without `GENAIX_VIA_CMS`) the dev server has no `/rest/proxy/genaix`; with `GENAIX_API_URL` but without `GENAIX_API_TOKEN` or `GENAIX_SUBJECT` it refuses to start:

| Variable | Default | Meaning |
| --- | --- | --- |
| `GENAIX_API_URL` | none | GenAIx base URL the proxy forwards to |
| `GENAIX_API_TOKEN` | none | Installation token |
| `GENAIX_SUBJECT` | none | `X-GCMS-Subject` sent for every request |
| `CMS_PROXY_TARGET` | none | CMS that `/rest` is forwarded to, e.g. `https://cms.example.com`. Without it the dev server answers the logged-in user (`GET /rest/user/me`, a fixed dev user, so there is no login) and the CMS API token request (`POST /rest/admin/token`, a test token) itself, so sessions start against `GENAIX_API_URL`; every other CMS call (e.g. the @-menu search) has no CMS |

| `GENAIX_VIA_CMS` | none | `true`, together with `CMS_PROXY_TARGET`: `/rest/proxy/genaix` goes to the custom proxy of that CMS (proxied mode) instead of `GENAIX_API_URL`, and the three `GENAIX_` values above are not used. Needed for a GenAIx installation with a CMS key, which answers direct mode with `401` `identity_invalid`. The CMS needs a `custom_proxy` entry `genaix`, and GenAIx the public key of that CMS (`09-integration-guide.md`, section 3) |

These variables have no `VITE_` prefix, so they stay on the dev server and are never bundled into the client.

In production the UI is served from the CMS host, so `/rest` is same-origin and needs no proxy. In development the proxy keeps the CMS cookies on `localhost` (`cookieDomainRewrite`); the CMS calls are authenticated by the CMS session cookie, so they need a session on that CMS.

## Login

The app is shown only with a CMS session, as the editor and admin UI do (`libs/shared/src/components/LoginGate/`). It asks the CMS for the user of the session cookie (`GET /rest/user/me`); a session from the editor or admin UI on the same host counts, since the cookie is set for `/`. Without one:

- If the CMS has Keycloak (`GET /rest/keycloak`, the `cms-keycloak` module with the feature `keycloak`), the app logs in through Keycloak with `keycloak-js` and turns its token into a CMS session (`GET /rest/auth/ssologin`, `src/helper/keycloak/keycloak.ts`). Without `keycloak.show_sso_button` it redirects to the Keycloak login at once; with it the login form offers "Log in with SSO". The Keycloak client must accept the workspace URL (e.g. `https://cms.example.com/workspace/*`) as a redirect URI. `?skip-sso` in the URL skips Keycloak, as in the editor.
- Otherwise the login form logs in with user name and password (`POST /rest/auth/login`).

The logout in the topbar ends the CMS session (`POST /rest/auth/logout`) and, whenever the CMS has Keycloak and `?skip-sso` is not set, the Keycloak session too, so Keycloak does not log the user straight back in; then the page starts fresh. If the Keycloak logout fails, the CMS session is gone already: the login form appears with a notification. With `CMS_PROXY_TARGET` the login runs against that CMS; without it the dev server's fixed dev user is always logged in.

The client side has one variable of its own, `VITE_GENAIX_API_BASE` (default `/rest/proxy/genaix`): the same-origin proxy path that `libs/shared/src/services/apiService/apiService.ts` sends every GenAIx request to. It is bundled into the client, so it holds a path and never a secret. The dev proxy above only serves `/rest/proxy/genaix`, so a different value in development needs a matching `server.proxy` entry.

### CMS credential of a session

GenAIx acts on the CMS through MCP, the session agent with read tools and a plan's workflow module with write tools too, so GenAIx needs a CMS API token for a session. Without one a run ends with `auth.required` and `run.failed` (`424` `mcp_authorization_required`). The Workspace registers one token per session, the integrated path of `.claude/contracts/genaix-docs/02-auth-and-context-flow.md` ("Session-scoped authorization"), in `src/helper/sessionAuthorization/sessionAuthorization.ts`:

- Starting a session: `POST /rest/admin/token` on the CMS (24 hours, `pruneOnExpiry`), then `POST /sessions` with the token in `authorizations`, for the user's default `cms` connection (`GET /mcp/connections`).
- Every later turn: unless `session.authorizations` holds an `authorized` credential valid for more than 10 more minutes, a new token is created and registered with `PUT /sessions/{session_id}/authorizations/{connection_id}` before the message is posted.

In development (`npm run dev`, `import.meta.env.DEV`) the token is a fake and no request goes to the CMS (`createSessionCmsToken` in `libs/shared/src/services/cmsApiService/cmsApiService.ts`). The GenAIx mock contacts no CMS and accepts it; a real GenAIx refuses it with `422` `mcp_authorization_rejected`. The production build always creates a real token.

### Frontend prompt capture (browser extension)

The Chrome extension in `cms-frontend-prompt-extension/` (GPU-2792) starts sessions from prompts captured on the portal, in the background and without the Workspace. The Workspace has two parts of it:

- `#/connect-extension?extension=<extension id>` (`src/pages/ConnectExtensionPage/`): the extension opens it with `chrome.identity.launchWebAuthFlow`. Behind `LoginGate`, it reads `GET /rest/frontendprompt/config`; if the CMS allows the user and lists the extension ID, "Connect" creates a CMS API token of the user with the configured lifetime and leaves for `https://<extension id>.chromiumapp.org/#token=…&expires=…`. Without the click no token is created.
- "Captured on the portal" on the dashboard (`src/components/CapturedPrompts/`): the sessions labelled `frontend-prompt` whose plan is `proposed`. Each opens the session, where the plan is approved, adjusted or discarded. The extension gives a session a token for 2 hours only; the renewal above registers a fresh one before the plan's transition.

### API types

`libs/shared/src/services/apiService/genaix/schema.d.ts` is generated from the contract `cms-genaix-ui/.claude/contracts/openapi.yaml`. Regenerate it with `npm run generate:api` in `libs/shared` whenever the contract changes. Import types through the aliases in `@shared/services/apiService/genaix/types`.

`openapi-typescript` declares a peer dependency on TypeScript 5. The `overrides` entry in the root `package.json` of `cms-genaix-ui/` points it at this project's TypeScript 6. With 7.13.0 this produced byte-identical output to a TypeScript 5.9.3 run. Remove the override once `openapi-typescript` supports TypeScript 6.

## UI components

Reusable components live in `libs/shared/src/components/ui/`: shadcn/ui on [Base UI](https://base-ui.com) (`@base-ui/react`), styled with Tailwind using only the design tokens from `.claude/rules/design.md` (defined in `libs/shared/src/index.css`), with Lucide icons. Tailwind is limited to this folder; ESLint reports Tailwind classes anywhere else. Wrap the app in `UiProvider` (`@shared/components/ui/provider`) before using them.

The component catalogue is a development page of its own, separate from the app: `npm run catalogue` starts it at `http://localhost:5174` (`vite.catalogue.config.ts`). `npm run dev` and `npm run build` do not include it. It shows every component in its states, with a light/dark/system theme switch. The theme follows the OS unless `data-theme="light"` or `data-theme="dark"` is set on `<html>`.

## Serving the build from the CMS

The CMS serves this app at `/workspace/`, next to `/editor/` and `/admin/`. The trailing `/` is part of the URL: the asset URLs are relative to it.

- `npm run build` writes `dist/`. The Maven module in this folder (`pom.xml`, `assembly/workspace-ui.xml`, parent `cms-genaix-ui`) only packages that `dist/` into the `workspace-ui` zip under `workspace/`; it does not run npm. Build `dist/` first, as the "Build UI" stage of the `Jenkinsfile` does (`npm ci` and `npm run build` in `cms-genaix-ui/`).
- `cms-oss-server` unpacks the zip into its `webroot`, and `OSSRunner` maps `/workspace/*` to it.

The build works under any path, without rebuilding for it:

- Asset URLs are relative (`base: './'` in `vite.config.ts`). In `index.html`, files from the public folder (`libs/shared/public`, `publicDir` in `vite.config.ts`) keep a leading `/` (`/favicon.png`); Vite rewrites them to relative URLs in the build. In code, reference them through `import.meta.env.BASE_URL`.
- Routing uses hash history (`src/router.tsx`), like the CMS's own UIs: a session is at `<app path>/#/sessions/<id>`, so the CMS only ever has to serve `index.html` at the app's own path.

`/rest` and `/rest/proxy/genaix` stay absolute: both are same-origin paths on the CMS host. The CMS REST calls send no `sid`, only the browser's CMS session cookie; the CMS accepts that, and offers `POST /rest/admin/token`, from the `hotfix-6.6.x` line of `cms-oss` on.
