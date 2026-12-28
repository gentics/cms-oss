import { DeliveryError, deliver } from './deliver.js';
import { isConnected, retryDelayMinutes } from './capture.js';

/**
 * A queued prompt: the captured prompt plus its delivery state
 * @typedef {import('./capture.js').CapturedPrompt & {state: 'queued'|'failed', attempts: number, nextAttemptAt: number, error?: string}} QueuedPrompt
 */

/**
 * Work through the queue once: deliver every prompt that is due, oldest first. Delivered prompts leave the queue.
 * Stops at the first `unauthorized`, since every further one would fail the same way.
 * @param {QueuedPrompt[]} queue
 * @param {{cmsUrl: string|null, connection: {token: string, expires: number}|undefined, now: number, fetchFn?: typeof fetch}} env
 * @returns {Promise<{queue: QueuedPrompt[], delivered: number, needsConnect: boolean, nextAttemptAt: number|null}>}
 */
export async function processQueue(queue, { cmsUrl, connection, now, fetchFn }) {
	const remaining = [];
	let delivered = 0;
	let needsConnect = !cmsUrl || !isConnected(connection, now);
	const sorted = [...queue].sort((a, b) => a.capturedAt - b.capturedAt);

	for (const item of sorted) {
		if (needsConnect || item.state !== 'queued' || item.nextAttemptAt > now) {
			remaining.push(item);
			continue;
		}
		try {
			await deliver(item, { cmsUrl, token: connection.token, fetchFn, now });
			delivered++;
		} catch (error) {
			const kind = error instanceof DeliveryError ? error.kind : 'retry';
			const attempts = item.attempts + 1;
			if (kind === 'unauthorized') {
				needsConnect = true;
				remaining.push({ ...item, error: error.message });
			} else if (kind === 'retry') {
				remaining.push({ ...item, attempts, error: error.message, nextAttemptAt: now + retryDelayMinutes(attempts) * 60 * 1000 });
			} else {
				remaining.push({ ...item, attempts, state: 'failed', error: error.message });
			}
		}
	}

	const due = remaining.filter((item) => item.state === 'queued').map((item) => item.nextAttemptAt);
	return { queue: remaining, delivered, needsConnect, nextAttemptAt: due.length > 0 ? Math.max(now, Math.min(...due)) : null };
}
