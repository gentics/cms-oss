import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { attachmentProblem, capturePrompt, MAX_ATTACHMENTS, messageBody, sessionBody } from '../src/lib/capture.js';
import { deliver } from '../src/lib/deliver.js';
import { processQueue } from '../src/lib/queue.js';

const CMS = 'https://cms.example.com';
const NOW = 1_800_000_000_000;
const PNG = { id: 'f-1', name: 'screenshot.png', type: 'image/png', size: 2048 };
const PDF = { id: 'f-2', name: 'Preisliste.pdf', type: 'application/pdf', size: 90_000 };

function item(overrides = {}) {
	return {
		id: 'p-1', prompt: 'Replace the price list', url: 'https://www.example.com/prices', pageTitle: 'Prices', selection: '',
		capturedAt: NOW - 1000, cmsUrl: CMS, state: 'queued', attempts: 0, nextAttemptAt: 0, attachments: [{ ...PNG }, { ...PDF }], ...overrides,
	};
}

/**
 * A fake CMS with GenAIx behind the proxy, which keeps its sessions, files and messages. `fail(request)` may answer
 * instead (nothing done); `lose(request)` lets GenAIx do the work and then loses the answer (503).
 */
function fakeCms({ fail = () => null, lose = () => false } = {}) {
	const calls = [];
	const sessions = [];
	const fetchFn = async (url, init = {}) => {
		const { pathname, searchParams } = new URL(url);
		const method = init.method ?? 'GET';
		const call = { method, pathname, body: init.body };
		calls.push(call);
		const failed = fail(call, calls);
		if (failed) {
			return failed;
		}
		const answer = await handle(call, searchParams);
		return lose(call, calls) ? new Response(null, { status: 503 }) : answer;
	};
	async function handle({ method, pathname, body }, searchParams) {
		const sessionOf = (id) => sessions.find((entry) => entry.id === decodeURIComponent(id));
		if (pathname.endsWith('/mcp/connections')) {
			return Response.json({ items: [{ id: 'conn-1', default: true }] });
		}
		if (pathname === '/rest/admin/token') {
			return Response.json({ responseInfo: { responseCode: 'OK' }, token: `t-${calls.length}` });
		}
		if (pathname.endsWith('/sessions') && method === 'POST') {
			const created = JSON.parse(body);
			const session = { id: `s-${sessions.length + 1}`, labels: created.labels, files: [], messages: created.message ? [{ role: 'user' }] : [] };
			sessions.push(session);
			return Response.json({ id: session.id }, { status: 201 });
		}
		if (pathname.endsWith('/sessions') && method === 'GET') {
			const labels = searchParams.getAll('label');
			return Response.json({ items: sessions.filter((entry) => labels.every((label) => entry.labels.includes(label))).map(({ id }) => ({ id })), next_cursor: null });
		}
		const files = /\/sessions\/([^/]+)\/files$/.exec(pathname);
		if (files && method === 'POST') {
			const session = sessionOf(files[1]);
			const bytes = new Uint8Array(await body.get('file').arrayBuffer());
			const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
			const file = { id: `file-${session.files.length + 1}`, sha256: [...digest].map((b) => b.toString(16).padStart(2, '0')).join('') };
			session.files.push(file);
			return Response.json(file, { status: 201 });
		}
		if (files) {
			return Response.json({ items: sessionOf(files[1]).files, next_cursor: null });
		}
		const messages = /\/sessions\/([^/]+)\/messages$/.exec(pathname);
		if (messages && method === 'POST') {
			sessionOf(messages[1]).messages.push({ role: 'user' });
			return Response.json({ message_id: 'm-1', run_id: 'r-1' }, { status: 202 });
		}
		if (messages) {
			return Response.json({ items: sessionOf(messages[1]).messages, next_cursor: null });
		}
		if (pathname.includes('/authorizations/')) {
			return Response.json({ status: 'authorized' });
		}
		return new Response(null, { status: 404 });
	}
	return { calls, sessions, fetchFn };
}

/** Run the queue until the prompt is delivered (at most 5 rounds), as the worker does on its retry alarm */
async function deliverWithRetries(cms) {
	const env = { connections: { [CMS]: { token: 'ext', expires: NOW / 1000 + 86400 } }, usable: () => true, now: NOW, fetchFn: cms.fetchFn, loadFile };
	let queue = [item()];
	for (let round = 0; round < 5 && queue.length > 0; round++) {
		queue = (await processQueue(queue.map((entry) => ({ ...entry, nextAttemptAt: 0 })), env)).queue;
	}
	return queue;
}

const count = (cms, method, pattern) => cms.calls.filter((call) => call.method === method && pattern.test(call.pathname)).length;

const loadFile = async (promptId, fileId) => new Blob([`${promptId}:${fileId}`], { type: 'application/octet-stream' });

describe('attachments in the capture', () => {
	it('accepts the types GenAIx takes, up to 25 MB', () => {
		assert.equal(attachmentProblem({ type: 'image/png', size: 10 }), null);
		assert.equal(attachmentProblem({ type: '', size: 10 }), null);
		assert.equal(attachmentProblem({ type: 'image/gif', size: 10 }), 'typeNotAccepted');
		assert.equal(attachmentProblem({ type: 'application/pdf', size: 26_214_401 }), 'tooLarge');
		assert.equal(attachmentProblem({ type: 'text/plain', size: 0 }), 'empty');
	});

	it('keeps the attachments of a prompt, and refuses too many or bad ones', () => {
		const captured = capturePrompt({ prompt: 'x', url: 'https://example.com/', attachments: [PNG] }, { id: 'p', now: 1 });

		assert.deepEqual(captured.attachments, [PNG]);
		assert.throws(() => capturePrompt({ prompt: 'x', url: 'https://example.com/', attachments: Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => ({ ...PNG, id: `f${i}` })) }, { id: 'p', now: 1 }));
		assert.throws(() => capturePrompt({ prompt: 'x', url: 'https://example.com/', attachments: [{ ...PNG, type: 'application/x-msdownload' }] }, { id: 'p', now: 1 }));
	});

	it('starts a session with files without a message; the message refers to the uploaded files', () => {
		const body = sessionBody(item(), { connectionId: 'c', token: 't', tokenName: 'n', expires: 1 });

		assert.equal(body.message, undefined);
		assert.deepEqual(messageBody(item(), ['a', 'b']).files, ['a', 'b']);
		assert.match(messageBody(item(), []).content, /Attached: screenshot\.png, Preisliste\.pdf/);
	});
});

describe('deliver with attachments', () => {
	it('creates the session, uploads each file as source and then posts the message', async () => {
		const cms = fakeCms();
		const working = item();

		assert.deepEqual(await deliver(working, { cmsUrl: CMS, token: 'ext', fetchFn: cms.fetchFn, now: NOW, loadFile }), { sessionId: 's-1' });
		assert.deepEqual(cms.calls.map(({ method, pathname }) => `${method} ${pathname}`), [
			'GET /rest/proxy/genaix/mcp/connections',
			'POST /rest/admin/token',
			'POST /rest/proxy/genaix/sessions',
			'POST /rest/proxy/genaix/sessions/s-1/files',
			'POST /rest/proxy/genaix/sessions/s-1/files',
			'POST /rest/proxy/genaix/sessions/s-1/messages',
		]);
		const upload = cms.calls[3].body;

		assert.ok(upload instanceof FormData);
		assert.equal(upload.get('mode'), 'source');
		assert.equal(upload.get('file').name, 'screenshot.png');
		assert.deepEqual(JSON.parse(cms.calls[5].body).files, ['file-1', 'file-2']);
	});

	it('goes on where it stopped after a failure: no second session, no second upload, a fresh token', async () => {
		// the second upload fails once, before GenAIx stores it
		let failedOnce = false;
		const cms = fakeCms({
			fail: ({ method, pathname }, calls) => {
				if (method === 'POST' && pathname.endsWith('/files') && calls.filter((call) => call.method === 'POST' && call.pathname.endsWith('/files')).length === 2 && !failedOnce) {
					failedOnce = true;
					return new Response(null, { status: 503 });
				}
				return null;
			},
		});
		const stored = [];
		const env = {
			connections: { [CMS]: { token: 'ext', expires: NOW / 1000 + 86400 } }, usable: () => true, now: NOW, fetchFn: cms.fetchFn, loadFile,
			onProgress: async (progress) => stored.push(structuredClone(progress)),
		};
		const first = await processQueue([item()], env);

		assert.equal(first.delivered, 0);
		assert.equal(first.queue[0].sessionId, 's-1');
		assert.equal(first.queue[0].attachments[0].fileId, 'file-1');
		assert.equal(first.queue[0].attachments[1].fileId, undefined);
		// the progress was stored step by step, not only at the end
		assert.equal(stored.at(-1).attachments[1].uploadRequested, true);

		const delivered = [];
		const second = await processQueue([{ ...first.queue[0], nextAttemptAt: 0 }], { ...env, onDelivered: async (done) => delivered.push(done.id) });

		assert.equal(second.delivered, 1);
		assert.deepEqual(delivered, ['p-1']);
		assert.equal(count(cms, 'POST', /\/sessions$/), 1);
		assert.equal(count(cms, 'PUT', /\/authorizations\//), 1);
		assert.equal(cms.sessions[0].files.length, 2);
		assert.equal(cms.sessions[0].messages.length, 1);
	});

	it('finds the session after the answer to its creation got lost', async () => {
		const cms = fakeCms({ lose: ({ method, pathname }) => method === 'POST' && pathname.endsWith('/sessions') && cms.sessions.length === 1 && !cms.lost && (cms.lost = true) });

		assert.deepEqual(await deliverWithRetries(cms), []);
		assert.equal(cms.sessions.length, 1);
		assert.equal(count(cms, 'GET', /\/sessions$/), 1);
		assert.equal(cms.sessions[0].files.length, 2);
		assert.equal(cms.sessions[0].messages.length, 1);
	});

	it('does not upload a file twice after the answer to its upload got lost', async () => {
		const cms = fakeCms({ lose: ({ method, pathname }) => method === 'POST' && pathname.endsWith('/files') && !cms.lost && (cms.lost = true) });

		assert.deepEqual(await deliverWithRetries(cms), []);
		assert.equal(cms.sessions[0].files.length, 2);
		assert.equal(count(cms, 'POST', /\/files$/), 2);
		assert.equal(cms.sessions[0].messages.length, 1);
	});

	it('does not send the message twice after its answer got lost', async () => {
		const cms = fakeCms({ lose: ({ method, pathname }) => method === 'POST' && pathname.endsWith('/messages') && !cms.lost && (cms.lost = true) });

		assert.deepEqual(await deliverWithRetries(cms), []);
		assert.equal(cms.sessions[0].messages.length, 1);
		assert.equal(count(cms, 'POST', /\/messages$/), 1);
	});

	it('finds a session without files, whose message came with its creation', async () => {
		const cms = fakeCms({ lose: ({ method, pathname }) => method === 'POST' && pathname.endsWith('/sessions') && !cms.lost && (cms.lost = true) });
		const env = { connections: { [CMS]: { token: 'ext', expires: NOW / 1000 + 86400 } }, usable: () => true, now: NOW, fetchFn: cms.fetchFn, loadFile };
		const first = await processQueue([item({ attachments: [] })], env);
		const second = await processQueue([{ ...first.queue[0], nextAttemptAt: 0 }], env);

		assert.equal(second.delivered, 1);
		assert.equal(cms.sessions.length, 1);
		assert.equal(count(cms, 'POST', /\/sessions$/), 1);
	});

	it('stores each delivery before the next prompt is sent, so its files go only once it left the queue', async () => {
		const events = [];
		const cms = fakeCms();
		const fetchFn = async (url, init) => {
			events.push(`fetch ${new URL(url).pathname}`);
			return cms.fetchFn(url, init);
		};
		const env = {
			connections: { [CMS]: { token: 'ext', expires: NOW / 1000 + 86400 } }, usable: () => true, now: NOW, fetchFn, loadFile,
			onDelivered: async (done) => events.push(`delivered ${done.id}`),
		};
		await processQueue([item({ id: 'p-a', attachments: [] }), item({ id: 'p-b', attachments: [], capturedAt: NOW })], env);

		const deliveredA = events.indexOf('delivered p-a');
		const firstOfB = events.findIndex((event, index) => index > deliveredA && event.startsWith('fetch'));

		assert.ok(deliveredA > 0 && firstOfB > deliveredA);
		assert.equal(events.at(-1), 'delivered p-b');
	});

	it('fails for good when a file is gone', async () => {
		const cms = fakeCms();

		await assert.rejects(deliver(item(), { cmsUrl: CMS, token: 'ext', fetchFn: cms.fetchFn, now: NOW, loadFile: async () => undefined }), (error) => error.kind === 'failed');
	});
});
