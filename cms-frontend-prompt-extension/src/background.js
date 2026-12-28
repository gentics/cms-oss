import { capturePrompt, connectUrl, isConnected, parseRedirect } from './lib/capture.js';
import { normalizeInstances, resolveInstance } from './lib/instances.js';
import { deleteFiles, getFile } from './lib/files.js';
import { processQueue } from './lib/queue.js';
import {
	clearConnection, getConnections, getHostChoices, getInstances, getQueue, hasCmsPermission, setConnection,
	setHostChoice, setInstances, setQueue,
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
	const queue = await getQueue();
	if (queue.length === 0) {
		await updateBadge(queue, []);
		return;
	}
	const { instances } = await getInstances();
	// prompts of the first version carry no CMS: they belong to the only one there was
	if (instances.length === 1 && queue.some((item) => !item.cmsUrl)) {
		queue.forEach((item) => {
			item.cmsUrl ??= instances[0].cmsUrl;
		});
	}
	const configured = new Set(instances.map((instance) => instance.cmsUrl));
	const permitted = new Set();
	for (const cmsUrl of configured) {
		if (await hasCmsPermission(cmsUrl)) {
			permitted.add(cmsUrl);
		}
	}
	const result = await processQueue(queue, {
		connections: await getConnections(),
		usable: (cmsUrl) => permitted.has(cmsUrl),
		now: Date.now(),
		loadFile: getFile,
		// each prompt's progress and delivery is stored as it happens; the files go only once the queue no longer
		// holds the delivered prompt
		onProgress: async (item) => setQueue((await getQueue()).map((entry) => (entry.id === item.id ? item : entry))),
		onDelivered: async (item) => {
			await setQueue((await getQueue()).filter((entry) => entry.id !== item.id));
			await deleteFiles(item.id).catch(() => {});
		},
	});
	await setQueue(result.queue);

	await chrome.alarms.clear(RETRY_ALARM);
	if (result.nextAttemptAt) {
		await chrome.alarms.create(RETRY_ALARM, { when: Math.max(result.nextAttemptAt, Date.now() + 30 * 1000) });
	}
	await updateBadge(result.queue, result.needsConnect);
}

async function updateBadge(queue, needsConnect) {
	const open = queue.length;
	const failed = queue.some((item) => item.state === 'failed');
	const blocked = needsConnect.length > 0 && open > 0;
	await chrome.action.setBadgeText({ text: blocked ? '!' : open > 0 ? String(open) : '' });
	await chrome.action.setBadgeBackgroundColor({ color: blocked || failed ? '#b3261e' : '#029ddd' });
}

async function findInstance(cmsUrl) {
	const { instances } = await getInstances();
	const instance = instances.find((entry) => entry.cmsUrl === cmsUrl);
	if (!instance) {
		throw new Error(chrome.i18n.getMessage('errorNoCmsUrl'));
	}
	return instance;
}

/** Connect the extension to one CMS: the Workspace issues it an API token of the user, after login and confirmation */
async function connect(cmsUrl) {
	await findInstance(cmsUrl);
	if (!(await hasCmsPermission(cmsUrl))) {
		throw new Error(chrome.i18n.getMessage('errorNoPermission'));
	}
	const redirect = await chrome.identity.launchWebAuthFlow({ url: connectUrl(cmsUrl, chrome.runtime.id), interactive: true });
	const parsed = parseRedirect(redirect ?? '');
	if (!parsed) {
		throw new Error(chrome.i18n.getMessage('errorConnectFailed'));
	}
	await setConnection(cmsUrl, parsed);
	await runQueue();
}

async function status() {
	const { instances, managed } = await getInstances();
	const connections = await getConnections();
	const now = Date.now();
	const names = Object.fromEntries(instances.map((instance) => [instance.cmsUrl, instance.name]));
	return {
		managed,
		instances: await Promise.all(instances.map(async (instance) => ({
			...instance,
			permission: await hasCmsPermission(instance.cmsUrl),
			connection: isConnected(connections[instance.cmsUrl], now) ? { expires: connections[instance.cmsUrl].expires } : null,
		}))),
		queue: (await getQueue()).map(({ id, prompt, pageTitle, url, cmsUrl, state, error, attempts, attachments }) => ({
			id, prompt, pageTitle, url, cmsUrl, cmsName: names[cmsUrl] ?? cmsUrl, state, error, attempts, files: attachments?.length ?? 0,
		})),
	};
}

async function handle(message) {
	switch (message?.type) {
	case 'resolve': {
		const { instances } = await getInstances();
		return resolveInstance(instances, message.url, await getHostChoices());
	}
	case 'capture': {
		const instance = await findInstance(message.cmsUrl);
		// the popup stored the files' content under this id before
		const id = typeof message.id === 'string' && /^[0-9a-f-]{36}$/.test(message.id) ? message.id : crypto.randomUUID();
		if ((await getQueue()).some((entry) => entry.id === id)) {
			throw new Error('already captured');
		}
		const item = capturePrompt(message.input, { id, now: Date.now() });
		if (message.rememberForHost) {
			await setHostChoice(message.rememberForHost, instance.cmsUrl);
		}
		await serial(async () => setQueue([...await getQueue(), { ...item, cmsUrl: instance.cmsUrl, state: 'queued', attempts: 0, nextAttemptAt: 0 }]));
		void runQueue();
		return { ok: true };
	}
	case 'status':
		return status();
	case 'saveInstances': {
		const { managed } = await getInstances();
		if (managed) {
			throw new Error(chrome.i18n.getMessage('cmsUrlManaged'));
		}
		await setInstances(normalizeInstances(message.instances));
		await runQueue();
		return status();
	}
	case 'connect':
		await connect(message.cmsUrl);
		return status();
	case 'disconnect':
		await clearConnection(message.cmsUrl);
		await runQueue();
		return status();
	case 'retry':
		await serial(async () => setQueue((await getQueue())
			.map((item) => (item.id === message.id ? { ...item, state: 'queued', nextAttemptAt: 0 } : item))));
		await runQueue();
		return status();
	case 'remove':
		await serial(async () => setQueue((await getQueue()).filter((item) => item.id !== message.id)));
		await deleteFiles(message.id).catch(() => {});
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
