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

/** A fake CMS with GenAIx behind the proxy; `fail(pathname, method)` may answer instead */
function fakeCms(fail = () => null) {
	const calls = [];
	let files = 0;
	const fetchFn = async (url, init = {}) => {
		const { pathname } = new URL(url);
		const method = init.method ?? 'GET';
		calls.push({ method, pathname, body: init.body });
		const failed = fail(pathname, method, calls);
		if (failed) {
			return failed;
		}
		if (pathname.endsWith('/mcp/connections')) {
			return Response.json({ items: [{ id: 'conn-1', default: true }] });
		}
		if (pathname === '/rest/admin/token') {
			return Response.json({ responseInfo: { responseCode: 'OK' }, token: `t-${calls.length}` });
		}
		if (pathname.endsWith('/sessions')) {
			return Response.json({ id: 's-1' }, { status: 201 });
		}
		if (pathname.endsWith('/files')) {
			return Response.json({ id: `file-${++files}` }, { status: 201 });
		}
		if (pathname.endsWith('/messages')) {
			return Response.json({ message_id: 'm-1', run_id: 'r-1' }, { status: 202 });
		}
		if (pathname.includes('/authorizations/')) {
			return Response.json({ status: 'authorized' });
		}
		return new Response(null, { status: 404 });
	};
	return { calls, fetchFn };
}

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
		// the second upload fails once
		let failedOnce = false;
		const cms = fakeCms((pathname, method, calls) => {
			if (pathname.endsWith('/files') && calls.filter((call) => call.pathname.endsWith('/files')).length === 2 && !failedOnce) {
				failedOnce = true;
				return new Response(null, { status: 503 });
			}
			return null;
		});
		const env = { connections: { [CMS]: { token: 'ext', expires: NOW / 1000 + 86400 } }, usable: () => true, now: NOW, fetchFn: cms.fetchFn, loadFile };
		const first = await processQueue([item()], env);

		assert.equal(first.delivered, 0);
		assert.equal(first.queue[0].sessionId, 's-1');
		assert.equal(first.queue[0].attachments[0].fileId, 'file-1');
		assert.equal(first.queue[0].attachments[1].fileId, undefined);

		const delivered = [];
		const second = await processQueue([{ ...first.queue[0], nextAttemptAt: 0 }], { ...env, onDelivered: async (done) => delivered.push(done.id) });

		assert.equal(second.delivered, 1);
		assert.deepEqual(delivered, ['p-1']);
		const retry = cms.calls.slice(cms.calls.findIndex((call) => call.pathname.endsWith('/files') && call.method === 'POST') + 2);

		assert.deepEqual(retry.map(({ method, pathname }) => `${method} ${pathname}`), [
			'GET /rest/proxy/genaix/mcp/connections',
			'POST /rest/admin/token',
			'PUT /rest/proxy/genaix/sessions/s-1/authorizations/conn-1',
			'POST /rest/proxy/genaix/sessions/s-1/files',
			'POST /rest/proxy/genaix/sessions/s-1/messages',
		]);
		assert.equal(cms.calls.filter((call) => call.pathname.endsWith('/sessions')).length, 1);
	});

	it('fails for good when a file is gone', async () => {
		const cms = fakeCms();

		await assert.rejects(deliver(item(), { cmsUrl: CMS, token: 'ext', fetchFn: cms.fetchFn, now: NOW, loadFile: async () => undefined }), (error) => error.kind === 'failed');
	});
});
