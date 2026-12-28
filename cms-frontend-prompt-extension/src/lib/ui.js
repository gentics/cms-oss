/** Fill every element with `data-i18n` (text) or `data-i18n-placeholder` from the extension's messages */
export function localize(root = document) {
	for (const element of root.querySelectorAll('[data-i18n]')) {
		element.textContent = chrome.i18n.getMessage(element.dataset.i18n);
	}
	for (const element of root.querySelectorAll('[data-i18n-placeholder]')) {
		element.placeholder = chrome.i18n.getMessage(element.dataset.i18nPlaceholder);
	}
	for (const element of root.querySelectorAll('[data-i18n-title]')) {
		element.title = chrome.i18n.getMessage(element.dataset.i18nTitle);
		element.setAttribute('aria-label', element.title);
	}
	document.documentElement.lang = chrome.i18n.getUILanguage();
}

/** Ask the service worker; throws its error */
export async function ask(message) {
	const response = await chrome.runtime.sendMessage(message);
	if (response?.error) {
		throw new Error(response.error);
	}
	return response?.result;
}

/** The pending and failed prompts as list items, with "Retry" for failed ones and "Remove" for all */
export function renderQueue(list, queue, onChange) {
	list.replaceChildren(...queue.map((item) => {
		const li = document.createElement('li');
		li.className = item.state === 'failed' ? 'failed' : '';
		const text = document.createElement('span');
		text.className = 'prompt';
		text.textContent = item.prompt;
		text.title = [item.cmsName, item.pageTitle || item.url].filter(Boolean).join(' · ');
		const dot = document.createElement('span');
		dot.className = 'dot';
		const state = document.createElement('span');
		state.className = 'state';
		state.textContent = (item.files ? `${chrome.i18n.getMessage('filesCount', [String(item.files)])} · ` : '') + (item.state === 'failed'
			? chrome.i18n.getMessage('stateFailed', [item.error ?? ''])
			: chrome.i18n.getMessage('stateQueued'));
		li.append(dot, text, state);
		if (item.state === 'failed') {
			li.append(button(chrome.i18n.getMessage('retry'), () => ask({ type: 'retry', id: item.id }).then(onChange)));
		}
		li.append(button(chrome.i18n.getMessage('remove'), () => ask({ type: 'remove', id: item.id }).then(onChange)));
		return li;
	}));
	list.hidden = queue.length === 0;
}

function button(label, onClick) {
	const element = document.createElement('button');
	element.type = 'button';
	element.className = 'link';
	element.textContent = label;
	element.addEventListener('click', onClick);
	return element;
}
