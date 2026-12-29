import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ViteDevServer } from 'vite';

// The part of GenAIx the Design Studio uses, as the rc.10 contract describes it (`openapi.yaml`; `10-design-studio.md`
// §2.1, `11-design-studio-use-cases.md` §1 and §3, `12-design-studio-files.md` §2 and §3). GenAIx does not implement
// the Design Studio yet (`09-integration-guide.md` §10) and the GenAIx mock does not know it, so the dev server stands
// in, without an AI: its proposals are fixed and fit the dev sets' pages (`devPages` of `devCmsStub.ts`).

const BASE = '/rest/proxy/genaix/sessions/dev-design';
const SESSION_ID = 'dev-design';

interface DesignFile {
    name: string;
    status: string;
    variant: string;
    current_revision: string;
    revisions: { id: string; previous: string | null; label: string; by: string; at: string }[];
}

interface TagTypeSpot {
    region_id: string;
    page_type: string;
    selector: string;
}

interface TagType {
    id: string;
    name: string;
    kind: 'layout_only' | 'content' | 'integration' | 'list';
    reusable: boolean;
    confirmed: boolean;
    source: 'hand' | 'ai';
    confidence?: number;
    reason?: string;
    spots: TagTypeSpot[];
    parts?: { id: string; name: string; element: string; editors: 'editable' | 'required' | 'fixed' }[];
    target?: { type: string; construct_id?: number };
    built?: {
        construct_id: number;
        keyword: string;
        parts: Record<string, string[]>;
        spots: { region_id: string; page_type: string; template_id: number; tag: string }[];
    };
}

interface Decomposition {
    revision_id: string;
    page_types?: { page_type: string; template?: { template_id?: number } }[];
    tag_types: TagType[];
}

/** A proposal without ids: a tag type GenAIx might find, on the page types it names (`*`: every page). */
interface Proposal {
    name: string;
    kind: TagType['kind'];
    reusable: boolean;
    confidence: number;
    reason: string;
    spots: { page_type: string; selector: string }[];
    parts: { name: string; element: string; editors: 'editable' | 'required' | 'fixed' }[];
}

// What "GenAIx" proposes for a revision with the page types `pageTypes`: the frame every dev page shares (header,
// footer), the home page's hero, teasers and news strip, and the content section of every other page.
function proposals(pageTypes: string[]): Proposal[] {
    const shared: Proposal[] = [
        {
            name: 'Header', kind: 'layout_only', reusable: false, confidence: 0.94, reason: 'The same bar with the brand and the navigation tops every page.',
            spots: [{ page_type: '*', selector: 'body > header' }],
            parts: [{ name: 'brand', element: 'a', editors: 'fixed' }, { name: 'navigation', element: 'nav', editors: 'fixed' }],
        },
        {
            name: 'Footer', kind: 'layout_only', reusable: false, confidence: 0.91, reason: 'The same footer with the legal links closes every page.',
            spots: [{ page_type: '*', selector: 'body > footer' }],
            parts: [],
        },
    ];
    const home: Proposal[] = pageTypes.includes('home')
        ? [
            {
                name: 'Hero', kind: 'content', reusable: false, confidence: 0.88, reason: 'A large headline, a text, a call to action and a picture open the home page.',
                spots: [{ page_type: 'home', selector: 'body > section:nth-of-type(1)' }],
                parts: [
                    { name: 'headline', element: 'div > h1', editors: 'required' },
                    { name: 'text', element: 'div > p', editors: 'editable' },
                    { name: 'image', element: 'img@src', editors: 'editable' },
                ],
            },
            {
                name: 'Teaser', kind: 'content', reusable: true, confidence: 0.82, reason: 'Three cards with the same picture, heading and text.',
                spots: [1, 2, 3].map((n) => ({ page_type: 'home', selector: `body > section:nth-of-type(2) > div > article:nth-of-type(${n})` })),
                parts: [
                    { name: 'heading', element: 'div:nth-of-type(2) > h3', editors: 'required' },
                    { name: 'text', element: 'div:nth-of-type(2) > p', editors: 'editable' },
                ],
            },
            {
                name: 'News strip', kind: 'content', reusable: false, confidence: 0.67, reason: 'A heading above dated entries; they may come from another source.',
                spots: [{ page_type: 'home', selector: 'body > section:nth-of-type(3)' }],
                parts: [{ name: 'heading', element: 'h2', editors: 'editable' }],
            },
        ]
        : [];
    const content: Proposal[] = pageTypes.filter((pageType) => pageType !== 'home').map((pageType) => ({
        name: `${pageType.charAt(0).toUpperCase()}${pageType.slice(1)} content`, kind: 'content', reusable: false, confidence: 0.74,
        reason: 'The page\'s one section between header and footer.',
        spots: [{ page_type: pageType, selector: 'body > section' }],
        parts: [{ name: 'heading', element: 'h1', editors: 'required' }],
    }));

    return [...shared, ...home, ...content];
}

// The highest number of the ids with `prefix`, e.g. 3 for `tt-3`.
function highest(ids: string[], prefix: string) {
    return Math.max(0, ...ids.map((id) => (id.startsWith(prefix) ? Number(id.slice(prefix.length)) : 0)).filter(Number.isSafeInteger));
}

function covers(spot: TagTypeSpot, wanted: { page_type: string; selector: string }) {
    return spot.selector === wanted.selector && (spot.page_type === wanted.page_type || spot.page_type === '*' || wanted.page_type === '*');
}

/**
 * The tag types "GenAIx" adds to `existing`: for `decompose` and `propose_rest` alike only where no tag type is yet
 * (11 §3: the designer's tag types stay; `propose_rest` covers only areas none covers), numbered after `existing`'s ids,
 * `source: ai`, not confirmed, with a `confidence` and a `reason`.
 */
export function proposeTagTypes(existing: TagType[], pageTypes: string[]): TagType[] {
    const taken = existing.flatMap((tagType) => tagType.spots);
    let tagTypeNumber = highest(existing.map((tagType) => tagType.id), 'tt-');
    let regionNumber = highest(taken.map((spot) => spot.region_id), 'rg-');
    let partNumber = highest(existing.flatMap((tagType) => (tagType.parts ?? []).map((part) => part.id)), 'p');

    return proposals(pageTypes).flatMap((proposal) => {
        const spots = proposal.spots.filter((wanted) => !taken.some((spot) => covers(spot, wanted)));

        if (!spots.length) {
            return [];
        }

        return [{
            id: `tt-${++tagTypeNumber}`,
            name: proposal.name,
            kind: proposal.kind,
            reusable: proposal.reusable,
            confirmed: false,
            source: 'ai' as const,
            confidence: proposal.confidence,
            reason: proposal.reason,
            spots: spots.map((spot) => ({ region_id: `rg-${++regionNumber}`, ...spot })),
            parts: proposal.parts.map((part) => ({ id: `p${++partNumber}`, ...part })),
        }];
    });
}

/**
 * The tag types as "GenAIx" records them after a save (12 §3): each with what it was built as (`built`), its places in
 * the CMS templates of their page types (`*`: of every page type). Not one that is never built: layout only, and a
 * placeholder for a missing integration. The ids and keywords are made up, as nothing is built.
 */
export function recordBuild({ tag_types: tagTypes, page_types: pageTypes = [] }: Decomposition): TagType[] {
    return tagTypes.map((tagType, index) => {
        if (tagType.kind === 'layout_only' || tagType.target?.type === 'missing_integration') {
            return tagType;
        }

        const keyword = `design-${tagType.id}`;

        return {
            ...tagType,
            built: {
                construct_id: tagType.target?.construct_id ?? 9001 + index,
                keyword,
                parts: Object.fromEntries((tagType.parts ?? []).map((part) => [part.id, [part.id]])),
                spots: tagType.spots.flatMap((spot) => pageTypes.flatMap(({ page_type, template }) => (template?.template_id !== undefined && (spot.page_type === '*' || spot.page_type === page_type)
                    ? [{ region_id: spot.region_id, page_type, template_id: template.template_id, tag: `${keyword}-${spot.region_id}` }]
                    : []))),
            },
        };
    });
}

function readBody(req: IncomingMessage): Promise<unknown> {
    return new Promise((resolve) => {
        let body = '';

        req.on('data', (chunk: Buffer) => {
            body += chunk.toString();
        });
        req.on('end', () => {
            try {
                resolve(JSON.parse(body));
            } catch {
                resolve(undefined);
            }
        });
    });
}

function json(res: ServerResponse, status: number, body: unknown) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
}

// A `Problem` (`openapi.yaml`): its `type` under `https://genaix.gentics.com/problems/`, as the contract's example.
function problemOf(status: number, code: string, detail: string, pointer?: string) {
    return { type: `https://genaix.gentics.com/problems/${code.replaceAll('_', '-')}`, title: code, status, genaix_code: code, detail, ...(pointer ? { errors: [{ pointer, code, detail }] } : {}) };
}

function problem(res: ServerResponse, status: number, code: string, detail: string, pointer?: string) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/problem+json');
    res.end(JSON.stringify(problemOf(status, code, detail, pointer)));
}

/**
 * Answers what the design session `dev-design` of `devCmsStub` does with a message, below
 * `/rest/proxy/genaix/sessions/dev-design`: `POST /messages`, `POST /runs/{run_id}/cancel` and `GET /events` (SSE). A
 * `design_action: save` is the run `dev-run`, which `devCmsStub` answers as completed: nothing is built, but the next
 * revision records it like a real save (`recordBuild`). `decompose` and `propose_rest`
 * start a run of about 2 s: `run.started`, two `status`, then the next revision written into `designFiles` like a real
 * run (12 §2, §3: the revision's files copied, its `revision.json` by `genaix`, a `decomposition.json` with the
 * proposals added, `design.json` pointing to it with `status: decomposed`), an assistant message with the
 * `design_revision` part, `run.completed`. The one session stands for every set's, so the set is the one that holds the
 * action's revision. Everything stays until the dev server restarts.
 */
export function devGenaixDesign(server: ViteDevServer, designFiles: Map<string, string>) {
    const events: (Record<string, unknown> & { seq: number; type: string })[] = [];
    const listeners = new Set<ServerResponse>();
    /** The run going on and its timers. */
    let active: { id: string; timers: NodeJS.Timeout[] } | null = null;

    const sse = (event: (typeof events)[number]) => `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;

    function emit(event: Record<string, unknown> & { type: string }) {
        const full = { seq: events.length + 1, ts: new Date().toISOString(), session_id: SESSION_ID, ...event };

        events.push(full);
        listeners.forEach((listener) => listener.write(sse(full)));
    }

    function runOf(id: string, status: string, extra: Record<string, unknown> = {}) {
        return { id, status, trigger: 'message', mode: 'execute', workflow: 'design_create', started_at: new Date().toISOString(), step_count: 0, ...extra };
    }

    // Writes the next revision of the set `setId` from `revisionId`: after a `save` with the record of the build, else
    // with the proposals added; `null` for a revision the set does not hold.
    function writeRevision(setId: string, revisionId: string, isSave = false) {
        const dir = `branches/${setId}/design`;
        const designText = designFiles.get(`${dir}/design.json`);

        if (!designText) {
            return null;
        }

        const design = JSON.parse(designText) as DesignFile;
        const base = `${dir}/revisions/${revisionId}`;
        const decompositionText = designFiles.get(`${base}/decomposition.json`);

        if (!design.revisions.some((entry) => entry.id === revisionId) || !decompositionText) {
            return null;
        }

        const decomposition = JSON.parse(decompositionText) as Decomposition;
        const pagesDir = `${base}/variants/${design.variant}/pages/`;
        const pageFiles = [...designFiles.keys()].filter((path) => path.startsWith(pagesDir)).map((path) => path.slice(pagesDir.length));
        const pageTypes = [...new Set(pageFiles.map((name) => name.split('.')[0]!))];
        const sequence = highest(design.revisions.map((entry) => /^r\d+/.exec(entry.id)?.[0] ?? ''), 'r');
        const revision = { id: `r${String(sequence + 1).padStart(4, '0')}-${randomUUID().slice(0, 4)}`, previous: revisionId, label: isSave ? 'Built by GenAIx' : 'Decomposed by GenAIx', by: 'genaix', at: new Date().toISOString() };
        const next = `${dir}/revisions/${revision.id}`;
        const status = isSave ? design.status : 'decomposed';
        const tagTypes = isSave ? recordBuild(decomposition) : [...decomposition.tag_types, ...proposeTagTypes(decomposition.tag_types, pageTypes)];

        for (const [path, text] of [...designFiles]) {
            const relative = path.startsWith(`${base}/`) ? path.slice(base.length + 1) : null;

            if (relative && relative !== 'revision.json' && relative !== 'decomposition.json' && !relative.startsWith('evidence/')) {
                designFiles.set(`${next}/${relative}`, text);
            }
        }

        designFiles.set(`${next}/revision.json`, JSON.stringify(revision, null, 2));
        designFiles.set(`${next}/decomposition.json`, JSON.stringify({ ...decomposition, revision_id: revision.id, tag_types: tagTypes }, null, 2));
        designFiles.set(`${dir}/design.json`, JSON.stringify({ ...design, status, current_revision: revision.id, revisions: [...design.revisions, revision] }, null, 2));

        return {
            type: 'design_revision',
            revision_id: revision.id,
            previous_revision_id: revisionId,
            label: revision.label,
            status,
            variants: [design.variant],
            pages: pageFiles.map((name) => {
                const [pageType, language] = name.split('.');

                return { variant: design.variant, page_type: pageType!, language: language!, file: `variants/${design.variant}/pages/${name}` };
            }),
        };
    }

    // The set whose branch holds the revision `revisionId`.
    function setOf(revisionId: string) {
        return [...designFiles.keys()].find((path) => path.includes(`/design/revisions/${revisionId}/`))?.split('/')[1] ?? '';
    }

    function startRun(action: { action: string; revision_id: string }) {
        const runId = `run_${randomUUID().slice(0, 12)}`;
        const messageId = `msg_${randomUUID().slice(0, 12)}`;

        emit({ type: 'run.started', run_id: runId, run: runOf(runId, 'running', { message_id: messageId }) });
        active = {
            id: runId,
            timers: [
                setTimeout(() => emit({ type: 'status', run_id: runId, text: 'Reading the templates …', kind: 'reading' }), 500),
                setTimeout(() => emit({ type: 'status', run_id: runId, text: action.action === 'propose_rest' ? 'Proposing tag types for the rest …' : 'Proposing tag types …', kind: 'thinking' }), 1200),
                setTimeout(() => {
                    const part = writeRevision(setOf(action.revision_id), action.revision_id);

                    active = null;

                    if (!part) {
                        const error = problemOf(422, 'design_action_invalid', `The branch holds no revision ${action.revision_id}.`);

                        emit({ type: 'run.failed', run_id: runId, run: runOf(runId, 'failed', { error }), error });

                        return;
                    }

                    const replyId = `msg_${randomUUID().slice(0, 12)}`;

                    emit({ type: 'message.started', run_id: runId, message_id: replyId, role: 'assistant' });
                    emit({ type: 'part.completed', run_id: runId, message_id: replyId, part_index: 0, part });
                    emit({ type: 'message.completed', run_id: runId, message_id: replyId, part_count: 1 });
                    emit({ type: 'run.completed', run_id: runId, run: runOf(runId, 'completed', { ended_at: new Date().toISOString() }) });
                }, 2000),
            ],
        };

        return { message_id: messageId, run_id: runId, session_id: SESSION_ID };
    }

    server.middlewares.use(BASE, (req, res, next) => {
        // Mounted on the path, so `req.url` is the route below it with the query.
        const [route = '/', search = ''] = (req.url ?? '/').split('?');
        const query = new URLSearchParams(search);
        const cancelled = /^\/runs\/([^/]+)\/cancel$/.exec(route)?.[1];

        if (req.method === 'POST' && route === '/messages') {
            void readBody(req).then((body) => {
                const parts = (body as { parts?: { type?: unknown; action?: unknown; revision_id?: unknown }[] } | undefined)?.parts ?? [];
                const [part, ...others] = parts.filter(({ type }) => type === 'design_action');

                if (part?.action === 'save') {
                    if (typeof part.revision_id === 'string') {
                        writeRevision(setOf(part.revision_id), part.revision_id, true);
                    }

                    json(res, 202, { message_id: 'dev-message', run_id: 'dev-run', session_id: SESSION_ID });
                } else if (others.length || (part?.action !== 'decompose' && part?.action !== 'propose_rest') || typeof part.revision_id !== 'string') {
                    problem(res, 422, 'design_action_invalid', 'This stand-in only answers one design_action.', '/parts/0');
                } else if (active) {
                    problem(res, 409, 'run_already_active', 'A run is going on in this session.');
                } else {
                    json(res, 202, startRun({ action: part.action, revision_id: part.revision_id }));
                }
            });

            return;
        }

        if (req.method === 'POST' && cancelled) {
            if (active?.id !== cancelled) {
                problem(res, 409, 'run_not_active', `The run ${cancelled} is not going on.`);

                return;
            }

            const run = runOf(cancelled, 'cancelled', { ended_at: new Date().toISOString(), cancel_reason: 'user' });

            active.timers.forEach(clearTimeout);
            active = null;
            emit({ type: 'run.cancelled', run_id: run.id, run });
            json(res, 202, run);

            return;
        }

        if (req.method === 'GET' && route === '/events') {
            const after = Number(query.get('after') ?? req.headers['last-event-id'] ?? 0) || 0;

            res.setHeader('Content-Type', 'text/event-stream');
            res.setHeader('Cache-Control', 'no-cache');
            res.flushHeaders();
            events.filter((event) => event.seq > after).forEach((event) => res.write(sse(event)));

            const heartbeat = setInterval(() => res.write(`event: heartbeat\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`), 15_000);

            listeners.add(res);
            req.on('close', () => {
                clearInterval(heartbeat);
                listeners.delete(res);
            });

            return;
        }

        next();
    });
}
