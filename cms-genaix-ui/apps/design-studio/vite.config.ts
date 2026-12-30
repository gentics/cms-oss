import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

import { devCmsStub } from '../../libs/shared/vite/devCmsStub.ts';
import { genaixDevProxy } from '../../libs/shared/vite/genaixDevProxy.ts';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
    // Only GENAIX_* and CMS_* variables, read here on the dev server. They have no VITE_ prefix, so
    // they never reach the browser bundle. None has a default; see `.env.example`.
    const env = loadEnv(mode, import.meta.dirname, ['GENAIX_', 'CMS_']);
    const cmsProxyTarget = env.CMS_PROXY_TARGET;
    // /rest/proxy/genaix, shared with the Workspace; throws at startup when a GENAIX_ value is missing.
    const genaixProxy = genaixDevProxy(env);

    return {
        // Relative asset URLs in the build, so the CMS can serve `dist/` under `/studio/`, like the
        // Workspace under `/workspace/`. The dev server keeps `/`.
        base: './',

        // The favicon is shared with the Workspace (libs/shared/public).
        publicDir: path.resolve(import.meta.dirname, '../../libs/shared/public'),

        plugins: [
            react(),

            // Tailwind, for the component layer in libs/shared/src/components/ui only (see ui.css).
            tailwindcss(),

            // Without a CMS, the dev server answers the logged-in user itself, and without GenAIx also `GET /me`.
            ...(cmsProxyTarget ? [] : [devCmsStub({ genaixMe: Object.keys(genaixProxy).length === 0 })]),
        ],

        // Same `@/` and `@shared/` aliases as `vitest.config.ts` and the `paths` in `tsconfig.app.json`.
        resolve: {
            alias: {
                '@': path.resolve(import.meta.dirname, './src'),
                '@shared': path.resolve(import.meta.dirname, '../../libs/shared/src'),
            },
        },

        server: {
            // Next to the Workspace's 5173 and the catalogue's 5174.
            port: 5175,
            strictPort: true,

            // In production the Studio is served from the CMS host, so /rest is same-origin. In
            // development the dev server forwards it to a CMS and keeps the CMS cookies on localhost.
            proxy: {
                // GenAIx (libs/shared/vite/genaixDevProxy.ts). Listed before /rest, so it wins over the CMS forward below.
                ...genaixProxy,

                ...(cmsProxyTarget
                    ? {
                        '/rest': {
                            target: cmsProxyTarget,
                            changeOrigin: true,
                            cookieDomainRewrite: '',
                        },
                    }
                    : {}),
            },
        },
    };
});
