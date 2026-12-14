# Design Studio

One of the GenAIx UIs in `cms-genaix-ui/` (see its README). Install dependencies at the root of `cms-genaix-ui/` (`npm ci`).

The first version is a skeleton: the CMS login of the Workspace (`LoginGate` from `libs/shared`) and a start page (`src/pages/StartPage`). Routing uses hash history (`src/router.tsx`).

- `npm run dev` starts it at `http://localhost:5175`. Without `CMS_PROXY_TARGET` (`.env.local`, see `.env.example`) the dev server answers the logged-in user itself (`libs/shared/vite/devCmsStub.ts`); with it, `/rest` goes to that CMS.
- GenAIx: the dev server serves `/rest/proxy/genaix` like the Workspace's, from the same code (`libs/shared/vite/genaixDevProxy.ts`): set `GENAIX_API_URL`, `GENAIX_API_TOKEN` and `GENAIX_SUBJECT` in `.env.local` (direct mode), or `CMS_PROXY_TARGET` and `GENAIX_VIA_CMS=true` (proxied mode). The variables are described in the Workspace README, "Local GenAIx API".
- `npm run test:run` runs the Vitest tests in `src/`; `npm run test:e2e` runs the Playwright tests in `e2e/` and starts the dev server itself (browsers first: `npx playwright install`).
- `npm run build` writes `dist/`. The Maven module in this folder (`pom.xml`, `assembly/design-studio.xml`) packages it into the `design-studio` zip under `studio/`, which the CMS serves at `/studio/`.
