# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project context

`cms-genaix-ui/` is the monorepo for the GenAIx user interfaces of Gentics CMS (CMP9). It sits in `cms-oss`. GenAIx (built by ioflair) is the AI backend; Gentics builds these UIs.

| Path | What |
| --- | --- |
| `apps/workspace-ui` | Agentic Workspace: content work with GenAIx in a chat |
| `apps/design-studio` | Design Studio: no-code template and design work with GenAIx |
| `libs/shared` | Code both apps use: component layer, design tokens, GenAIx and CMS API clients, login, i18n |

Code that both apps need lives in `libs/shared`. An app never imports from the other app.

### Workspace UI

- Users describe content work in a chat. GenAIx proposes a **plan**; the user adjusts it, accepts it, and publishes the result or requests a review.
- Scenarios:
  - a page from source material (PDF or Word upload)
  - research and reports over the content
  - construct (tag type) creation
  - user administration
  - forms and guidelines
- Domain:
  - A **session** is one conversation. A **plan** is the unit of work, with items, versions, revisions, checks and gates.
  - A session may have several open plans; only one executes at a time.
  - GenAIx streams events (SSE), which the UI renders as message parts.

### Design Studio

- A tool for Template Designers to build a site's template set (templates, constructs and portal templates) from a source: a ZIP of templates, the URL of an existing site, or a briefing with screenshots.
- Flow: import → break the templates down into CMS elements and group them into constructs (tag types) → save → check → publish to the live node.
- Every step can be done manually by the designer or with GenAIx, except the check: GenAIx always does it.
- Feedback: a template set can be shared by link; reviewers place pins and comments directly on the preview.
- With GenAIx it uses the same GenAIx API as the Workspace: sessions, plans, events and interactions.
  - A session with `SessionContext.design_target` is a Design Studio session. The target is set when the session is created and cannot change afterwards.
  - The design files live in a devtools package in the CMS and are read and written through the CMS REST API.
- The Design Studio is an app in this monorepo that shares `libs/shared`. Follow this structure, and take the API shapes from the contract.

### Key constraints (both apps)

- **Contract:** the GenAIx contract in `.claude/contracts/` is the source of truth, and `openapi.yaml` wins over the prose docs. Never invent fields. Start with `.claude/contracts/genaix-docs/INDEX.md` ("Reading path for the Workspace UI"). Grep `openapi.yaml` (~14k lines) and query `mcp-tools.json` (~9.7k lines) with `jq`; never read either whole.
- **API access:** the UIs reach GenAIx only through the CMS custom proxy `/rest/proxy/genaix`, and never call GenAIx or the CMS MCP directly. The browser never holds a GenAIx token.
- **CMS principles:**
  - The CMS REST API is the only write path, always as the logged-in user.
  - A draft is a real, unpublished CMS page.
  - The preview is the CMS's own preview, never rebuilt in the client.
  - Text marked as verbatim is adopted character for character.
- **UI:**
  - UI text goes through `useTranslation()`; every new key goes into both `en` and `de` (`src/i18n/locales/{en,de}/common.json`).
  - Every component must work in the light and the dark theme.

## Working principles

- **Inspect first:** read the relevant code and look for an existing implementation or pattern to reuse before changing anything. Never change files based on assumptions about how the project works.
- **Preserve the architecture:** follow the existing structure; no new patterns because they are preferred. If an architectural change seems necessary, explain why before making it.
- **Smallest change:** no unrelated refactoring, renaming, speculative abstractions, or reformatting of untouched files.
- **Ambiguity:** follow existing conventions; ask when the ambiguity would change the result.
- **Do not invent** API endpoints, fields, auth mechanisms, environment variables, library APIs, configuration options or behavior. If the repository and its docs don't answer it, say so instead of guessing.
- Never claim that tests, lint, typecheck, build or e2e passed unless the command actually ran and succeeded. If a command could not run, say so.

## Architecture rules

| State | Tool |
| --- | --- |
| Local to a component or small subtree | `useState` / `useReducer` |
| Client/UI state shared across components or features | Zustand |
| Server/API state | TanStack Query |
| State that belongs in the URL | TanStack Router search/route params |
| Form state | local React state |

- **Zustand:** stores in `src/store/`, one per feature or domain (`use<Name>Store.ts`), with typed state and actions; components subscribe through selectors. Never server state, and no API calls in stores.
- **TanStack Query** owns all server state: don't copy it into React state or Zustand, use stable query keys, and invalidate or update the affected queries after a mutation.
- **No `fetch()` in components:** they use hooks; HTTP, serialization, error handling and auth live in `src/services/` (e.g. `apiService/apiService.ts`).
- **Web Streams** only where streaming is real (SSE, incremental AI output). Handle cancellation, errors, completion, reader cleanup and decoding; prefer the native APIs.
- **TypeScript:** no type assertion just to silence an error; explicit types at API boundaries. If `any` is unavoidable: `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- <reason>`. Never disable an ESLint rule globally.

## UI layer

- Before building UI, check `src/components/ui/` and the catalogue (`npm run catalogue`). Don't rebuild what the layer has; a missing variant or size goes into the layer component.
- Tailwind is allowed only in `src/components/ui/`; everything else uses the layer's components and CSS Modules (`<Name>.module.css` next to the component). Components added with `npx shadcn add` must be restyled with the design tokens before use.
- Don't restyle a layer component from outside: a CSS Module class on it competes with its Tailwind utilities.
- The layer is shadcn on Base UI, not Radix: compose with the `render` prop (`<DropdownMenuTrigger render={<Button variant="ghost" />}>`), not `asChild`. Checkbox and radio menu items keep the menu open unless they get `closeOnClick`; `finalFocus` on `DropdownMenuContent` sets where focus goes when the menu closes.
- A new or changed layer component or variant goes into the catalogue (texts under `catalogue.*` in both locales) and gets a test next to it.
- Icons: Lucide (`lucide-react`), the icon named in `.claude/rules/design.md` §9 or the nearest one. Never inline `<svg>` paths, not even copied from a design draft.
- `var()` does not work in `@media` conditions: write breakpoints as literal values.
- There is no Prettier; ESLint Stylistic is the only formatter (`npm run format`).

## Testing and done

- Test observable behavior, not implementation details; add or update tests when behavior changes.
- Vitest for units, hooks and API clients; Testing Library for component behavior, queried like a user (`getByRole`, `getByLabelText`, `getByText`); Playwright only for browser-level journeys the other two cannot cover.
- CI is Jenkins only (no GitHub Actions). The root `Jenkinsfile` of `cms-oss` runs just `npm ci` and `npm run build` here: no lint, no unit tests, no e2e. Run `npm run check` (typecheck → lint → `test:run` → build) locally before calling a change done; ESLint warnings fail it (`--max-warnings 0`). If browser behavior is affected, also run `npm run test:e2e`.

## Dependencies

- Add a dependency only when the platform, an existing dependency or a little own code is not enough; prefer native browser and Node.js APIs.
- Change the lockfile only through npm; never edit `package-lock.json` by hand.
- Renovate manages updates; don't upgrade unrelated dependencies during another task.
- Never use `npm install --force` or `--legacy-peer-deps` to hide a dependency problem unless explicitly told to.

## Secrets

- All app code runs in the browser: never expose secrets, tokens or server-only environment variables to it. Only browser-safe values get the `VITE_` prefix; document variables in `.env.example` without secret values.

## Git

- Don't rewrite history; commit only when asked.
- Never commit generated output (`dist/`, `coverage/`, `playwright-report/`, `test-results/`).
- Review the final diff before calling a task done.
- Commit messages: `TICKET-123: description` (e.g. `GPU-2741: …`).

## Changelogs

- Changelog Folder: `cms-oss/cms-oss-changelog/`
- Changelog Types: Defined in `cms-oss/cms-oss-changelog/pom.xml`
