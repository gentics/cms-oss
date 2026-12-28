import { normalizeCmsUrl } from '../lib/capture.js';
import { ask, localize, renderQueue } from '../lib/ui.js';

const input = document.getElementById('cmsUrl');
const statusText = document.getElementById('status');
let current = { managed: false, cmsUrl: null };

async function refresh() {
	const status = await ask({ type: 'status' });
	current = status;
	if (status.cmsUrl && !input.value) {
		input.value = status.cmsUrl;
	}
	input.disabled = status.managed;
	document.getElementById('managedHint').hidden = !status.managed;
	document.getElementById('disconnect').hidden = !status.connection;
	statusText.textContent = status.connection
		? chrome.i18n.getMessage('connectedUntil', [new Date(status.connection.expires * 1000).toLocaleDateString()])
		: chrome.i18n.getMessage('notConnected');
	renderQueue(document.getElementById('queue'), status.queue, refresh);
	document.getElementById('queueEmpty').hidden = status.queue.length > 0;
}

// Saving and connecting is one step: it needs a click anyway, for the host permission and the login window
document.getElementById('settings').addEventListener('submit', async (event) => {
	event.preventDefault();
	const status = current;
	const cmsUrl = status.managed ? status.cmsUrl : normalizeCmsUrl(input.value);
	if (!cmsUrl) {
		statusText.textContent = chrome.i18n.getMessage('errorNoCmsUrl');
		return;
	}
	// must be requested directly in the click handler, before anything is awaited
	const granted = await chrome.permissions.request({ origins: [`${cmsUrl}/*`] });
	if (!granted) {
		statusText.textContent = chrome.i18n.getMessage('errorNoPermission');
		return;
	}
	if (!status.managed) {
		await chrome.storage.sync.set({ cmsUrl });
	}
	try {
		statusText.textContent = chrome.i18n.getMessage('connecting');
		await ask({ type: 'connect' });
	} catch (error) {
		statusText.textContent = error.message;
		return;
	}
	await refresh();
});

document.getElementById('disconnect').addEventListener('click', async () => {
	await ask({ type: 'disconnect' });
	await refresh();
});

localize();
await refresh();
