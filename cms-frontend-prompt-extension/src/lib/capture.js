/**
 * Pure helpers of the frontend prompt capture (GPU-2792): no chrome.* APIs, so they run under node --test.
 */

/** The label every session started by the extension carries; the Workspace lists these sessions. */
export const FRONTEND_PROMPT_LABEL = 'frontend-prompt';

/** Most characters of a text selection sent along with a prompt. */
export const MAX_SELECTION_LENGTH = 8000;

/** Most characters of a prompt. */
export const MAX_PROMPT_LENGTH = 16000;

/** Most characters of a session title (GenAIx: `SessionCreate.title`, maxLength 300). */
const MAX_TITLE_LENGTH = 120;

/**
 * Normalize the CMS URL the user or the administrator entered: https (http only for localhost), no path,
 * query or fragment, no trailing slash. Returns null if it is not such a URL.
 * @param {string} value entered URL
 * @returns {string|null} origin of the CMS, e.g. "https://cms.example.com"
 */
export function normalizeCmsUrl(value) {
	if (typeof value !== 'string' || !value.trim()) {
		return null;
	}
	let url;
	try {
		url = new URL(value.trim());
	} catch {
		return null;
	}
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) {
		return null;
	}
	return url.origin;
}

/**
 * The Workspace page that connects the extension, opened with chrome.identity.launchWebAuthFlow
 * @param {string} cmsUrl origin of the CMS
 * @param {string} extensionId chrome.runtime.id
 * @returns {string} URL
 */
export function connectUrl(cmsUrl, extensionId) {
	return `${cmsUrl}/workspace/#/connect-extension?extension=${encodeURIComponent(extensionId)}`;
}

/**
 * Read the token from the redirect URL the Workspace leaves for (`https://<id>.chromiumapp.org/#token=…&expires=…`)
 * @param {string} redirectUrl URL launchWebAuthFlow resolved with
 * @returns {{token: string, expires: number}|null} token and expiry (Unix seconds), null if missing
 */
export function parseRedirect(redirectUrl) {
	let url;
	try {
		url = new URL(redirectUrl);
	} catch {
		return null;
	}
	const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
	const token = fragment.get('token');
	const expires = Number(fragment.get('expires'));
	if (!token || !Number.isSafeInteger(expires) || expires <= 0) {
		return null;
	}
	return { token, expires };
}

/**
 * Whether the stored connection is usable at `now`, with a margin so that a delivery does not start just before
 * the token expires
 * @param {{token: string, expires: number}|undefined} connection stored connection
 * @param {number} now milliseconds since the epoch
 * @returns {boolean}
 */
export function isConnected(connection, now) {
	return Boolean(connection?.token) && connection.expires * 1000 - now > 5 * 60 * 1000;
}

/**
 * The title of the session: the start of the prompt, on one line
 * @param {string} prompt prompt
 * @returns {string} title
 */
export function sessionTitle(prompt) {
	const line = prompt.replace(/\s+/g, ' ').trim();
	return line.length > MAX_TITLE_LENGTH ? `${line.slice(0, MAX_TITLE_LENGTH - 1)}…` : line;
}

/**
 * The URL of the page without query and fragment: portals may carry sensitive values there (session or search
 * parameters, tokens), and the CMS page is found by host and path alone (`resolve_url` ignores both too)
 * @param {string} url
 * @returns {string|null} the URL, null if it is not an http(s) URL
 */
export function pageUrl(url) {
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
		return null;
	}
	return `${parsed.origin}${parsed.pathname}`;
}

/**
 * A captured prompt, as it is queued
 * @typedef {object} CapturedPrompt
 * @property {string} id random UUID
 * @property {string} prompt what the user wrote
 * @property {string} url URL of the portal page, without query and fragment
 * @property {string} pageTitle title of the portal page
 * @property {string} selection text the user had selected on the page (may be empty)
 * @property {number} capturedAt milliseconds since the epoch
 */

/**
 * Create a captured prompt from what the popup collected. Throws if the prompt is empty or the page has no
 * http(s) URL.
 * @param {{prompt: string, url: string, pageTitle?: string, selection?: string}} input
 * @param {{id: string, now: number}} meta
 * @returns {CapturedPrompt}
 */
export function capturePrompt({ prompt, url, pageTitle = '', selection = '' }, { id, now }) {
	const text = (prompt ?? '').trim();
	if (!text) {
		throw new Error('empty prompt');
	}
	const cleanUrl = pageUrl(url ?? '');
	if (!cleanUrl) {
		throw new Error('not a web page');
	}
	return {
		id,
		prompt: text.slice(0, MAX_PROMPT_LENGTH),
		url: cleanUrl,
		pageTitle: (pageTitle ?? '').trim().slice(0, 512),
		selection: (selection ?? '').trim().slice(0, MAX_SELECTION_LENGTH),
		capturedAt: now,
	};
}

/**
 * The message the agent gets: the prompt, then where it was captured and the selected text
 * @param {CapturedPrompt} item
 * @returns {string}
 */
export function messageContent(item) {
	const lines = [item.prompt, '', '---', 'Captured on the portal page:', item.pageTitle ? `${item.pageTitle} (${item.url})` : item.url];
	if (item.selection) {
		lines.push('', 'Selected text on the page:', ...item.selection.split('\n').map((line) => `> ${line}`));
	}
	return lines.join('\n');
}

/**
 * The body of `POST /sessions` (GenAIx `SessionCreate`): label, the page URL as context reference, the message
 * and the CMS credential of the session
 * @param {CapturedPrompt} item
 * @param {{connectionId: string, token: string, tokenName: string, expires: number}} authorization
 * @returns {object}
 */
export function sessionBody(item, { connectionId, token, tokenName, expires }) {
	const reference = { type: 'url', id: item.url.slice(0, 512), ...(item.pageTitle && { label: item.pageTitle }) };
	return {
		title: sessionTitle(item.prompt),
		labels: [FRONTEND_PROMPT_LABEL],
		context: { references: [reference], guidelines: [], connection_ids: [] },
		message: { content: messageContent(item), references: [reference] },
		authorizations: [{
			connection_id: connectionId,
			auth_type: 'bearer',
			token,
			token_name: tokenName,
			expires_at: new Date(expires * 1000).toISOString(),
		}],
	};
}

/** Delay before the next attempt of a delivery that may succeed later: 1, 2, 4 … minutes, at most 30. */
export function retryDelayMinutes(attempts) {
	return Math.min(30, 2 ** Math.max(0, attempts - 1));
}
