import type { ServerResponse } from 'node:http';

import type { Plugin } from 'vite';

/**
 * Development only, while no CMS is configured (`CMS_PROXY_TARGET` empty): the dev server stands in
 * for the CMS. It answers `GET /rest/user/me` with a fixed dev user, so the app is logged in without
 * a login, and `POST /rest/auth/logout` with an empty success. It answers `POST /rest/admin/token`
 * with a fixed test token, so a session can be started against the GenAIx mock, which accepts any
 * token (except the prefixes `invalid_`, `mismatch_` and `unreachable_`, which test its error cases).
 * It grants `GET /rest/perm/publish/page/{id}`, so the dev user may publish every page. It answers
 * `GET /rest/i18n/get` with English, so the app runs in English.
 * It answers `GET /rest/task` and `GET /rest/task/count` with no tasks, and `GET /rest/node` with two master nodes (41
 * and 42, those of the Design Studio's two sets) and a channel of the first.
 * For the Design Studio it serves the files-private storage of the package `design-studio` (`devDesignFiles`): two
 * template sets under `branches/<branch id>/`, listed, read, uploaded and deleted file by file, and lists
 * (`GET /rest/branch`), creates (`POST /rest/branch`, `409` for a name taken) and deletes (`DELETE /rest/branch/{id}`)
 * branches. What is created or deleted stays so until the dev server restarts.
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
            answer('/rest/node', 'GET', {
                items: [
                    { id: 41, name: 'Stadtwerke', folderId: 410, type: 'node' },
                    { id: 42, name: 'Messe', folderId: 420, type: 'node' },
                    { id: 43, name: 'Stadtwerke Kampagne', folderId: 430, type: 'channel', inheritedFromName: 'Stadtwerke' },
                ],
                numItems: 3,
                responseInfo: { responseCode: 'OK' },
            });

            if (genaixMe) {
                // A `Me` of the contract (openapi.yaml), with dev values.
                answer('/rest/proxy/genaix/me', 'GET', {
                    installation: { id: '00000000-0000-4000-8000-000000000000', name: 'dev', cms_base_url: 'http://localhost:5175' },
                    user: { subject: 'dev' },
                    mcp_connections: [],
                    capabilities: { workflows: ['design_create'], upload_max_bytes: 26214400, models: [] },
                });
            }

            // The Design Studio's template sets: the files-private storage of the package `design-studio`, and the
            // branches the sets are worked on in.
            const designFiles = devDesignFiles(Date.now());
            // The CMS branches by id, with their names: the sets' own ones are named after their targets.
            const branches = new Map([...designFiles.keys()].filter((path) => path.endsWith('/design.json')).map((path) => {
                const id = path.split('/')[1]!;

                return [id, (JSON.parse(designFiles.get(path)!) as { target_id: string }).target_id];
            }));
            const notFound = (res: ServerResponse) => {
                res.statusCode = 404;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ messages: [{ message: 'Not found', type: 'CRITICAL' }] }));
            };

            server.middlewares.use(`/rest/devtools/packages/${DESIGN_PACKAGE}/files-private`, (req, res, next) => {
                // Mounted on the path, so `req.url` is `/?path=<dir>` for a listing, `/{path}` for a file and `/{dir}/`
                // for an upload into a directory.
                const [route = '/', search = ''] = (req.url ?? '/').split('?');
                const filePath = decodeURIComponent(route.slice(1));

                // Uploading files (multipart, one part per file): created or replaced until the dev server restarts.
                if (req.method === 'POST' && route.endsWith('/')) {
                    const directory = filePath.replace(/\/$/, '');
                    const chunks: Buffer[] = [];

                    req.on('data', (chunk: Buffer) => chunks.push(chunk));
                    req.on('end', () => {
                        void new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type'] ?? '' } }).formData().then(async (form) => {
                            for (const part of form.values()) {
                                if (typeof part !== 'string') {
                                    designFiles.set(directory ? `${directory}/${part.name}` : part.name, await part.text());
                                }
                            }

                            res.statusCode = 201;
                            res.end();
                        }, () => {
                            res.statusCode = 400;
                            res.end();
                        });
                    });

                    return;
                }

                // Deleting a file: gone until the dev server restarts.
                if (req.method === 'DELETE' && filePath) {
                    if (designFiles.delete(filePath)) {
                        res.statusCode = 204;
                        res.end();
                    } else {
                        notFound(res);
                    }

                    return;
                }

                if (req.method !== 'GET') {
                    next();

                    return;
                }

                if (filePath) {
                    const text = designFiles.get(filePath);

                    if (text === undefined) {
                        notFound(res);
                    } else {
                        res.setHeader('Content-Type', 'text/plain');
                        res.end(text);
                    }

                    return;
                }

                // A directory exists while a file lies in it: its entries, directories first.
                const dir = new URLSearchParams(search).get('path') ?? '';
                const prefix = dir ? `${dir}/` : '';
                const files: string[] = [];
                const dirs = new Set<string>();

                for (const path of designFiles.keys()) {
                    if (path.startsWith(prefix)) {
                        const [first, ...rest] = path.slice(prefix.length).split('/');

                        if (rest.length) {
                            dirs.add(first!);
                        } else {
                            files.push(first!);
                        }
                    }
                }

                if (!files.length && !dirs.size) {
                    notFound(res);

                    return;
                }

                const entry = (name: string, directory: boolean) => ({ path: `${prefix}${name}`, name, directory, size: directory ? 0 : designFiles.get(`${prefix}${name}`)!.length, lastModified: 0 });
                const items = [...[...dirs].map((name) => entry(name, true)), ...files.map((name) => entry(name, false))];

                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ items, numItems: items.length }));
            });

            server.middlewares.use('/rest/branch', (req, res, next) => {
                // Mounted on the path, so `req.url` is `/` to list or create branches and `/{id}` for one.
                const route = (req.url ?? '/').split('?')[0]!;

                if (req.method === 'GET' && route === '/') {
                    const items = [...branches].map(([id, name]) => ({ id: Number(id), name }));

                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ items, numItems: items.length, responseInfo: { responseCode: 'OK' } }));

                    return;
                }

                // Creating a branch: a new id, or `409` for a name another branch has.
                if (req.method === 'POST' && route === '/') {
                    let body = '';

                    req.on('data', (chunk: Buffer) => {
                        body += chunk.toString();
                    });
                    req.on('end', () => {
                        let name: unknown;

                        try {
                            ({ name } = JSON.parse(body) as { name?: unknown });
                        } catch {
                            // A body that is not JSON has no name.
                        }

                        res.setHeader('Content-Type', 'application/json');

                        if (typeof name !== 'string' || !name) {
                            res.statusCode = 400;
                            res.end(JSON.stringify({ messages: [{ message: 'The name is missing', type: 'CRITICAL' }] }));
                        } else if ([...branches.values()].includes(name)) {
                            res.statusCode = 409;
                            res.end(JSON.stringify({ messages: [{ message: `Ein Branch mit dem Namen '${name}' existiert bereits.`, type: 'CRITICAL' }] }));
                        } else {
                            const id = Math.max(0, ...[...branches.keys()].map(Number)) + 1;

                            branches.set(String(id), name);
                            res.end(JSON.stringify({ branch: { id, name }, responseInfo: { responseCode: 'OK' } }));
                        }
                    });

                    return;
                }

                const id = /^\/([^/]+)$/.exec(route)?.[1];

                if (req.method !== 'DELETE' || !id) {
                    next();

                    return;
                }

                if (branches.delete(decodeURIComponent(id))) {
                    res.statusCode = 204;
                    res.end();
                } else {
                    notFound(res);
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

// The package that holds the Design Studio's template sets (`DESIGN_PACKAGE` of its `templateSetService`).
const DESIGN_PACKAGE = 'design-studio';

// The files-private storage of `DESIGN_PACKAGE`, by path: two template sets, each in its branch's directory, with
// their `design.json` (`12-design-studio-files.md` §2) and the page files of their current revision; their times
// counted back from `now`.
function devDesignFiles(now: number): Map<string, string> {
    const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
    const sets = [
        {
            branch: '12',
            design: {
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
            pages: ['home.de.html', 'home.en.html', 'news.de.html', 'contact.de.html'],
        },
        {
            branch: '15',
            design: {
                target_id: 'messe-2027',
                source_node_id: 3,
                node_id: 42,
                base: 'base/',
                current_revision: 'r0001-9b10',
                revisions: [
                    { id: 'r0001-9b10', previous: null, status: 'draft', by: 'genaix', at: at(72) },
                ],
            },
            pages: ['home.de.html'],
        },
    ];
    const files = new Map<string, string>();

    for (const { branch, design, pages } of sets) {
        const dir = `branches/${branch}/design`;

        files.set(`${dir}/design.json`, JSON.stringify(design));

        for (const page of pages) {
            files.set(`${dir}/revisions/${design.current_revision}/pages/${page}`, '<!DOCTYPE html><title>Dev page</title>');
        }
    }

    return files;
}
