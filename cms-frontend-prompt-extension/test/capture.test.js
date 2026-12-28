import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
	capturePrompt, connectUrl, FRONTEND_PROMPT_LABEL, isConnected, MAX_SELECTION_LENGTH, messageContent, normalizeCmsUrl,
	pageUrl, parseRedirect, retryDelayMinutes, sessionBody, sessionTitle,
} from '../src/lib/capture.js';

const ID = 'abcdefghijklmnopabcdefghijklmnop';

describe('normalizeCmsUrl', () => {
	it('keeps the https origin only', () => {
		assert.equal(normalizeCmsUrl(' https://cms.example.com/workspace/#/x?y=1 '), 'https://cms.example.com');
		assert.equal(normalizeCmsUrl('https://cms.example.com:8443/'), 'https://cms.example.com:8443');
	});

	it('allows http for localhost only', () => {
		assert.equal(normalizeCmsUrl('http://localhost:8080'), 'http://localhost:8080');
		assert.equal(normalizeCmsUrl('http://cms.example.com'), null);
	});

	it('refuses what is not a URL', () => {
		assert.equal(normalizeCmsUrl(''), null);
		assert.equal(normalizeCmsUrl('cms.example.com'), null);
		assert.equal(normalizeCmsUrl(undefined), null);
	});
});

describe('connectUrl and parseRedirect', () => {
	it('opens the Workspace page with the extension ID', () => {
		assert.equal(connectUrl('https://cms.example.com', ID), `https://cms.example.com/workspace/#/connect-extension?extension=${ID}`);
	});

	it('reads token and expiry from the fragment', () => {
		assert.deepEqual(parseRedirect(`https://${ID}.chromiumapp.org/#token=a%2Bb&expires=1800000000`), { token: 'a+b', expires: 1800000000 });
	});

	it('refuses a redirect without token or expiry', () => {
		assert.equal(parseRedirect(`https://${ID}.chromiumapp.org/#expires=1800000000`), null);
		assert.equal(parseRedirect(`https://${ID}.chromiumapp.org/#token=x`), null);
		assert.equal(parseRedirect('not a url'), null);
	});
});

describe('pageUrl', () => {
	it('keeps origin and path', () => {
		assert.equal(pageUrl('https://user:pw@www.example.com:8443/a/b.html?x=1#y'), 'https://www.example.com:8443/a/b.html');
		assert.equal(pageUrl('https://www.example.com'), 'https://www.example.com/');
	});

	it('refuses what is not a web page', () => {
		assert.equal(pageUrl('chrome://extensions'), null);
		assert.equal(pageUrl('file:///tmp/a.html'), null);
		assert.equal(pageUrl('nonsense'), null);
	});
});

describe('isConnected', () => {
	const now = 1_800_000_000_000;

	it('needs a token valid for more than five minutes', () => {
		assert.equal(isConnected({ token: 't', expires: now / 1000 + 3600 }, now), true);
		assert.equal(isConnected({ token: 't', expires: now / 1000 + 60 }, now), false);
		assert.equal(isConnected(undefined, now), false);
	});
});

describe('capturePrompt', () => {
	const meta = { id: 'id-1', now: 1 };

	it('trims and keeps prompt, page and selection', () => {
		const item = capturePrompt({ prompt: '  Fix the hours ', url: 'https://www.example.com/a', pageTitle: ' Contact ', selection: ' Mo-Fr ' }, meta);

		assert.deepEqual(item, { id: 'id-1', prompt: 'Fix the hours', url: 'https://www.example.com/a', pageTitle: 'Contact', selection: 'Mo-Fr', capturedAt: 1, attachments: [] });
	});

	it('drops query and fragment of the page URL', () => {
		const item = capturePrompt({ prompt: 'x', url: 'https://www.example.com/search.html?q=secret&token=abc#result-3' }, meta);

		assert.equal(item.url, 'https://www.example.com/search.html');
		assert.doesNotMatch(JSON.stringify(sessionBody({ ...item, pageTitle: '', selection: '' }, { connectionId: 'c', token: 't', tokenName: 'n', expires: 1 })), /secret|token=abc|result-3/);
	});

	it('cuts a long selection', () => {
		const item = capturePrompt({ prompt: 'x', url: 'https://example.com/', selection: 'a'.repeat(MAX_SELECTION_LENGTH + 10) }, meta);

		assert.equal(item.selection.length, MAX_SELECTION_LENGTH);
	});

	it('refuses an empty prompt and a page that is not a web page', () => {
		assert.throws(() => capturePrompt({ prompt: '  ', url: 'https://example.com/' }, meta));
		assert.throws(() => capturePrompt({ prompt: 'x', url: 'chrome://extensions' }, meta));
	});
});

describe('sessionTitle', () => {
	it('is the start of the prompt on one line', () => {
		assert.equal(sessionTitle('Fix\n the   hours'), 'Fix the hours');
		assert.equal(sessionTitle('a'.repeat(200)).length, 120);
	});
});

describe('sessionBody', () => {
	const item = { id: 'id-1', prompt: 'Fix the hours', url: 'https://www.example.com/contact.html', pageTitle: 'Contact', selection: 'Mo-Fr 8-16\nSa closed', capturedAt: 1 };

	it('labels the session, points at the page and carries the session token', () => {
		const body = sessionBody(item, { connectionId: 'conn-1', token: 'tok', tokenName: 'genaix-pending-id-1', expires: 1_800_000_000 });

		assert.deepEqual(body.labels, [FRONTEND_PROMPT_LABEL, 'capture:id-1']);
		assert.deepEqual(body.context.references, [{ type: 'url', id: 'https://www.example.com/contact.html', label: 'Contact' }]);
		assert.equal(body.title, 'Fix the hours');
		assert.deepEqual(body.authorizations, [{
			connection_id: 'conn-1', auth_type: 'bearer', token: 'tok', token_name: 'genaix-pending-id-1', expires_at: '2027-01-15T08:00:00.000Z',
		}]);
		assert.match(body.message.content, /^Fix the hours\n/);
		assert.match(body.message.content, /Contact \(https:\/\/www\.example\.com\/contact\.html\)/);
		assert.match(body.message.content, /> Mo-Fr 8-16\n> Sa closed$/);
	});

	it('leaves out the selection when there is none', () => {
		const content = messageContent({ ...item, selection: '', pageTitle: '' });

		assert.doesNotMatch(content, /Selected text/);
		assert.match(content, /https:\/\/www\.example\.com\/contact\.html$/);
	});
});

describe('retryDelayMinutes', () => {
	it('doubles up to 30 minutes', () => {
		assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(retryDelayMinutes), [1, 2, 4, 8, 16, 30, 30]);
	});
});
