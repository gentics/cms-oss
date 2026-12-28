import { authorization, messageBody, sessionBody } from './capture.js';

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
			// FormData sets its own multipart Content-Type
			headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(typeof init.body === 'string' && { 'Content-Type': 'application/json' }) },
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
 * Deliver a captured prompt: find the user's cms connection in GenAIx (`GET /mcp/connections`), create a
 * short-lived CMS API token for the session (`POST /rest/admin/token`) and start the session (`POST /sessions`)
 * through the GenAIx custom proxy. With attached files the session starts without a message; the files are uploaded
 * into it (`POST /sessions/{id}/files`, mode `source`), then the message refers to them
 * (`POST /sessions/{id}/messages`).
 *
 * Every request authenticates with the extension's token; the proxy replaces it with the CMS identity assertion, so
 * GenAIx never sees it. `item` is updated as the delivery goes on (`sessionId`, each attachment's `fileId`), so that a
 * retry after a failure goes on where it stopped and never creates a second session or uploads a file twice; a retry
 * registers a fresh CMS token on the existing session (`PUT /sessions/{id}/authorizations/{connection id}`).
 * @param {import('./capture.js').CapturedPrompt} item updated in place
 * @param {{cmsUrl: string, token: string, fetchFn?: typeof fetch, now?: number, loadFile?: (promptId: string, fileId: string) => Promise<Blob|undefined>}} options
 * @returns {Promise<{sessionId: string}>}
 * @throws {DeliveryError}
 */
export async function deliver(item, { cmsUrl, token, fetchFn = fetch, now = Date.now(), loadFile }) {
	const genaix = `${cmsUrl}${GENAIX_PROXY}`;
	const connections = await request(fetchFn, `${genaix}/mcp/connections?connector=cms`, token);
	const items = connections?.items ?? [];
	const connection = items.find((entry) => entry.default) ?? items[0];
	if (!connection) {
		throw new DeliveryError('failed', 'No cms connection in GenAIx');
	}

	const tokenName = item.sessionId ? `genaix-${item.sessionId}-${Math.floor(now / 1000)}` : `genaix-pending-${item.id}`;
	const expires = Math.floor(now / 1000) + SESSION_TOKEN_LIFETIME_S;
	const created = await request(fetchFn, `${cmsUrl}/rest/admin/token`, token, {
		method: 'POST',
		body: JSON.stringify({ name: tokenName, expires, pruneOnExpiry: true }),
	});
	if (!created?.token) {
		throw new DeliveryError('failed', 'The CMS returned no token');
	}
	const credential = { connectionId: connection.id, token: created.token, tokenName, expires };

	const attachments = item.attachments ?? [];
	if (!item.sessionId) {
		const session = await request(fetchFn, `${genaix}/sessions`, token, {
			method: 'POST',
			body: JSON.stringify(sessionBody(item, credential)),
		});
		if (attachments.length === 0) {
			return { sessionId: session?.id };
		}
		if (!session?.id) {
			throw new DeliveryError('failed', 'GenAIx returned no session');
		}
		item.sessionId = session.id;
	} else {
		const { connection_id: _connectionId, ...renewal } = authorization(credential);
		await request(fetchFn, `${genaix}/sessions/${encodeURIComponent(item.sessionId)}/authorizations/${encodeURIComponent(connection.id)}`, token, {
			method: 'PUT',
			body: JSON.stringify(renewal),
		});
	}

	const sessionUrl = `${genaix}/sessions/${encodeURIComponent(item.sessionId)}`;
	for (const attachment of attachments) {
		if (attachment.fileId) {
			continue;
		}
		const blob = await loadFile?.(item.id, attachment.id);
		if (!blob) {
			throw new DeliveryError('failed', `The file ${attachment.name} is gone`);
		}
		const form = new FormData();
		form.append('file', new File([blob], attachment.name, { type: attachment.type || blob.type }));
		form.append('mode', 'source');
		const stored = await request(fetchFn, `${sessionUrl}/files`, token, { method: 'POST', body: form });
		if (!stored?.id) {
			throw new DeliveryError('failed', `GenAIx returned no id for ${attachment.name}`);
		}
		attachment.fileId = stored.id;
	}

	await request(fetchFn, `${sessionUrl}/messages`, token, {
		method: 'POST',
		body: JSON.stringify(messageBody(item, attachments.map((attachment) => attachment.fileId))),
	});
	return { sessionId: item.sessionId };
}
