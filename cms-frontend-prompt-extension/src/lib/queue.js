import { DeliveryError, deliver } from './deliver.js';
import { isConnected, retryDelayMinutes } from './capture.js';

/**
 * A queued prompt: the captured prompt, the CMS it goes to and its delivery state
 * @typedef {import('./capture.js').CapturedPrompt & {cmsUrl: string, state: 'queued'|'failed', attempts: number, nextAttemptAt: number, error?: string}} QueuedPrompt
 */

/**
 * Work through the queue once: deliver every prompt that is due, oldest first, each to its CMS. Delivered prompts
 * leave the queue. A CMS that is not connected (or refuses the token) holds back only its own prompts.
 * @param {QueuedPrompt[]} queue
 * @param {{connections: Record<string, {token: string, expires: number}>, usable: (cmsUrl: string) => boolean, now: number, fetchFn?: typeof fetch, loadFile?: Function, onProgress?: (item: QueuedPrompt) => Promise<void>, onDelivered?: (item: QueuedPrompt) => Promise<void>}} env
 *        `usable`: whether the CMS is still configured and the extension may access it; `loadFile`: the content of an
 *        attached file; `onProgress`: store a prompt's progress at once (see `deliver`); `onDelivered`: store that a
 *        prompt is delivered, then forget its files. Both run for each prompt as it goes, not at the end, so that a
 *        worker stopped meanwhile neither repeats a step nor misses a file
 * @returns {Promise<{queue: QueuedPrompt[], delivered: number, needsConnect: string[], nextAttemptAt: number|null}>}
 */
export async function processQueue(queue, { connections, usable, now, fetchFn, loadFile, onProgress, onDelivered }) {
	const remaining = [];
	const needsConnect = new Set();
	let delivered = 0;
	const sorted = [...queue].sort((a, b) => a.capturedAt - b.capturedAt);

	for (const item of sorted) {
		if (item.state !== 'queued') {
			remaining.push(item);
			continue;
		}
		const connection = connections[item.cmsUrl];
		if (needsConnect.has(item.cmsUrl) || !usable(item.cmsUrl) || !isConnected(connection, now)) {
			needsConnect.add(item.cmsUrl);
			remaining.push(item);
			continue;
		}
		if (item.nextAttemptAt > now) {
			remaining.push(item);
			continue;
		}
		// deliver records its progress (session, uploaded files) in this copy, which is kept on a failure
		const working = structuredClone(item);
		try {
			await deliver(working, { cmsUrl: item.cmsUrl, token: connection.token, fetchFn, now, loadFile, onProgress });
		} catch (error) {
			const kind = error instanceof DeliveryError ? error.kind : 'retry';
			const attempts = item.attempts + 1;
			if (kind === 'unauthorized') {
				needsConnect.add(item.cmsUrl);
				remaining.push({ ...working, error: error.message });
			} else if (kind === 'retry') {
				remaining.push({ ...working, attempts, error: error.message, nextAttemptAt: now + retryDelayMinutes(attempts) * 60 * 1000 });
			} else {
				remaining.push({ ...working, attempts, state: 'failed', error: error.message });
			}
			continue;
		}
		delivered++;
		await onDelivered?.(working);
	}

	const due = remaining.filter((item) => item.state === 'queued' && !needsConnect.has(item.cmsUrl)).map((item) => item.nextAttemptAt);
	return {
		queue: remaining,
		delivered,
		needsConnect: [...needsConnect],
		nextAttemptAt: due.length > 0 ? Math.max(now, Math.min(...due)) : null,
	};
}
