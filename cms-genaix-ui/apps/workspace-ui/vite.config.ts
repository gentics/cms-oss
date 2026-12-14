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
    // /rest/proxy/genaix, shared with the Design Studio; throws at startup when a GENAIX_ value is missing.
    const genaixProxy = genaixDevProxy(env);

    return {
        // Relative asset URLs in the build, so the CMS can serve `dist/` under any path (for example
        // `/tools/workspace/`), like its own UIs. The dev server keeps `/`.
        base: './',

        // The favicon is shared with the Design Studio (libs/shared/public).
        publicDir: path.resolve(import.meta.dirname, '../../libs/shared/public'),
        plugins: [
            react(),

            // Tailwind, for the component layer in src/components/ui only (see ui.css).
            tailwindcss(),

            // Without a CMS, the dev server answers the logged-in user and the CMS API token of a new session.
            ...(cmsProxyTarget ? [] : [devCmsStub()]),
        ],

        // Same `@/` and `@shared/` aliases as `vitest.config.ts` and the `paths` in `tsconfig.app.json`.
        resolve: {
            alias: {
                '@': path.resolve(import.meta.dirname, './src'),
                '@shared': path.resolve(import.meta.dirname, '../../libs/shared/src'),
            },
        },

        server: {
            proxy: {
                // GenAIx (libs/shared/vite/genaixDevProxy.ts). Listed before /rest, so it wins over the CMS forward below.
                ...genaixProxy,

                // In production the UI is served from the CMS host, so /rest is same-origin. In
                // development the dev server forwards it to a CMS and keeps the CMS cookies on localhost.
                ...(cmsProxyTarget
                    ? {
                        '/rest': {
                            target: cmsProxyTarget,
                            changeOrigin: true,
                            cookieDomainRewrite: '',
                        },
                        // The page preview (`PreviewColumn` loads it from this origin), with the CMS
                        // session cookie the /rest login left on localhost.
                        '/alohapage': {
                            target: cmsProxyTarget,
                            changeOrigin: true,
                        },
                    }
                    : {}),
            },
        },
    };
});
