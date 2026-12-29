import type { ServerResponse } from 'node:http';

import type { Plugin } from 'vite';

import { devGenaixDesign } from './devGenaixDesign.ts';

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
 * (`GET /rest/branch`), creates (`POST /rest/branch`, `409` for a name taken), merges (`POST /rest/branch/{id}/merge`,
 * changes nothing) and deletes (`DELETE /rest/branch/{id}`) branches. What is created or deleted stays so until the dev server restarts. The current revision of each set has
 * page files (`devPages`) and, in `assets/`, a stylesheet and two SVG images (`devAssets`); every file is served with
 * the type of its extension (`devFileType`).
 * For the Design Studio's save it answers `GET /rest/node/{41,42}` (both publishing into content repository 1), the
 * one portal implementation assigned to each (`GET /rest/node/{id}/portalimplementations`; Portal Java for 41, Portal
 * PHP for 42), the object property
 * `object.templateName` of templates (`GET /rest/objectproperty`) and the markup language HTML
 * (`GET /rest/markupLanguage`); it keeps every file written to a portal implementation
 * (`PUT /rest/portalimplementations/{id}/content/{path}`, per branch) and serves it back (`GET`), repairs content
 * repository 1 after a short wait (`PUT /rest/contentrepositories/1/structure/repair`), and creates templates
 * (`POST /rest/template`) with ids from 9001 up, keeping their sources; `POST /rest/page/preview` answers the source of
 * the page's template, as the CMS renders a template without tags.
 * With `genaixMe` (the Design Studio, while the dev server has no GenAIx, `genaixDevProxy`) it answers
 * `GET /rest/proxy/genaix/me` with a dev identity that may start `design_create`, so the Studio's access check passes,
 * the Studio's check with GenAIx (`releaseDesignPlan`, not used while the check is a mock) and its save of tag types
 * (`buildDecomposition`): one design session with an authorized CMS credential and its design plan, whose `release`
 * always passes. Its messages, their runs and its events are `devGenaixDesign`'s: a save has completed at once and
 * is only recorded as built, a decomposition writes fixed proposals into the set's files.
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

            // What the Design Studio's save reads: the nodes of its sets with their root folders, the portal
            // implementation of each, the object property that names a page's portal template, and the markup language HTML.
            for (const [id, name, folderId] of [[41, 'Stadtwerke', 410], [42, 'Messe', 420]] as const) {
                answer(`/rest/node/${id}`, 'GET', { node: { id, name, folderId, type: 'node', contentRepositoryId: 1 }, responseInfo: { responseCode: 'OK' } });
                answer(`/rest/node/${id}/portalimplementations`, 'GET', { items: [{ id: id + 100, keyword: `portal-${id}`, name: `${name} Portal`, type: id === 41 ? 'Java' : 'PHP' }], numItems: 1, responseInfo: { responseCode: 'OK' } });
            }

            answer('/rest/objectproperty', 'GET', { items: [{ id: 7, keyword: 'object.templateName', constructId: 5, type: 10006 }], numItems: 1, responseInfo: { responseCode: 'OK' } });
            answer('/rest/markupLanguage', 'GET', { items: [{ id: 1, name: 'HTML', extension: 'html', contentType: 'text/html' }], numItems: 1, responseInfo: { responseCode: 'OK' } });

            // The files of the portal implementations, by `<id>/content/<path>?<query>` (the query names the branch): written
            // with `PUT`, read with `GET`.
            const portalFiles = new Map<string, Buffer>();

            server.middlewares.use('/rest/portalimplementations', (req, res, next) => {
                const url = (req.url ?? '/').slice(1);
                const path = url.split('?')[0]!;

                if (!/^\d+\/content\/.+/.test(path) || (req.method !== 'PUT' && req.method !== 'GET')) {
                    next();

                    return;
                }

                if (req.method === 'GET') {
                    const file = portalFiles.get(url);

                    res.statusCode = file ? 200 : 404;
                    res.setHeader('Content-Type', file ? devFileType(decodeURIComponent(path)) : 'application/json');
                    res.end(file ?? JSON.stringify({ messages: [], responseInfo: { responseCode: 'NOTFOUND' } }));

                    return;
                }

                const chunks: Buffer[] = [];

                req.on('data', (chunk: Buffer) => chunks.push(chunk));
                req.on('end', () => {
                    portalFiles.set(url, Buffer.concat(chunks));
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ file: { id: 1 }, responseInfo: { responseCode: 'OK' } }));
                });
            });

            // Repairing content repository 1: answered after a short wait, as the CMS answers once it is done.
            server.middlewares.use('/rest/contentrepositories/1/structure/repair', (req, res, next) => {
                if (req.method !== 'PUT') {
                    next();

                    return;
                }

                setTimeout(() => {
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({
                        contentRepository: { id: 1, name: 'Dev Mesh', checkStatus: 'ok', checkResult: 'Structure is valid' },
                        responseInfo: { responseCode: 'OK', responseMessage: 'Successfully repaired ContentRepository' },
                    }));
                }, DEV_REPAIR_DELAY_MS);
            });

            // Creating a template: a new id; its source is kept for the preview.
            let templateId = 9001;
            const templateSources = new Map<number, string>();

            server.middlewares.use('/rest/template', (req, res, next) => {
                if (req.method !== 'POST' || (req.url ?? '/').split('?')[0] !== '/') {
                    next();

                    return;
                }

                let body = '';

                req.on('data', (chunk: Buffer) => {
                    body += chunk.toString();
                });
                req.on('end', () => {
                    const { name = 'Template', source = '' } = (JSON.parse(body) as { template?: { name?: string; source?: string } }).template ?? {};
                    const id = templateId++;

                    templateSources.set(id, source);
                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify({ template: { id, name }, responseInfo: { responseCode: 'OK' } }));
                });
            });

            // The preview of an unsaved page: its template's source, or a failure for a template the stub did not create.
            server.middlewares.use('/rest/page/preview', (req, res, next) => {
                if (req.method !== 'POST' || (req.url ?? '/').split('?')[0] !== '/') {
                    next();

                    return;
                }

                let body = '';

                req.on('data', (chunk: Buffer) => {
                    body += chunk.toString();
                });
                req.on('end', () => {
                    const source = templateSources.get((JSON.parse(body) as { page?: { templateId?: number } }).page?.templateId ?? 0);

                    res.setHeader('Content-Type', 'application/json');
                    res.end(JSON.stringify(source === undefined
                        ? { responseInfo: { responseCode: 'FAILURE', responseMessage: 'Rendering the page preview failed' } }
                        : { preview: source, responseInfo: { responseCode: 'OK' } }));
                });
            });

            if (genaixMe) {
                // A `Me` of the contract (openapi.yaml), with dev values.
                answer('/rest/proxy/genaix/me', 'GET', {
                    installation: { id: '00000000-0000-4000-8000-000000000000', name: 'dev', cms_base_url: 'http://localhost:5175' },
                    user: { subject: 'dev' },
                    mcp_connections: [],
                    capabilities: { workflows: ['design_create'], upload_max_bytes: 26214400, models: [] },
                });

                // The Studio's check (`releaseDesignPlan`) and build (`buildDecomposition`) with GenAIx: the user's design session
                // of every set, `dev-design`, holds a CMS credential, so none is created; its design plan `dev-plan` passes every
                // `release`, and the run of a `design_action: save` has completed at once, building nothing (`devGenaixDesign` records it as built and
                // answers the session's messages and events).
                const designPlan = { id: 'dev-plan', workflows: ['design_create'], status: 'done', version: 1, summary: 'Design', created_at: new Date().toISOString() };

                answer('/rest/proxy/genaix/mcp/connections', 'GET', { items: [{ id: 'dev-cms', connector: 'cms', default: true }] });
                answer('/rest/proxy/genaix/sessions', 'GET', { items: [{ id: 'dev-design', status: 'active', labels: [] }], next_cursor: null });
                answer('/rest/proxy/genaix/sessions/dev-design', 'GET', { id: 'dev-design', status: 'active', authorizations: [{ connection_id: 'dev-cms', status: 'authorized' }] });
                answer('/rest/proxy/genaix/sessions/dev-design/plans', 'GET', { items: [designPlan] });
                answer('/rest/proxy/genaix/sessions/dev-design/plans/dev-plan/transitions', 'POST', { ...designPlan, status: 'released' });
                answer('/rest/proxy/genaix/sessions/dev-design/runs/dev-run', 'GET', { id: 'dev-run', status: 'completed', started_at: new Date().toISOString(), step_count: 0 });
            }

            // The Design Studio's template sets: the files-private storage of the package `design-studio`, and the
            // branches the sets are worked on in.
            const designFiles = devDesignFiles(Date.now());
            // The CMS branches by id, each named after its set.
            const branches = new Map([...designFiles.keys()].filter((path) => path.endsWith('/design.json')).map((path) => {
                const id = path.split('/')[1]!;

                return [id, (JSON.parse(designFiles.get(path)!) as { name: string }).name];
            }));
            // The messages and events of GenAIx's design session `dev-design`, whose decompositions are written into these files.
            if (genaixMe) {
                devGenaixDesign(server, designFiles);
            }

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
                        res.setHeader('Content-Type', devFileType(filePath));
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

                // Merging a branch (the Design Studio's test publishing): accepted for an existing branch, which stays.
                const merged = /^\/([^/]+)\/merge$/.exec(route)?.[1];

                if (req.method === 'POST' && merged) {
                    if (branches.has(decodeURIComponent(merged))) {
                        res.setHeader('Content-Type', 'application/json');
                        res.end(JSON.stringify({ conflicts: [], responseInfo: { responseCode: 'OK' } }));
                    } else {
                        notFound(res);
                    }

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
// their `design.json` (`12-design-studio-files.md` §2) and the `decomposition.json` (§3), page files (`devPages`) and
// assets (`devAssets`) of their current revision; their times counted back from `now`.
function devDesignFiles(now: number): Map<string, string> {
    const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
    const sets = [
        {
            branch: '12',
            design: {
                set_id: '12',
                name: 'stadtwerke-relaunch',
                status: 'decomposed',
                variant: 'imported',
                branch_id: 12,
                node_id: 41,
                current_revision: 'r0002-7f3a',
                revisions: [
                    { id: 'r0001-4c2d', previous: null, label: 'Imported stadtwerke.zip', by: 'ui', at: at(26) },
                    { id: 'r0002-7f3a', previous: 'r0001-4c2d', label: 'Decomposed', by: 'genaix', at: at(2) },
                ],
            },
        },
        {
            branch: '15',
            design: {
                set_id: '15',
                name: 'messe-2027',
                status: 'reviewed',
                variant: 'imported',
                branch_id: 15,
                node_id: 42,
                current_revision: 'r0001-9b10',
                revisions: [
                    { id: 'r0001-9b10', previous: null, label: 'Imported messe-2027.zip', by: 'ui', at: at(72) },
                ],
            },
        },
    ];
    const pages = devPages();
    const assets = devAssets();
    const files = new Map<string, string>();

    for (const { branch, design } of sets) {
        const dir = `branches/${branch}/design`;
        const variant = `${dir}/revisions/${design.current_revision}/variants/${design.variant}`;

        files.set(`${dir}/design.json`, JSON.stringify(design));
        // As an import writes it, without the hashes of the files: no tag types yet.
        files.set(`${dir}/revisions/${design.current_revision}/decomposition.json`, JSON.stringify({ revision_id: design.current_revision, page_types: [], locked_files: {}, tag_types: [] }));

        for (const [name, html] of Object.entries(pages[branch] ?? {})) {
            files.set(`${variant}/pages/${name}`, html);
        }

        for (const [name, body] of Object.entries(assets[branch] ?? {})) {
            files.set(`${variant}/assets/${name}`, body);
        }
    }

    return files;
}

// The type a design file is served with, by its extension: the frame needs it for the pages' stylesheets and images.
// How long the stub's content repository repair takes, so that the Studio's save shows its progress.
const DEV_REPAIR_DELAY_MS = 1500;

function devFileType(path: string): string {
    const types: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', svg: 'image/svg+xml' };

    return types[path.slice(path.lastIndexOf('.') + 1)] ?? 'text/plain';
}

// The look of a design target's pages: its name, colours and font.
interface DevLook {
    brand: string;
    primary: string;
    accent: string;
    background: string;
    text: string;
    muted: string;
    surface: string;
    font: string;
    radius: number;
}

const stadtwerke: DevLook = { brand: 'Stadtwerke', primary: '#00658f', accent: '#f2a900', background: '#ffffff', text: '#1d2b36', muted: '#5b6b78', surface: '#f3f7fa', font: 'system-ui, sans-serif', radius: 10 };
const messe: DevLook = { brand: 'Messe 2027', primary: '#7a3e9d', accent: '#ff5c8a', background: '#15111c', text: '#f4effa', muted: '#b7a9c7', surface: '#221a2d', font: 'Georgia, serif', radius: 2 };

// The assets of the design targets' current revisions (`assets/`, `12-design-studio-files.md` §2), by branch and file
// name: a stylesheet the pages link (`../assets/site.css`), which takes a pattern of its own, and the
// home page's hero image.
function devAssets(): Record<string, Record<string, string>> {
    const css = (look: DevLook) => `/* ${look.brand} */
footer { background-image: url(pattern.svg); background-size: 24px 24px; }
@media (max-width: 640px) {
  [style*="grid-template-columns"] { grid-template-columns: 1fr !important; }
  header, section, footer { padding-left: 20px !important; padding-right: 20px !important; }
  h1 { font-size: 32px !important; }
}
`;
    const hero = (look: DevLook) => `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${look.primary}"/><stop offset="1" stop-color="${look.accent}"/></linearGradient></defs>
<rect width="800" height="500" fill="url(#g)"/><circle cx="620" cy="140" r="70" fill="#fff" fill-opacity=".35"/>
<path d="M0 380 Q200 280 400 360 T800 330 V500 H0Z" fill="#fff" fill-opacity=".25"/><path d="M0 430 Q250 360 520 420 T800 410 V500 H0Z" fill="#fff" fill-opacity=".35"/>
</svg>
`;
    const pattern = (look: DevLook) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><circle cx="12" cy="12" r="1.5" fill="${look.muted}" fill-opacity=".35"/></svg>
`;
    const files = (look: DevLook) => ({
        'site.css': css(look),
        'hero.svg': hero(look),
        'pattern.svg': pattern(look),
    });

    return { '12': files(stadtwerke), '15': files(messe) };
}

// The page files of the design targets' current revisions, by branch and file name (`<page_type>.<lang>.html`,
// `12-design-studio-files.md` §2), each template with its own layout (home, article list, contact form, programme
// table, exhibitor grid, prices, article) and each target with its own look. Styles are mostly inline; each page links
// its variant's `assets/site.css` (`devAssets`), whose rules stack the columns below 640 px, so the mobile width shows
// a mobile layout. The home page's hero is `assets/hero.svg`; a gradient stands in for every other image.
function devPages(): Record<string, Record<string, string>> {
    const image = (look: DevLook, height: number) => `<div style="height:${height}px;border-radius:${look.radius}px;background:linear-gradient(135deg,${look.primary},${look.accent})"></div>`;
    const button = (look: DevLook, label: string) => `<span style="display:inline-block;padding:12px 22px;border-radius:${look.radius}px;background:${look.accent};color:#111;font-weight:600">${label}</span>`;
    const section = (look: DevLook, content: string, tinted = false) => `<section style="padding:48px 56px;${tinted ? `background:${look.surface};` : ''}">${content}</section>`;
    const heading = (text: string, size = 30) => `<h2 style="margin:0 0 20px;font-size:${size}px">${text}</h2>`;
    const lorem = 'Lorem ipsum dolor sit amet, consetetur sadipscing elitr, sed diam nonumy eirmod tempor invidunt ut labore et dolore magna aliquyam erat.';

    // The frame every page shares: header with navigation, the content, footer with the year (set by the page's own script).
    const page = (look: DevLook, lang: string, nav: [label: string, href: string][], content: string) => `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${look.brand}</title>
<link rel="stylesheet" href="../assets/site.css"></head>
<body style="margin:0;font-family:${look.font};color:${look.text};background:${look.background};line-height:1.5">
<header style="display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between;padding:18px 56px;background:${look.primary};color:#fff">
<a href="/" style="color:inherit;text-decoration:none;font-size:22px;font-weight:700">${look.brand}</a><nav style="display:flex;flex-wrap:wrap;gap:24px;font-size:15px">${nav.map(([label, href]) => `<a href="${href}" style="color:inherit;text-decoration:none">${label}</a>`).join('')}</nav>
</header>
${content}
<footer id="footer" style="display:flex;flex-wrap:wrap;gap:24px;justify-content:space-between;padding:28px 56px;background-color:${look.surface};color:${look.muted};font-size:13px">
<span>© <span id="year"></span> ${look.brand}</span><span>Impressum · Datenschutz · Barrierefreiheit</span>
</footer>
<script>document.getElementById('year').textContent = new Date().getFullYear();</script>
</body>
</html>
`;

    // Home: a hero with a picture and a call to action, three teasers, a news strip.
    const home = (look: DevLook, headline: string, text: string, cta: string, teasers: string[], newsTitle: string) => `
<section style="display:grid;grid-template-columns:1.1fr 1fr;gap:40px;align-items:center;padding:64px 56px;background:${look.surface}">
<div><h1 style="margin:0 0 16px;font-size:46px;line-height:1.1">${headline}</h1><p style="margin:0 0 28px;font-size:19px;color:${look.muted}">${text}</p>${button(look, cta)}</div>
<img src="../assets/hero.svg" alt="" style="display:block;width:100%;height:300px;object-fit:cover;border-radius:${look.radius}px">
</section>
${section(look, `<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px">${teasers.map((teaser) => `<article style="border:1px solid ${look.muted}55;border-radius:${look.radius}px;overflow:hidden">${image(look, 120)}<div style="padding:20px"><h3 style="margin:0 0 8px;font-size:20px">${teaser}</h3><p style="margin:0;color:${look.muted}">${lorem.slice(0, 90)}</p></div></article>`).join('')}</div>`)}
${section(look, `${heading(newsTitle, 24)}<div style="display:flex;gap:16px;overflow:hidden">${[1, 2, 3, 4].map((n) => `<div style="flex:1;padding:16px;border-left:4px solid ${look.accent}"><small style="color:${look.muted}">0${n}.12.2026</small><p style="margin:4px 0 0;font-weight:600">${lorem.slice(0, 40 + n * 6)}</p></div>`).join('')}</div>`, true)}`;

    // List: filters, then dated articles with a picture each, then page numbers.
    const list = (look: DevLook, title: string, filters: string[], items: string[]) => section(look, `
<h1 style="margin:0 0 20px;font-size:38px">${title}</h1>
<div style="display:flex;gap:8px;margin-bottom:28px">${filters.map((filter, n) => `<span style="padding:6px 14px;border-radius:999px;border:1px solid ${look.primary};${n === 0 ? `background:${look.primary};color:#fff` : ''}">${filter}</span>`).join('')}</div>
${items.map((item, n) => `<article style="display:grid;grid-template-columns:220px 1fr;gap:24px;padding:20px 0;border-top:1px solid ${look.muted}44">${image(look, 130)}<div><small style="color:${look.muted}">${12 - n}.12.2026</small><h2 style="margin:4px 0 8px;font-size:22px">${item}</h2><p style="margin:0;color:${look.muted}">${lorem}</p></div></article>`).join('')}
<div style="display:flex;gap:8px;justify-content:center;margin-top:28px">${['1', '2', '3', '…', '9'].map((n) => `<span style="width:36px;height:36px;display:grid;place-items:center;border-radius:${look.radius}px;${n === '1' ? `background:${look.primary};color:#fff` : `border:1px solid ${look.muted}66`}">${n}</span>`).join('')}</div>`);

    // Contact: a form beside the address, opening hours and a map.
    const field = (look: DevLook, label: string, height = 44) => `<label style="display:block;margin-bottom:16px"><span style="display:block;margin-bottom:6px;font-weight:600">${label}</span><span style="display:block;height:${height}px;border:1px solid ${look.muted}88;border-radius:${look.radius}px;background:${look.background}"></span></label>`;
    const contact = (look: DevLook, title: string, intro: string, labels: string[], send: string, address: string[], hours: string[]) => section(look, `
<h1 style="margin:0 0 8px;font-size:38px">${title}</h1><p style="margin:0 0 32px;color:${look.muted}">${intro}</p>
<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:48px">
<form style="padding:28px;border-radius:${look.radius}px;background:${look.surface}">${labels.slice(0, -1).map((label) => field(look, label)).join('')}${field(look, labels.at(-1)!, 120)}${button(look, send)}</form>
<aside><h3 style="margin:0 0 8px">${address[0]}</h3><p style="margin:0 0 24px;color:${look.muted}">${address.slice(1).join('<br>')}</p><h3 style="margin:0 0 8px">${hours[0]}</h3><p style="margin:0 0 24px;color:${look.muted}">${hours.slice(1).join('<br>')}</p>${image(look, 180)}</aside>
</div>`);

    // Programme: days as tabs, the talks of the first day as a table.
    const programme = (look: DevLook, title: string, days: string[], rows: [string, string, string][]) => section(look, `
<h1 style="margin:0 0 24px;font-size:40px">${title}</h1>
<div style="display:flex;gap:0;margin-bottom:24px;border-bottom:2px solid ${look.surface}">${days.map((day, n) => `<span style="padding:10px 20px;${n === 0 ? `border-bottom:3px solid ${look.accent};font-weight:700` : `color:${look.muted}`}">${day}</span>`).join('')}</div>
<table style="width:100%;border-collapse:collapse;font-size:16px">${rows.map(([time, talk, hall]) => `<tr style="border-bottom:1px solid ${look.muted}44"><td style="padding:14px 12px;width:90px;color:${look.accent};font-weight:700">${time}</td><td style="padding:14px 12px">${talk}</td><td style="padding:14px 12px;color:${look.muted};text-align:right">${hall}</td></tr>`).join('')}</table>`);

    // Exhibitors: a search field, then a grid of logos with names.
    const exhibitors = (look: DevLook, title: string, search: string, names: string[]) => section(look, `
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:28px"><h1 style="margin:0;font-size:40px">${title}</h1><span style="width:280px;padding:10px 14px;border:1px solid ${look.muted}88;border-radius:${look.radius}px;color:${look.muted}">${search}</span></div>
<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${names.map((name, n) => `<div style="padding:20px;text-align:center;border-radius:${look.radius}px;background:${look.surface}"><div style="width:64px;height:64px;margin:0 auto 12px;border-radius:50%;background:linear-gradient(${n * 40}deg,${look.primary},${look.accent})"></div><strong>${name}</strong><div style="color:${look.muted};font-size:13px">Halle ${(n % 4) + 1} · Stand ${n + 10}</div></div>`).join('')}</div>`);

    // Prices: three ticket cards, the middle one highlighted.
    const prices = (look: DevLook, title: string, cards: [string, string, string[]][], buy: string) => section(look, `
<h1 style="margin:0 0 32px;font-size:40px;text-align:center">${title}</h1>
<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:24px;align-items:center">${cards.map(([name, price, features], n) => `<div style="padding:${n === 1 ? 40 : 28}px 28px;border-radius:${look.radius}px;background:${n === 1 ? look.primary : look.surface};text-align:center"><h3 style="margin:0 0 8px;font-size:20px">${name}</h3><div style="margin-bottom:16px;font-size:42px;font-weight:700">${price}</div><ul style="margin:0 0 24px;padding:0;list-style:none;color:${n === 1 ? '#fff' : look.muted}">${features.map((feature) => `<li style="padding:4px 0">${feature}</li>`).join('')}</ul>${button(look, buy)}</div>`).join('')}</div>`);

    // Article: breadcrumb, headline, picture, text with a quote, related links aside.
    const article = (look: DevLook, crumbs: string[], title: string, quote: string, related: string[]) => section(look, `
<div style="margin-bottom:16px;color:${look.muted};font-size:14px">${crumbs.join(' › ')}</div>
<div style="display:grid;grid-template-columns:1fr 280px;gap:48px">
<article><h1 style="margin:0 0 20px;font-size:42px;line-height:1.15">${title}</h1>${image(look, 280)}<p style="font-size:18px">${lorem} ${lorem}</p><blockquote style="margin:24px 0;padding:8px 24px;border-left:4px solid ${look.accent};font-size:22px;font-style:italic">${quote}</blockquote><p>${lorem}</p></article>
<aside style="padding:24px;border-radius:${look.radius}px;background:${look.surface};align-self:start"><h3 style="margin:0 0 12px">${related[0]}</h3>${related.slice(1).map((link) => `<p style="margin:0 0 10px;color:${look.primary === look.accent ? look.text : look.accent}">→ ${link}</p>`).join('')}</aside>
</div>`);

    // Every kind of link the Studio handles: to a template, to a place in the page, to nothing, to another site.
    const swNav: [string, string][] = [['Privatkunden', '#'], ['Geschäftskunden', 'https://example.com/'], ['Service', 'kontakt.html'], ['Über uns', '#footer']];
    const swNavEn: [string, string][] = [['Private', '#'], ['Business', 'https://example.com/'], ['Service', 'kontakt.html'], ['About us', '#footer']];
    const messeNav: [string, string][] = [['Programm', 'programm.html'], ['Aussteller', 'aussteller.html'], ['Tickets', 'tickets.html'], ['Anreise', '#footer']];
    const messeNavEn: [string, string][] = [['Programme', 'programm.html'], ['Exhibitors', 'aussteller.html'], ['Tickets', 'tickets.html'], ['Getting there', '#footer']];

    return {
        '12': {
            'home.de.html': page(stadtwerke, 'de', swNav, home(stadtwerke, 'Energie für die Region', 'Strom, Gas und Wasser aus einer Hand – zuverlässig seit 1898.', 'Tarif berechnen', ['Tarife', 'Störungen', 'Karriere'], 'Aktuelles')),
            'home.en.html': page(stadtwerke, 'en', swNavEn, home(stadtwerke, 'Energy for the region', 'Power, gas and water from one source – reliable since 1898.', 'Calculate your tariff', ['Tariffs', 'Outages', 'Careers'], 'News')),
            'kontakt.de.html': page(stadtwerke, 'de', swNav, contact(stadtwerke, 'Kontakt', 'Wir sind montags bis freitags von 8 bis 18 Uhr für Sie da.', ['Name', 'E-Mail', 'Kundennummer', 'Ihre Nachricht'], 'Absenden', ['Kundencenter', 'Marktplatz 1', '12345 Musterstadt', 'Telefon 01234 567-0'], ['Öffnungszeiten', 'Mo–Fr 8–18 Uhr', 'Sa 9–13 Uhr'])),
            'news.de.html': page(stadtwerke, 'de', swNav, list(stadtwerke, 'Neuigkeiten', ['Alle', 'Energie', 'Wasser', 'Stadt'], ['Neues Freibad öffnet im Mai', 'Glasfaser-Ausbau im Westen', 'Tag der offenen Tür im Wasserwerk'])),
        },
        '15': {
            'home.de.html': page(messe, 'de', messeNav, home(messe, 'Messe 2027', 'Drei Tage, 400 Aussteller, 120 Vorträge.', 'Ticket sichern', ['Programm', 'Aussteller', 'Anreise'], 'Neu im Programm')),
            'home.en.html': page(messe, 'en', messeNavEn, home(messe, 'Fair 2027', 'Three days, 400 exhibitors, 120 talks.', 'Get your ticket', ['Programme', 'Exhibitors', 'Getting there'], 'New in the programme')),
            'programm.de.html': page(messe, 'de', messeNav, programme(messe, 'Programm', ['Dienstag', 'Mittwoch', 'Donnerstag'], [['09:00', 'Eröffnung und Keynote', 'Halle 1'], ['10:30', 'Kreislaufwirtschaft in der Praxis', 'Forum A'], ['12:00', 'Podium: Die Stadt von morgen', 'Halle 1'], ['14:00', 'Workshop: Barrierefreie Websites', 'Raum 3'], ['16:30', 'Networking', 'Foyer']])),
            'aussteller.de.html': page(messe, 'de', messeNav, exhibitors(messe, 'Aussteller', 'Aussteller suchen …', ['Nordlicht AG', 'Kranich & Co', 'Solaris', 'Holzwerk', 'Datenhafen', 'Blau GmbH', 'Wegweiser', 'Vela Studio'])),
            'tickets.de.html': page(messe, 'de', messeNav, prices(messe, 'Tickets', [['Tagesticket', '29 €', ['Ein Messetag', 'Alle Vorträge']], ['Dauerticket', '69 €', ['Alle drei Tage', 'Alle Vorträge', 'Abendempfang']], ['Fachbesucher', '49 €', ['Alle drei Tage', 'Matchmaking']]], 'Kaufen')),
            'artikel.de.html': page(messe, 'de', messeNav, article(messe, ['Start', 'Magazin', 'Interview'], 'Warum Messen wieder wachsen', '„Begegnung lässt sich nicht digitalisieren.“', ['Mehr im Magazin', 'Rückblick 2025', 'Die Aussteller', 'Presse'])),
        },
    };
}
