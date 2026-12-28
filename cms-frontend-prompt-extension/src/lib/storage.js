import { normalizeCmsUrl } from './capture.js';

/**
 * The CMS URL: set by the administrator (managed storage, policy `cmsUrl`) or else by the user in the options
 * @returns {Promise<{cmsUrl: string|null, managed: boolean}>}
 */
export async function getCmsUrl() {
	try {
		const { cmsUrl } = await chrome.storage.managed.get('cmsUrl');
		const managed = normalizeCmsUrl(cmsUrl);
		if (managed) {
			return { cmsUrl: managed, managed: true };
		}
	} catch {
		// no managed storage outside an enterprise installation
	}
	const { cmsUrl } = await chrome.storage.sync.get('cmsUrl');
	return { cmsUrl: normalizeCmsUrl(cmsUrl), managed: false };
}

/** The connection (the extension's CMS API token) for the CMS URL it was made for. Kept in local storage only. */
export async function getConnection(cmsUrl) {
	const { connection } = await chrome.storage.local.get('connection');
	return connection && connection.cmsUrl === cmsUrl ? connection : undefined;
}

export async function setConnection(connection) {
	await chrome.storage.local.set({ connection });
}

export async function clearConnection() {
	await chrome.storage.local.remove('connection');
}

/** @returns {Promise<import('./queue.js').QueuedPrompt[]>} */
export async function getQueue() {
	const { queue } = await chrome.storage.local.get('queue');
	return Array.isArray(queue) ? queue : [];
}

export async function setQueue(queue) {
	await chrome.storage.local.set({ queue });
}

/** Whether the extension may send requests to the CMS (optional host permission for its origin) */
export async function hasCmsPermission(cmsUrl) {
	return chrome.permissions.contains({ origins: [`${cmsUrl}/*`] });
}
