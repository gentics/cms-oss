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
 * For the Design Studio it answers `GET /rest/devtools/packages` with three packages, two of them design targets
 * whose `design/design.json` it serves from `files-internal` (`devDesigns`); another package's is `404`. `DELETE` of
 * a design target's package removes it until the dev server restarts.
 * With `genaixMe` (the Design Studio, while the dev server has no GenAIx, `genaixDevProxy`) it answers
 * `GET /rest/proxy/genaix/me` with a dev identity that may start `design_create`, so the Studio's access check passes.
 * Every other `/rest` call still has no CMS behind it.
 */
export function devCmsStub({ genaixMe = false }: { genaixMe?: boolean } = {}): Plugin {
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

            if (genaixMe) {
                // A `Me` of the contract (openapi.yaml), with dev values.
                answer('/rest/proxy/genaix/me', 'GET', {
                    installation: { id: '00000000-0000-4000-8000-000000000000', name: 'dev', cms_base_url: 'http://localhost:5175' },
                    user: { subject: 'dev' },
                    mcp_connections: [],
                    capabilities: { workflows: ['design_create'], upload_max_bytes: 26214400, models: [] },
                });
            }

            // The Design Studio's template sets: the packages, and the design.json of the two design targets.
            const designs = devDesigns(Date.now());

            server.middlewares.use('/rest/devtools/packages', (req, res, next) => {
                // Mounted on the path, so `req.url` is `/` for the list, `/{name}` for a package and
                // `/{name}/files-internal/{path}` for a file.
                const path = (req.url ?? '/').split('?')[0]!;
                const file = /^\/([^/]+)\/files-internal\/design\/design\.json$/.exec(path);
                const pkg = /^\/([^/]+)$/.exec(path);

                // Deleting a design target's package: gone until the dev server restarts.
                if (req.method === 'DELETE' && pkg) {
                    const name = decodeURIComponent(pkg[1]!);

                    if (designs[name]) {
                        delete designs[name];
                        res.statusCode = 204;
                        res.end();
                    } else {
                        res.statusCode = 404;
                        res.setHeader('Content-Type', 'application/json');
                        res.end(JSON.stringify({ messages: [{ message: 'Not found', type: 'CRITICAL' }] }));
                    }

                    return;
                }

                if (req.method !== 'GET' || (path !== '/' && !file)) {
                    next();

                    return;
                }

                res.setHeader('Content-Type', 'application/json');

                if (path === '/') {
                    const items = [{ name: 'corporate' }, ...Object.keys(designs).map((name) => ({ name }))];

                    res.end(JSON.stringify({ items, numItems: items.length }));
                } else if (file && designs[decodeURIComponent(file[1]!)]) {
                    res.end(JSON.stringify(designs[decodeURIComponent(file[1]!)]));
                } else {
                    res.statusCode = 404;
                    res.end(JSON.stringify({ messages: [{ message: 'Not found', type: 'CRITICAL' }] }));
                }
            });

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

// Two design targets' `design.json` (`12-design-studio-files.md` §2), by package, their times counted back from `now`.
function devDesigns(now: number): Record<string, unknown> {
    const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();

    return {
        'design-stadtwerke-relaunch': {
            target_id: 'stadtwerke-relaunch',
            source_node_id: 3,
            node_id: 41,
            base: 'base/',
            current_revision: 'r0002-7f3a',
            revisions: [
                { id: 'r0002-7f3a', previous: 'r0001-4c2d', status: 'verified', by: 'genaix', at: at(2) },
                { id: 'r0001-4c2d', previous: null, status: 'verified', by: 'genaix', at: at(26) },
            ],
        },
        'design-messe-2027': {
            target_id: 'messe-2027',
            source_node_id: 3,
            node_id: 42,
            base: 'base/',
            current_revision: 'r0001-9b10',
            revisions: [
                { id: 'r0001-9b10', previous: null, status: 'draft', by: 'genaix', at: at(72) },
            ],
        },
    };
}
