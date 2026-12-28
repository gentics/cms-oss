import { pageUrl } from '../lib/capture.js';
import { ask, localize, renderQueue } from '../lib/ui.js';

const form = document.getElementById('captureForm');
const promptField = document.getElementById('prompt');
const select = document.getElementById('targetSelect');
const message = document.getElementById('message');
let page = { url: '', pageTitle: '', selection: '' };
let instances = [];
// The host to remember the chosen CMS for: set when the portal hosts did not decide it
let rememberForHost = '';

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

async function refreshQueue() {
	const status = await ask({ type: 'status' });
	instances = status.instances;
	renderQueue(document.getElementById('queue'), status.queue, refreshQueue);
	return status;
}

/** Show the CMS the prompt goes to; a selection when there is more than one */
function showTarget(resolution) {
	const name = document.getElementById('targetName');
	if (instances.length === 1) {
		name.textContent = instances[0].name;
		select.replaceChildren(new Option(instances[0].name, instances[0].cmsUrl, true, true));
	} else {
		const placeholder = new Option(chrome.i18n.getMessage('targetChoose'), '', !resolution.instance, !resolution.instance);
		placeholder.disabled = true;
		// the matching ones first, then the others
		const ordered = [...resolution.candidates, ...instances];
		const unique = ordered.filter((entry, index) => ordered.findIndex((other) => other.cmsUrl === entry.cmsUrl) === index);
		select.replaceChildren(placeholder, ...unique.map((entry) => new Option(entry.name, entry.cmsUrl, false, entry.cmsUrl === resolution.instance?.cmsUrl)));
		select.hidden = false;
	}
	const decidedByHost = resolution.instance && resolution.candidates.length === 1 && resolution.candidates[0].portalHosts.length > 0;
	rememberForHost = decidedByHost ? '' : resolution.host;
	updateWarning();
}

function updateWarning() {
	const target = instances.find((entry) => entry.cmsUrl === select.value);
	document.getElementById('targetWarning').hidden = !target || Boolean(target.permission && target.connection);
}

select.addEventListener('change', updateWarning);

form.addEventListener('submit', async (event) => {
	event.preventDefault();
	if (!select.value) {
		message.textContent = chrome.i18n.getMessage('targetChoose');
		select.focus();
		return;
	}
	const send = document.getElementById('send');
	send.disabled = true;
	try {
		await ask({ type: 'capture', cmsUrl: select.value, rememberForHost, input: { prompt: promptField.value, ...page } });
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

for (const button of document.querySelectorAll('.open-options')) {
	button.addEventListener('click', () => chrome.runtime.openOptionsPage());
}

localize();
await refreshQueue();
if (instances.length === 0) {
	document.getElementById('noInstances').hidden = false;
} else {
	form.hidden = false;
	page = await readPage();
	if (!/^https?:\/\//i.test(page.url)) {
		promptField.disabled = true;
		document.getElementById('send').disabled = true;
		message.textContent = chrome.i18n.getMessage('notAWebPage');
	}
	showTarget(await ask({ type: 'resolve', url: page.url }));
	// shown without query and fragment, as it is sent
	document.getElementById('page').textContent = page.pageTitle || pageUrl(page.url) || page.url;
	const selection = document.getElementById('selection');
	selection.textContent = page.selection.length > 300 ? `${page.selection.slice(0, 300)}…` : page.selection;
	selection.hidden = !page.selection;
	promptField.focus();
}
