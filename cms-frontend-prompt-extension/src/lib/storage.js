import { normalizeCmsUrl } from './capture.js';
import { normalizeInstances } from './instances.js';

/**
 * The CMS installations: set by the administrator (managed storage, policy `cmsInstances`, or `cmsUrl` for a single
 * one), otherwise by the user in the options. The administrator's list replaces the user's.
 * @returns {Promise<{instances: import('./instances.js').CmsInstance[], managed: boolean}>}
 */
export async function getInstances() {
	try {
		const { cmsInstances, cmsUrl } = await chrome.storage.managed.get(['cmsInstances', 'cmsUrl']);
		const managed = normalizeInstances(cmsInstances ?? (normalizeCmsUrl(cmsUrl) ? [{ cmsUrl }] : []));
		if (managed.length > 0) {
			return { instances: managed, managed: true };
		}
	} catch {
		// no managed storage outside an enterprise installation
	}
	const { instances, cmsUrl } = await chrome.storage.sync.get(['instances', 'cmsUrl']);
	// a single `cmsUrl` is how the first version stored it
	return { instances: normalizeInstances(instances ?? (cmsUrl ? [{ cmsUrl }] : [])), managed: false };
}

/** Save the user's list (not possible while the administrator sets it) */
export async function setInstances(instances) {
	await chrome.storage.sync.set({ instances: normalizeInstances(instances) });
	await chrome.storage.sync.remove('cmsUrl');
}

/**
 * The connections (the extension's CMS API token per CMS URL). Kept in local storage only.
 * @returns {Promise<Record<string, {token: string, expires: number}>>}
 */
export async function getConnections() {
	const { connections, connection } = await chrome.storage.local.get(['connections', 'connection']);
	const result = { ...(connections ?? {}) };
	// the single connection of the first version
	if (connection?.cmsUrl && !result[connection.cmsUrl]) {
		result[connection.cmsUrl] = { token: connection.token, expires: connection.expires };
	}
	return result;
}

export async function setConnection(cmsUrl, connection) {
	const connections = await getConnections();
	connections[cmsUrl] = connection;
	await chrome.storage.local.set({ connections });
	await chrome.storage.local.remove('connection');
}

export async function clearConnection(cmsUrl) {
	const connections = await getConnections();
	delete connections[cmsUrl];
	await chrome.storage.local.set({ connections });
	await chrome.storage.local.remove('connection');
}

/** The CMS the user chose per portal host, when the hosts did not decide it @returns {Promise<Record<string, string>>} */
export async function getHostChoices() {
	const { hostChoices } = await chrome.storage.local.get('hostChoices');
	return hostChoices ?? {};
}

export async function setHostChoice(host, cmsUrl) {
	if (!host) {
		return;
	}
	await chrome.storage.local.set({ hostChoices: { ...await getHostChoices(), [host]: cmsUrl } });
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
