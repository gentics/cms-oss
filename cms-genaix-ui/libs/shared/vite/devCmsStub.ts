import type { Plugin } from 'vite';

/**
 * Development only, while no CMS is configured (`CMS_PROXY_TARGET` empty): the dev server stands in
 * for the CMS. It answers `GET /rest/user/me` with a fixed dev user, so the app is logged in without
 * a login, and `POST /rest/auth/logout` with an empty success. It answers `POST /rest/admin/token`
 * with a fixed test token, so a session can be started against the GenAIx mock, which accepts any
 * token (except the prefixes `invalid_`, `mismatch_` and `unreachable_`, which test its error cases).
 * It grants `GET /rest/perm/publish/page/{id}`, so the dev user may publish every page. It answers
 * `GET /rest/i18n/get` with English, so the app runs in English.
 * It answers `GET /rest/task` and `GET /rest/task/count` with no tasks.
 * Every other `/rest` call still has no CMS behind it.
 */
export function devCmsStub(): Plugin {
    return {
        name: 'dev-cms-stub',
        apply: 'serve',
        configureServer(server) {
            // Mounted on the path, so `req.url` is what follows it: only the exact path is answered.
            const answer = (path: string, method: string, body: unknown) => {
                server.middlewares.use(path, (req, res, next) => {
                    if (req.method !== method || (req.url ?? '/').split('?')[0] !== '/') {
                        next();

                        return;
                    }

                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify(body));
                });
            };

            answer('/rest/user/me', 'GET', { user: { id: 0, login: 'dev', firstName: 'Dev', lastName: 'User' } });
            answer('/rest/auth/logout', 'POST', { responseInfo: { responseCode: 'OK' } });
            answer('/rest/task', 'GET', { items: [], numItems: 0, hasMoreItems: false, responseInfo: { responseCode: 'OK' } });
            answer('/rest/task/count', 'GET', { counts: {}, responseInfo: { responseCode: 'OK' } });
            answer('/rest/i18n/get', 'GET', { responseInfo: { responseCode: 'OK' }, code: 'en' });

            server.middlewares.use('/rest/perm/publish/page', (req, res, next) => {
                // Mounted on the path, so `req.url` is `/{id}` and the query.
                if (req.method !== 'GET' || !/^\/\d+$/.test((req.url ?? '/').split('?')[0]!)) {
                    next();

                    return;
                }

                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ granted: true }));
            });

            server.middlewares.use('/rest/admin/token', (req, res, next) => {
                // Mounted on the path, so `req.url` is what follows it: only the exact path is answered.
                if (req.method !== 'POST' || (req.url ?? '/').split('?')[0] !== '/') {
                    next();

                    return;
                }

                let body = '';

                req.on('data', (chunk: Buffer) => {
                    body += chunk.toString();
                });
                req.on('end', () => {
                    let requested: { name?: unknown; expires?: unknown } = {};

                    try {
                        requested = JSON.parse(body) as typeof requested;
                    } catch {
                        // A body that is not JSON gets the defaults.
                    }

                    const now = Math.floor(Date.now() / 1000);

                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({
                        token: 'devtok_workspace',
                        id: 0,
                        userId: 0,
                        name: typeof requested.name === 'string' ? requested.name : 'genaix-workspace-dev',
                        cdate: now,
                        expires: typeof requested.expires === 'number' ? requested.expires : 0,
                        lastUsed: 0,
                        valid: true,
                    }));
                });
            });
        },
    };
}
