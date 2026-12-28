import { sessionBody } from './capture.js';

/** How long the CMS API token of one session is valid: long enough for GenAIx to propose the plan. The Workspace
 * registers a fresh one before the plan runs. */
export const SESSION_TOKEN_LIFETIME_S = 2 * 60 * 60;

/** Path of the GenAIx custom proxy of the CMS */
export const GENAIX_PROXY = '/rest/proxy/genaix';

/**
 * Why a delivery failed
 * - `unauthorized`: the CMS refused the extension's token (expired, deleted): connect again, the prompt stays queued
 * - `retry`: worth trying again later (network, 429, 5xx): the prompt stays queued
 * - `failed`: refused for good (other 4xx): the prompt is kept with the reason, the user decides
 */
export class DeliveryError extends Error {
	/**
	 * @param {'unauthorized'|'retry'|'failed'} kind
	 * @param {string} message
	 */
	constructor(kind, message) {
		super(message);
		this.name = 'DeliveryError';
		this.kind = kind;
	}
}

/**
 * Classify an HTTP status. `GET /mcp/connections` and the session's token are safe to repeat; `POST /sessions`
 * is not idempotent, but a 429 or 503 means it was not created.
 * @param {number} status
 * @returns {'unauthorized'|'retry'|'failed'}
 */
export function classifyStatus(status) {
	if (status === 401) {
		return 'unauthorized';
	}
	if (status === 429 || status >= 500) {
		return 'retry';
	}
	return 'failed';
}

/**
 * Send one request to the CMS with the extension's token, and return its JSON body
 * @param {typeof fetch} fetchFn
 * @param {string} url
 * @param {string} token
 * @param {RequestInit} [init]
 * @returns {Promise<any>}
 */
async function request(fetchFn, url, token, init = {}) {
	let response;
	try {
		response = await fetchFn(url, {
			...init,
			credentials: 'omit',
			headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(init.body && { 'Content-Type': 'application/json' }) },
		});
	} catch (error) {
		throw new DeliveryError('retry', `Network error: ${error?.message ?? error}`);
	}
	let body;
	try {
		body = await response.json();
	} catch {
		body = undefined;
	}
	if (!response.ok) {
		const detail = body?.detail ?? body?.title ?? body?.responseInfo?.responseMessage ?? '';
		throw new DeliveryError(classifyStatus(response.status), `${response.status} ${detail}`.trim());
	}
	// The CMS answers some refusals with 200 and a responseCode (e.g. INVALIDDATA)
	const code = body?.responseInfo?.responseCode;
	if (code && code !== 'OK') {
		throw new DeliveryError(code === 'AUTHREQUIRED' ? 'unauthorized' : 'failed', `${code} ${body.responseInfo.responseMessage ?? ''}`.trim());
	}
	return body;
}

/**
 * Deliver a captured prompt: create a short-lived CMS API token for the session (`POST /rest/admin/token`), find
 * the user's cms connection in GenAIx (`GET /mcp/connections`) and start the session (`POST /sessions`) through
 * the GenAIx custom proxy. Every request authenticates with the extension's token; the proxy replaces it with the
 * CMS identity assertion, so GenAIx never sees it.
 * @param {import('./capture.js').CapturedPrompt} item
 * @param {{cmsUrl: string, token: string, fetchFn?: typeof fetch, now?: number}} options
 * @returns {Promise<{sessionId: string}>}
 * @throws {DeliveryError}
 */
export async function deliver(item, { cmsUrl, token, fetchFn = fetch, now = Date.now() }) {
	const connections = await request(fetchFn, `${cmsUrl}${GENAIX_PROXY}/mcp/connections?connector=cms`, token);
	const items = connections?.items ?? [];
	const connection = items.find((entry) => entry.default) ?? items[0];
	if (!connection) {
		throw new DeliveryError('failed', 'No cms connection in GenAIx');
	}

	const tokenName = `genaix-pending-${item.id}`;
	const expires = Math.floor(now / 1000) + SESSION_TOKEN_LIFETIME_S;
	const created = await request(fetchFn, `${cmsUrl}/rest/admin/token`, token, {
		method: 'POST',
		body: JSON.stringify({ name: tokenName, expires, pruneOnExpiry: true }),
	});
	if (!created?.token) {
		throw new DeliveryError('failed', 'The CMS returned no token');
	}

	const session = await request(fetchFn, `${cmsUrl}${GENAIX_PROXY}/sessions`, token, {
		method: 'POST',
		body: JSON.stringify(sessionBody(item, { connectionId: connection.id, token: created.token, tokenName, expires })),
	});
	return { sessionId: session?.id };
}
