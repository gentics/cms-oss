# CMS GenAIx UIs

The GenAIx UIs of the CMS as one npm-workspaces monorepo (React, TypeScript, Vite):

| Package | What | Served by the CMS at | Maven artifact |
| --- | --- | --- | --- |
| [`apps/workspace-ui`](apps/workspace-ui) | Workspace, the AI co-pilot for editors | `/workspace/` | `com.gentics.cms-oss:workspace-ui` (zip) |
| [`apps/design-studio`](apps/design-studio) | Design Studio | `/studio/` | `com.gentics.cms-oss:design-studio` (zip) |
| [`libs/shared`](libs/shared) | Code both apps use: component layer, design tokens, CMS and GenAIx clients, login, i18n | – | – |

The library has no build of its own: the apps import its source through the `@shared/` alias (`tsconfig.app.json`, `vite.config.ts`, `vitest.config.ts`).

## Development

Requires Node.js `>=26.4.0` and npm `>=11` (`.nvmrc`).

```sh
npm ci                 # once, here at the root: installs all workspaces
npm run check          # typecheck, lint, tests and build of every workspace
cd apps/workspace-ui && npm run dev     # http://localhost:5173
cd apps/design-studio && npm run dev    # http://localhost:5175
```

Each package has its own `typecheck`, `lint`, `test`, `test:run` scripts; the apps also `dev` and `build`. ESLint has one configuration for all (`eslint.config.js`). Project rules for AI assistance are in `.claude/`.

## Delivery

1. The "Build UI" stage of the `Jenkinsfile` runs `npm ci` and `npm run build` here, which writes the `dist/` of each app.
2. The Maven modules `apps/workspace-ui` and `apps/design-studio` (parent `cms-genaix-ui/pom.xml`) only package their `dist/` into a zip under `workspace/` or `studio/`; they do not run npm.
3. `cms-oss-server` unpacks both zips into its `webroot`, and `OSSRunner` maps `/workspace/*` and `/studio/*` to them.

Both apps use relative asset URLs and hash routing, so they work under any path. With Keycloak, the Keycloak client must accept each app's URL as a redirect URI (e.g. `https://cms.example.com/workspace/*` and `https://cms.example.com/studio/*`).
