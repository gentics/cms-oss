# Design Studio

One of the GenAIx UIs in `cms-genaix-ui/` (see its README). Install dependencies at the root of `cms-genaix-ui/` (`npm ci`).

The first version is a skeleton: the CMS login of the Workspace (`LoginGate` from `libs/shared`) and a start page (`src/pages/StartPage`). Routing uses hash history (`src/router.tsx`).

- `npm run dev` starts it at `http://localhost:5175`. Without `CMS_PROXY_TARGET` (`.env.local`, see `.env.example`) the dev server answers the logged-in user itself (`libs/shared/vite/devCmsStub.ts`); with it, `/rest` goes to that CMS.
- `npm run build` writes `dist/`. The Maven module in this folder (`pom.xml`, `assembly/design-studio.xml`) packages it into the `design-studio` zip under `studio/`, which the CMS serves at `/studio/`.
