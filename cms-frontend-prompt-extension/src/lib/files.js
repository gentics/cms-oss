/**
 * The content of attached files, kept in IndexedDB until the prompt is delivered: chrome.storage holds JSON only and
 * is too small for screenshots and documents. Popup and service worker share the database (same extension origin).
 */
const DB = 'prompt-capture';
const STORE = 'files';

function open() {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB, 1);
		request.onupgradeneeded = () => request.result.createObjectStore(STORE);
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

async function run(mode, action) {
	const db = await open();
	try {
		return await new Promise((resolve, reject) => {
			const transaction = db.transaction(STORE, mode);
			const request = action(transaction.objectStore(STORE));
			transaction.oncomplete = () => resolve(request?.result);
			transaction.onerror = () => reject(transaction.error);
			transaction.onabort = () => reject(transaction.error);
		});
	} finally {
		db.close();
	}
}

const key = (promptId, fileId) => `${promptId}/${fileId}`;

/** Keep the content of a file attached to a prompt */
export function putFile(promptId, fileId, blob) {
	return run('readwrite', (store) => store.put(blob, key(promptId, fileId)));
}

/** The content of an attached file, or undefined */
export function getFile(promptId, fileId) {
	return run('readonly', (store) => store.get(key(promptId, fileId)));
}

/** Forget every file of a prompt (delivered or removed) */
export function deleteFiles(promptId) {
	return run('readwrite', (store) => store.delete(IDBKeyRange.bound(`${promptId}/`, `${promptId}/\uffff`)));
}
