import { capturePrompt, connectUrl, parseRedirect } from './lib/capture.js';
import { processQueue } from './lib/queue.js';
import {
	clearConnection, getCmsUrl, getConnection, getQueue, hasCmsPermission, setConnection, setQueue,
} from './lib/storage.js';

const RETRY_ALARM = 'retry-queue';

// Every change of the queue runs after the previous one, so a delivery never overwrites a prompt captured, retried
// or removed meanwhile
let running = Promise.resolve();

function serial(task) {
	const result = running.then(task);
	running = result.catch(() => {});
	return result;
}

function runQueue() {
	return serial(processOnce);
}

async function processOnce() {
	const { cmsUrl } = await getCmsUrl();
	const queue = await getQueue();
	if (queue.length === 0) {
		await updateBadge(queue, false);
		return;
	}
	const connection = cmsUrl ? await getConnection(cmsUrl) : undefined;
	const allowed = cmsUrl ? await hasCmsPermission(cmsUrl) : false;
	const result = await processQueue(queue, { cmsUrl: allowed ? cmsUrl : null, connection, now: Date.now() });

	await setQueue(result.queue);

	await chrome.alarms.clear(RETRY_ALARM);
	if (result.nextAttemptAt && !result.needsConnect) {
		await chrome.alarms.create(RETRY_ALARM, { when: Math.max(result.nextAttemptAt, Date.now() + 30 * 1000) });
	}
	await updateBadge(await getQueue(), result.needsConnect);
}

async function updateBadge(queue, needsConnect) {
	const open = queue.length;
	const failed = queue.some((item) => item.state === 'failed');
	await chrome.action.setBadgeText({ text: needsConnect && open > 0 ? '!' : open > 0 ? String(open) : '' });
	await chrome.action.setBadgeBackgroundColor({ color: needsConnect || failed ? '#b3261e' : '#029ddd' });
}

/** Connect the extension: the Workspace issues it an API token of the user, after login and confirmation */
async function connect() {
	const { cmsUrl } = await getCmsUrl();
	if (!cmsUrl) {
		throw new Error(chrome.i18n.getMessage('errorNoCmsUrl'));
	}
	if (!(await hasCmsPermission(cmsUrl))) {
		throw new Error(chrome.i18n.getMessage('errorNoPermission'));
	}
	const redirect = await chrome.identity.launchWebAuthFlow({ url: connectUrl(cmsUrl, chrome.runtime.id), interactive: true });
	const parsed = parseRedirect(redirect ?? '');
	if (!parsed) {
		throw new Error(chrome.i18n.getMessage('errorConnectFailed'));
	}
	await setConnection({ cmsUrl, ...parsed });
	await runQueue();
}

async function status() {
	const { cmsUrl, managed } = await getCmsUrl();
	const connection = cmsUrl ? await getConnection(cmsUrl) : undefined;
	return {
		cmsUrl,
		managed,
		permission: cmsUrl ? await hasCmsPermission(cmsUrl) : false,
		connection: connection ? { expires: connection.expires } : null,
		queue: (await getQueue()).map(({ id, prompt, pageTitle, url, state, error, attempts }) => ({ id, prompt, pageTitle, url, state, error, attempts })),
	};
}

async function handle(message) {
	switch (message?.type) {
	case 'capture': {
		const item = capturePrompt(message.input, { id: crypto.randomUUID(), now: Date.now() });
		await serial(async () => setQueue([...await getQueue(), { ...item, state: 'queued', attempts: 0, nextAttemptAt: 0 }]));
		void runQueue();
		return { ok: true };
	}
	case 'status':
		return status();
	case 'connect':
		await connect();
		return status();
	case 'disconnect':
		await clearConnection();
		await updateBadge(await getQueue(), true);
		return status();
	case 'retry':
		await serial(async () => setQueue((await getQueue())
			.map((item) => (item.id === message.id ? { ...item, state: 'queued', nextAttemptAt: 0 } : item))));
		await runQueue();
		return status();
	case 'remove':
		await serial(async () => setQueue((await getQueue()).filter((item) => item.id !== message.id)));
		await runQueue();
		return status();
	default:
		throw new Error(`Unknown message ${message?.type}`);
	}
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
	// only the extension's own pages (popup, options) talk to the service worker, never a content script or website
	if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) {
		return false;
	}
	handle(message).then((result) => sendResponse({ result }), (error) => sendResponse({ error: error?.message ?? String(error) }));
	return true;
});

chrome.alarms.onAlarm.addListener((alarm) => {
	if (alarm.name === RETRY_ALARM) {
		void runQueue();
	}
});

chrome.runtime.onStartup.addListener(() => void runQueue());
chrome.runtime.onInstalled.addListener(() => void runQueue());
