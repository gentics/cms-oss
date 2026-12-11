import path from 'node:path';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

import { devCmsStub } from '../../libs/shared/vite/devCmsStub.ts';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
    // Only GENAIX_* and CMS_* variables, read here on the dev server. They have no VITE_ prefix, so
    // they never reach the browser bundle. None has a default; see `.env.example`.
    const env = loadEnv(mode, import.meta.dirname, ['GENAIX_', 'CMS_']);
    const genaixApiUrl = env.GENAIX_API_URL;
    const genaixApiToken = env.GENAIX_API_TOKEN;
    const genaixSubject = env.GENAIX_SUBJECT;
    const cmsProxyTarget = env.CMS_PROXY_TARGET;
    // Proxied mode: /rest/proxy/genaix goes to the custom proxy of the CMS at CMS_PROXY_TARGET, which
    // adds the installation token and the identity assertion, as in production. Needed for a GenAIx
    // installation with a CMS key, which refuses direct mode (09-integration-guide.md, section 3).
    const genaixViaCms = !!cmsProxyTarget && env.GENAIX_VIA_CMS === 'true';
    // Direct mode only with a GenAIx URL; without one there is no /rest/proxy/genaix, so the dev
    // server (and Playwright, which starts it) still runs without GenAIx.
    const genaixDirect = !genaixViaCms && !!genaixApiUrl;
    if (genaixDirect && (!genaixApiToken || !genaixSubject)) {
        // Fail at startup rather than send `Bearer undefined` on every request.
        const missing = [!genaixApiToken && 'GENAIX_API_TOKEN', !genaixSubject && 'GENAIX_SUBJECT'].filter(Boolean);
        throw new Error(`GENAIX_API_URL is set, but not ${missing.join(' and ')} (see .env.example).`);
    }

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
                // Stands in for the CMS proxy in direct mode (09-integration-guide.md, section 3,
                // "a development proxy in direct mode"): forward all of /rest/proxy/genaix, drop the
                // browser's credentials and identity, and set the installation token and
                // X-GCMS-Subject server-side. X-GenAIx-Installation is cleared, since it would switch
                // the request into proxied mode. Listed before /rest, so it wins over the CMS forward below.
                // With GENAIX_VIA_CMS it is left out, and the /rest forward sends it to the CMS proxy;
                // without GENAIX_API_URL as well.
                ...(!genaixDirect
                    ? {}
                    : {
                        '/rest/proxy/genaix/': {
                            target: genaixApiUrl,
                            changeOrigin: true,
                            rewrite: (path) => path.replace(/^\/rest\/proxy\/genaix/, ''),
                            configure: (proxy) => {
                                proxy.on('proxyReq', (proxyReq) => {
                                    proxyReq.removeHeader('Cookie');
                                    proxyReq.removeHeader('X-GenAIx-Installation');
                                    proxyReq.setHeader('Authorization', `Bearer ${genaixApiToken}`);
                                    proxyReq.setHeader('X-GCMS-Subject', genaixSubject);
                                });
                            },
                        },
                    }),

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
