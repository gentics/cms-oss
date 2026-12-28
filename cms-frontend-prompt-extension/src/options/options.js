import { normalizeCmsUrl } from '../lib/capture.js';
import { parsePortalHosts } from '../lib/instances.js';
import { placeIcons } from '../lib/icons.js';
import { ask, localize, renderQueue } from '../lib/ui.js';

const container = document.getElementById('instances');
const template = document.getElementById('instanceTemplate');
const statusText = document.getElementById('status');
let managed = false;

/** One editable entry; `instance` is the saved one with its connection, or empty for a new one */
function addRow(instance = { name: '', cmsUrl: '', portalHosts: [] }) {
	const row = template.content.firstElementChild.cloneNode(true);
	localize(row);
	row.querySelector('.name').value = instance.name;
	row.querySelector('.url').value = instance.cmsUrl;
	row.querySelector('.hosts').value = instance.portalHosts.join(', ');
	for (const input of row.querySelectorAll('input')) {
		input.disabled = managed;
	}
	row.querySelector('.connection').textContent = instance.connection
		? chrome.i18n.getMessage('connectedUntil', [new Date(instance.connection.expires * 1000).toLocaleDateString()])
		: chrome.i18n.getMessage('notConnected');
	row.querySelector('.disconnect').hidden = !instance.connection;
	row.classList.toggle('connected', Boolean(instance.connection));
	row.querySelector('.remove').hidden = managed;
	row.querySelector('.connect').addEventListener('click', () => connectRow(row));
	row.querySelector('.disconnect').addEventListener('click', async () => {
		await ask({ type: 'disconnect', cmsUrl: instance.cmsUrl });
		await refresh();
	});
	row.querySelector('.remove').addEventListener('click', () => row.remove());
	container.append(row);
}

/** The entries as they are in the form; null and a message if one is invalid */
function collect() {
	const instances = [];
	for (const row of container.querySelectorAll('.instance')) {
		const cmsUrl = normalizeCmsUrl(row.querySelector('.url').value);
		if (!cmsUrl) {
			statusText.textContent = chrome.i18n.getMessage('errorNoCmsUrl');
			row.querySelector('.url').focus();
			return null;
		}
		instances.push({ name: row.querySelector('.name').value, cmsUrl, portalHosts: parsePortalHosts(row.querySelector('.hosts').value) });
	}
	return instances;
}

async function save() {
	const instances = collect();
	if (!instances) {
		return false;
	}
	await ask({ type: 'saveInstances', instances });
	return true;
}

async function connectRow(row) {
	const cmsUrl = normalizeCmsUrl(row.querySelector('.url').value);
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
	try {
		if (!managed && !(await save())) {
			return;
		}
		statusText.textContent = chrome.i18n.getMessage('connecting');
		await ask({ type: 'connect', cmsUrl });
		statusText.textContent = '';
	} catch (error) {
		statusText.textContent = error.message;
	}
	await refresh();
}

async function refresh() {
	const status = await ask({ type: 'status' });
	managed = status.managed;
	document.getElementById('managedHint').hidden = !managed;
	document.getElementById('add').hidden = managed;
	document.getElementById('save').hidden = managed;
	container.replaceChildren();
	status.instances.forEach((instance) => addRow(instance));
	if (status.instances.length === 0 && !managed) {
		addRow();
	}
	renderQueue(document.getElementById('queue'), status.queue, refresh);
	document.getElementById('queueEmpty').hidden = status.queue.length > 0;
}

document.getElementById('add').addEventListener('click', () => addRow());
document.getElementById('save').addEventListener('click', async () => {
	try {
		if (await save()) {
			statusText.textContent = chrome.i18n.getMessage('saved');
			await refresh();
		}
	} catch (error) {
		statusText.textContent = error.message;
	}
});

localize();
placeIcons();
await refresh();
