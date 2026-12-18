import type { ProxyOptions } from 'vite';

/**
 * Development only: the dev server's `server.proxy` entry for `/rest/proxy/genaix`, from the `GENAIX_*` and
 * `CMS_PROXY_TARGET` variables of `loadEnv` (see `.env.example`). Listed before `/rest`, so it wins over the CMS
 * forward. Empty in proxied mode and without `GENAIX_API_URL`.
 */
export function genaixDevProxy(env: Record<string, string>): Record<string, ProxyOptions> {
    const genaixApiUrl = env.GENAIX_API_URL;
    const genaixApiToken = env.GENAIX_API_TOKEN;
    const genaixSubject = env.GENAIX_SUBJECT;
    // Proxied mode: /rest/proxy/genaix goes to the custom proxy of the CMS at CMS_PROXY_TARGET, which
    // adds the installation token and the identity assertion, as in production. Needed for a GenAIx
    // installation with a CMS key, which refuses direct mode (09-integration-guide.md, section 3).
    const genaixViaCms = !!env.CMS_PROXY_TARGET && env.GENAIX_VIA_CMS === 'true';
    // Direct mode only with a GenAIx URL; without one there is no /rest/proxy/genaix, so the dev
    // server (and Playwright, which starts it) still runs without GenAIx.
    const genaixDirect = !genaixViaCms && !!genaixApiUrl;
    if (genaixDirect && (!genaixApiToken || !genaixSubject)) {
        // Fail at startup rather than send `Bearer undefined` on every request.
        const missing = [!genaixApiToken && 'GENAIX_API_TOKEN', !genaixSubject && 'GENAIX_SUBJECT'].filter(Boolean);
        throw new Error(`GENAIX_API_URL is set, but not ${missing.join(' and ')} (see .env.example).`);
    }

    // Stands in for the CMS proxy in direct mode (09-integration-guide.md, section 3,
    // "a development proxy in direct mode"): forward all of /rest/proxy/genaix, drop the
    // browser's credentials and identity, and set the installation token and
    // X-GCMS-Subject server-side. X-GenAIx-Installation is cleared, since it would switch
    // the request into proxied mode.
    // With GENAIX_VIA_CMS it is left out, and the /rest forward sends it to the CMS proxy;
    // without GENAIX_API_URL as well.
    return !genaixDirect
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
        };
}
