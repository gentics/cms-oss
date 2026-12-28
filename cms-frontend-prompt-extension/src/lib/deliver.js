import { authorization, captureLabel, messageBody, sessionBody } from './capture.js';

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

/** Hex SHA-256 of a blob, as GenAIx reports it for an upload (`File.sha256`) */
export async function sha256(blob) {
	const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Deliver a captured prompt: find the user's cms connection in GenAIx (`GET /mcp/connections`), create a
 * short-lived CMS API token for the session (`POST /rest/admin/token`) and start the session (`POST /sessions`)
 * through the GenAIx custom proxy. With attached files the session starts without a message; the files are uploaded
 * into it (`POST /sessions/{id}/files`, mode `source`), then the message refers to them
 * (`POST /sessions/{id}/messages`).
 *
 * Every request authenticates with the extension's token; the proxy replaces it with the CMS identity assertion, so
 * GenAIx never sees it.
 *
 * None of the POSTs is idempotent, and an answer can get lost after GenAIx did the work. So `item` records each
 * step before it is sent (`sessionRequested`, `uploadRequested` per attachment, `messageRequested`) and its result
 * after (`sessionId`, `fileId`), and `onProgress` stores it at once. A retry asks GenAIx before it repeats a step
 * that was sent but not confirmed: the session by its label (`captureLabel`), an upload by its SHA-256 among the
 * session's uploads, the message by the session's user messages. A retry on an existing session registers a fresh
 * CMS token (`PUT /sessions/{id}/authorizations/{connection id}`).
 * @param {import('./capture.js').CapturedPrompt} item updated in place
 * @param {{cmsUrl: string, token: string, fetchFn?: typeof fetch, now?: number, loadFile?: (promptId: string, fileId: string) => Promise<Blob|undefined>, onProgress?: (item: object) => Promise<void>}} options
 * @returns {Promise<{sessionId: string}>}
 * @throws {DeliveryError}
 */
export async function deliver(item, { cmsUrl, token, fetchFn = fetch, now = Date.now(), loadFile, onProgress = async () => {} }) {
	const genaix = `${cmsUrl}${GENAIX_PROXY}`;
	const get = (path) => request(fetchFn, `${genaix}${path}`, token);
	const send = (path, method, body) => request(fetchFn, `${genaix}${path}`, token, { method, body: body instanceof FormData ? body : JSON.stringify(body) });

	const connections = await get('/mcp/connections?connector=cms');
	const connection = (connections?.items ?? []).find((entry) => entry.default) ?? connections?.items?.[0];
	if (!connection) {
		throw new DeliveryError('failed', 'No cms connection in GenAIx');
	}
	const attachments = item.attachments ?? [];

	// a session that was requested but not confirmed: did GenAIx create it?
	if (!item.sessionId && item.sessionRequested) {
		const found = await get(`/sessions?label=${encodeURIComponent(captureLabel(item.id))}&limit=1`);
		if (found?.items?.[0]?.id) {
			item.sessionId = found.items[0].id;
			await onProgress(item);
			if (attachments.length === 0) {
				// without files, the message was part of the session's creation
				return { sessionId: item.sessionId };
			}
		}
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

	if (!item.sessionId) {
		item.sessionRequested = true;
		await onProgress(item);
		const session = await send('/sessions', 'POST', sessionBody(item, credential));
		if (attachments.length === 0) {
			return { sessionId: session?.id };
		}
		if (!session?.id) {
			throw new DeliveryError('failed', 'GenAIx returned no session');
		}
		item.sessionId = session.id;
		await onProgress(item);
	} else {
		const { connection_id: _connectionId, ...renewal } = authorization(credential);
		await send(`/sessions/${encodeURIComponent(item.sessionId)}/authorizations/${encodeURIComponent(connection.id)}`, 'PUT', renewal);
	}

	const session = `/sessions/${encodeURIComponent(item.sessionId)}`;
	let uploaded;
	for (const attachment of attachments) {
		if (attachment.fileId) {
			continue;
		}
		const blob = await loadFile?.(item.id, attachment.id);
		if (!blob) {
			throw new DeliveryError('failed', `The file ${attachment.name} is gone`);
		}
		const hash = await sha256(blob);
		// an upload that was sent but not confirmed: is the file in the session?
		if (attachment.uploadRequested) {
			uploaded ??= (await get(`${session}/files?kind=upload&limit=100`))?.items ?? [];
			const found = uploaded.find((file) => file.sha256 === hash && !attachments.some((other) => other.fileId === file.id));
			if (found) {
				attachment.fileId = found.id;
				await onProgress(item);
				continue;
			}
		}
		attachment.uploadRequested = true;
		await onProgress(item);
		const form = new FormData();
		form.append('file', new File([blob], attachment.name, { type: attachment.type || blob.type }));
		form.append('mode', 'source');
		const stored = await send(`${session}/files`, 'POST', form);
		if (!stored?.id) {
			throw new DeliveryError('failed', `GenAIx returned no id for ${attachment.name}`);
		}
		attachment.fileId = stored.id;
		await onProgress(item);
	}

	// a message that was sent but not confirmed: the session starts without one, so any user message is ours
	if (item.messageRequested) {
		const messages = await get(`${session}/messages?limit=100`);
		if ((messages?.items ?? []).some((message) => message.role === 'user')) {
			return { sessionId: item.sessionId };
		}
	}
	item.messageRequested = true;
	await onProgress(item);
	await send(`${session}/messages`, 'POST', messageBody(item, attachments.map((attachment) => attachment.fileId)));
	return { sessionId: item.sessionId };
}
