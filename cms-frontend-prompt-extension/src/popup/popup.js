import { ATTACHMENT_ACCEPT, attachmentProblem, MAX_ATTACHMENTS, pageUrl } from '../lib/capture.js';
import { deleteFiles, putFile } from '../lib/files.js';
import { icon, placeIcons } from '../lib/icons.js';
import { ask, localize, renderQueue } from '../lib/ui.js';

const form = document.getElementById('captureForm');
const promptField = document.getElementById('prompt');
const select = document.getElementById('targetSelect');
const message = document.getElementById('message');
const composer = document.getElementById('composer');
const fileInput = document.getElementById('fileInput');
let page = { url: '', pageTitle: '', selection: '' };
let instances = [];
// The host to remember the chosen CMS for: set when the portal hosts did not decide it
let rememberForHost = '';
/** @type {{id: string, blob: Blob, name: string, type: string, size: number, preview?: string}[]} */
const attached = [];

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
		name.hidden = true;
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

// ---------- attachments ----------

function formatSize(bytes) {
	return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

function renderAttachments() {
	const list = document.getElementById('attachments');
	list.replaceChildren(...attached.map((file) => {
		const li = document.createElement('li');
		const thumb = document.createElement('span');
		thumb.className = 'thumb';
		if (file.preview) {
			const img = document.createElement('img');
			img.src = file.preview;
			img.alt = '';
			thumb.append(img);
		} else {
			thumb.append(icon('file', 16));
		}
		const text = document.createElement('span');
		text.className = 'file-text';
		const name = document.createElement('strong');
		name.textContent = file.name;
		const size = document.createElement('span');
		size.textContent = formatSize(file.size);
		text.append(name, size);
		const remove = document.createElement('button');
		remove.type = 'button';
		remove.className = 'icon-button small';
		remove.title = chrome.i18n.getMessage('removeFile', [file.name]);
		remove.setAttribute('aria-label', remove.title);
		remove.append(icon('x', 14));
		remove.addEventListener('click', () => {
			attached.splice(attached.indexOf(file), 1);
			if (file.preview) {
				URL.revokeObjectURL(file.preview);
			}
			renderAttachments();
		});
		li.append(thumb, text, remove);
		return li;
	}));
	list.hidden = attached.length === 0;
	const full = attached.length >= MAX_ATTACHMENTS;
	document.getElementById('attach').disabled = full;
	document.getElementById('screenshot').disabled = full || !/^https?:/i.test(page.url);
}

/** Add files (picked, dropped or pasted); says why one is refused */
function addFiles(files) {
	for (const file of files) {
		if (attached.length >= MAX_ATTACHMENTS) {
			message.textContent = chrome.i18n.getMessage('tooManyFiles', [String(MAX_ATTACHMENTS)]);
			break;
		}
		const problem = attachmentProblem(file);
		if (problem) {
			message.textContent = chrome.i18n.getMessage(`file_${problem}`, [file.name || 'file']);
			continue;
		}
		attached.push({
			id: crypto.randomUUID(),
			blob: file,
			name: file.name || `image-${attached.length + 1}.png`,
			type: file.type,
			size: file.size,
			...(file.type.startsWith('image/') && { preview: URL.createObjectURL(file) }),
		});
	}
	renderAttachments();
}

document.getElementById('attach').addEventListener('click', () => fileInput.click());
fileInput.accept = ATTACHMENT_ACCEPT;
fileInput.addEventListener('change', () => {
	addFiles([...fileInput.files]);
	fileInput.value = '';
});

// a screenshot of the visible part of the page (activeTab allows it while the popup is open)
document.getElementById('screenshot').addEventListener('click', async () => {
	try {
		const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: 'png' });
		const blob = await (await fetch(dataUrl)).blob();
		const stamp = new Date().toTimeString().slice(0, 8).replaceAll(':', '-');
		addFiles([new File([blob], `screenshot-${stamp}.png`, { type: 'image/png' })]);
	} catch (error) {
		message.textContent = chrome.i18n.getMessage('screenshotFailed', [error.message]);
	}
});

// drop files onto the composer, or paste images into it
for (const type of ['dragenter', 'dragover']) {
	composer.addEventListener(type, (event) => {
		if (event.dataTransfer?.types.includes('Files')) {
			event.preventDefault();
			composer.classList.add('dragging');
		}
	});
}
composer.addEventListener('dragleave', (event) => {
	if (!composer.contains(event.relatedTarget)) {
		composer.classList.remove('dragging');
	}
});
composer.addEventListener('drop', (event) => {
	event.preventDefault();
	composer.classList.remove('dragging');
	addFiles([...(event.dataTransfer?.files ?? [])]);
});
promptField.addEventListener('paste', (event) => {
	const files = [...(event.clipboardData?.files ?? [])];
	if (files.length > 0) {
		event.preventDefault();
		addFiles(files);
	}
});

// ---------- send ----------

let sending = false;

form.addEventListener('submit', async (event) => {
	event.preventDefault();
	// Ctrl+Enter can submit again while the first one is still storing its files
	if (sending) {
		return;
	}
	if (!select.value) {
		message.textContent = chrome.i18n.getMessage('targetChoose');
		select.focus();
		return;
	}
	// everything that is sent, taken before the first await, and the form locked meanwhile
	sending = true;
	form.inert = true;
	const id = crypto.randomUUID();
	const cmsUrl = select.value;
	const files = [...attached];
	const input = {
		prompt: promptField.value,
		...page,
		attachments: files.map(({ id: fileId, name, type, size }) => ({ id: fileId, name, type, size })),
	};
	try {
		// the files' content first: the service worker reads it from IndexedDB when it delivers
		for (const file of files) {
			await putFile(id, file.id, file.blob);
		}
		await ask({ type: 'capture', id, cmsUrl, rememberForHost, input });
		form.hidden = true;
		document.getElementById('done').hidden = false;
		setTimeout(() => window.close(), 1300);
	} catch (error) {
		await deleteFiles(id).catch(() => {});
		message.textContent = error.message;
		form.inert = false;
		sending = false;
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

// ---------- start ----------

localize();
placeIcons();
await refreshQueue();
if (instances.length === 0) {
	document.getElementById('noInstances').hidden = false;
} else {
	form.hidden = false;
	page = await readPage();
	const shown = pageUrl(page.url);
	if (!shown) {
		promptField.disabled = true;
		document.getElementById('send').disabled = true;
		message.textContent = chrome.i18n.getMessage('notAWebPage');
	}
	showTarget(await ask({ type: 'resolve', url: page.url }));
	// shown without query and fragment, as it is sent
	const host = shown ? new URL(shown).host : '';
	document.getElementById('favicon').textContent = (host.replace(/^www\./, '')[0] ?? '?').toUpperCase();
	document.getElementById('pageTitle').textContent = page.pageTitle || host;
	document.getElementById('pageUrl').textContent = shown ? shown.replace(/^https?:\/\//, '') : page.url;
	const selection = document.getElementById('selection');
	selection.textContent = page.selection.length > 280 ? `${page.selection.slice(0, 280)}…` : page.selection;
	selection.hidden = !page.selection;
	renderAttachments();
	promptField.focus();
}
