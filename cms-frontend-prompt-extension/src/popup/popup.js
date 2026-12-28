import { ask, localize, renderQueue } from '../lib/ui.js';

const form = document.getElementById('captureForm');
const promptField = document.getElementById('prompt');
const message = document.getElementById('message');
let page = { url: '', pageTitle: '', selection: '' };

/** URL, title and the selected text of the active tab (activeTab is granted while the popup is open) */
async function readPage() {
	const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
	const info = { url: tab?.url ?? '', pageTitle: tab?.title ?? '', selection: '' };
	try {
		const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(window.getSelection() ?? '') });
		info.selection = result?.result ?? '';
	} catch {
		// pages the extension may not script (e.g. the Chrome Web Store): no selection
	}
	return info;
}

async function refresh() {
	const status = await ask({ type: 'status' });
	const connected = Boolean(status.cmsUrl && status.permission && status.connection);
	document.getElementById('notConnected').hidden = connected;
	form.hidden = !connected;
	renderQueue(document.getElementById('queue'), status.queue, refresh);
	return connected;
}

form.addEventListener('submit', async (event) => {
	event.preventDefault();
	const send = document.getElementById('send');
	send.disabled = true;
	try {
		await ask({ type: 'capture', input: { prompt: promptField.value, ...page } });
		message.textContent = chrome.i18n.getMessage('captured');
		promptField.value = '';
		setTimeout(() => window.close(), 900);
	} catch (error) {
		message.textContent = error.message;
		send.disabled = false;
	}
});

// Ctrl+Enter / Cmd+Enter sends
promptField.addEventListener('keydown', (event) => {
	if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
		form.requestSubmit();
	}
});

document.getElementById('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());

localize();
if (await refresh()) {
	page = await readPage();
	if (!/^https?:\/\//i.test(page.url)) {
		form.querySelector('textarea').disabled = true;
		document.getElementById('send').disabled = true;
		message.textContent = chrome.i18n.getMessage('notAWebPage');
	}
	document.getElementById('page').textContent = page.pageTitle || page.url;
	const selection = document.getElementById('selection');
	selection.textContent = page.selection.length > 300 ? `${page.selection.slice(0, 300)}…` : page.selection;
	selection.hidden = !page.selection;
	promptField.focus();
}
