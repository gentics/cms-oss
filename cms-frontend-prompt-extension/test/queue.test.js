import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { classifyStatus, deliver, DeliveryError } from '../src/lib/deliver.js';
import { processQueue } from '../src/lib/queue.js';

const CMS = 'https://cms.example.com';
const NOW = 1_800_000_000_000;
const CONNECTION = { token: 'ext-token', expires: NOW / 1000 + 86400 };

const OTHER = 'https://cms.other.example.com';

function item(id, overrides = {}) {
	return { id, prompt: `Prompt ${id}`, url: 'https://www.example.com/', pageTitle: '', selection: '', capturedAt: NOW - 1000, cmsUrl: CMS, state: 'queued', attempts: 0, nextAttemptAt: 0, ...overrides };
}

/** Environment of processQueue: both CMS usable, `connections` as given */
function env(fetchFn, connections = { [CMS]: CONNECTION, [OTHER]: CONNECTION }) {
	return { connections, usable: () => true, now: NOW, fetchFn };
}

/** A fake CMS: answers by path; records every request */
function fakeCms({ sessions = () => new Response(JSON.stringify({ id: 'session-1' }), { status: 201 }) } = {}) {
	const calls = [];
	const fetchFn = async (url, init = {}) => {
		const { pathname } = new URL(url);
		calls.push({ pathname, init });
		if (pathname === '/rest/proxy/genaix/mcp/connections') {
			return Response.json({ items: [{ id: 'other' }, { id: 'conn-1', default: true }] });
		}
		if (pathname === '/rest/admin/token') {
			return Response.json({ responseInfo: { responseCode: 'OK' }, token: 'session-token' });
		}
		if (pathname === '/rest/proxy/genaix/sessions') {
			return sessions(init);
		}
		return new Response(null, { status: 404 });
	};
	return { calls, fetchFn };
}

describe('deliver', () => {
	it('creates a session token and starts the session through the proxy with the default connection', async () => {
		const cms = fakeCms();

		assert.deepEqual(await deliver(item('a'), { cmsUrl: CMS, token: 'ext-token', fetchFn: cms.fetchFn, now: NOW }), { sessionId: 'session-1' });
		assert.deepEqual(cms.calls.map((call) => call.pathname), ['/rest/proxy/genaix/mcp/connections', '/rest/admin/token', '/rest/proxy/genaix/sessions']);
		assert.ok(cms.calls.every((call) => call.init.headers.Authorization === 'Bearer ext-token'));
		assert.ok(cms.calls.every((call) => call.init.credentials === 'omit'));

		const token = JSON.parse(cms.calls[1].init.body);

		assert.deepEqual(token, { name: 'genaix-pending-a', expires: NOW / 1000 + 7200, pruneOnExpiry: true });

		const session = JSON.parse(cms.calls[2].init.body);

		assert.equal(session.authorizations[0].connection_id, 'conn-1');
		assert.equal(session.authorizations[0].token, 'session-token');
	});

	it('reports a refused token as unauthorized', async () => {
		const fetchFn = async () => new Response(null, { status: 401 });

		await assert.rejects(deliver(item('a'), { cmsUrl: CMS, token: 'x', fetchFn, now: NOW }), (error) => error instanceof DeliveryError && error.kind === 'unauthorized');
	});

	it('reports a network error as worth retrying', async () => {
		const fetchFn = async () => {
			throw new TypeError('Failed to fetch');
		};

		await assert.rejects(deliver(item('a'), { cmsUrl: CMS, token: 'x', fetchFn, now: NOW }), (error) => error.kind === 'retry');
	});
});

describe('classifyStatus', () => {
	it('sorts statuses', () => {
		assert.deepEqual([401, 429, 503, 500, 422, 400, 403].map(classifyStatus), ['unauthorized', 'retry', 'retry', 'retry', 'failed', 'failed', 'failed']);
	});
});

describe('processQueue', () => {
	it('delivers due prompts and removes them from the queue', async () => {
		const cms = fakeCms();
		const result = await processQueue([item('a'), item('b')], env(cms.fetchFn));

		assert.equal(result.delivered, 2);
		assert.deepEqual(result.queue, []);
		assert.equal(result.nextAttemptAt, null);
	});

	it('keeps a prompt for later on a temporary failure, with backoff', async () => {
		const cms = fakeCms({ sessions: () => new Response(null, { status: 503 }) });
		const result = await processQueue([item('a')], env(cms.fetchFn));

		assert.equal(result.delivered, 0);
		assert.equal(result.queue[0].state, 'queued');
		assert.equal(result.queue[0].attempts, 1);
		assert.equal(result.queue[0].nextAttemptAt, NOW + 60 * 1000);
		assert.equal(result.nextAttemptAt, NOW + 60 * 1000);
	});

	it('marks a prompt failed when GenAIx refuses it', async () => {
		const cms = fakeCms({ sessions: () => Response.json({ detail: 'invalid' }, { status: 422 }) });
		const result = await processQueue([item('a')], env(cms.fetchFn));

		assert.equal(result.queue[0].state, 'failed');
		assert.match(result.queue[0].error, /422 invalid/);
	});

	it('holds back the prompts of a CMS that refuses the token, and delivers those of the others', async () => {
		const cms = fakeCms();
		const fetchFn = async (url, init) => (url.startsWith(CMS) ? new Response(null, { status: 401 }) : cms.fetchFn(url, init));
		const result = await processQueue([item('a'), item('b'), item('c', { cmsUrl: OTHER })], env(fetchFn));

		assert.deepEqual(result.needsConnect, [CMS]);
		assert.equal(result.delivered, 1);
		assert.deepEqual(result.queue.map((entry) => entry.id), ['a', 'b']);
		// the second prompt of the refusing CMS is not even tried
		assert.equal(cms.calls.length, 3);
	});

	it('sends nothing to a CMS without a connection or access, or before a prompt is due', async () => {
		const cms = fakeCms();
		const without = await processQueue([item('a')], env(cms.fetchFn, {}));
		const noAccess = await processQueue([item('a')], { ...env(cms.fetchFn), usable: () => false });
		const notDue = await processQueue([item('b', { nextAttemptAt: NOW + 5000 })], env(cms.fetchFn));

		assert.deepEqual(without.needsConnect, [CMS]);
		assert.equal(without.nextAttemptAt, null);
		assert.deepEqual(noAccess.needsConnect, [CMS]);
		assert.equal(notDue.nextAttemptAt, NOW + 5000);
		assert.equal(cms.calls.length, 0);
	});
});
