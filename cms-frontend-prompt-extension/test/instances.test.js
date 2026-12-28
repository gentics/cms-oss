import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { hostMatches, normalizeHostPattern, normalizeInstances, parsePortalHosts, resolveInstance } from '../src/lib/instances.js';

const WKO = { name: 'WKO', cmsUrl: 'https://cms.wko.at', portalHosts: ['*.wko.at'] };
const AK = { name: 'AK', cmsUrl: 'https://cms.arbeiterkammer.at', portalHosts: ['*.arbeiterkammer.at', 'www.ak-portal.at'] };
const TEST = { name: 'Test', cmsUrl: 'https://cms-test.wko.at', portalHosts: ['test.wko.at'] };

describe('normalizeHostPattern', () => {
	it('keeps host and wildcard, lower case', () => {
		assert.equal(normalizeHostPattern(' WWW.Example.com '), 'www.example.com');
		assert.equal(normalizeHostPattern('*.Example.com'), '*.example.com');
		assert.equal(normalizeHostPattern('https://www.example.com:8443/path'), 'www.example.com');
	});

	it('refuses what is no host', () => {
		assert.equal(normalizeHostPattern('*'), null);
		assert.equal(normalizeHostPattern('a b'), null);
		assert.equal(normalizeHostPattern(''), null);
	});
});

describe('hostMatches', () => {
	it('matches a wildcard against the domain and its subdomains', () => {
		assert.equal(hostMatches('*.wko.at', 'wko.at'), true);
		assert.equal(hostMatches('*.wko.at', 'www.wko.at'), true);
		assert.equal(hostMatches('*.wko.at', 'a.b.wko.at'), true);
		assert.equal(hostMatches('*.wko.at', 'notwko.at'), false);
	});

	it('matches a plain host exactly', () => {
		assert.equal(hostMatches('www.ak-portal.at', 'www.ak-portal.at'), true);
		assert.equal(hostMatches('www.ak-portal.at', 'ak-portal.at'), false);
	});
});

describe('normalizeInstances and parsePortalHosts', () => {
	it('drops invalid and duplicate entries and names an entry after its host', () => {
		assert.deepEqual(normalizeInstances([
			{ cmsUrl: 'https://cms.example.com/workspace', portalHosts: ['*.Example.com', 'bad host'] },
			{ name: 'Duplicate', cmsUrl: 'https://cms.example.com' },
			{ name: 'No URL', cmsUrl: 'cms.example.org' },
		]), [{ name: 'cms.example.com', cmsUrl: 'https://cms.example.com', portalHosts: ['*.example.com'] }]);
		assert.deepEqual(normalizeInstances('not a list'), []);
	});

	it('reads hosts separated by commas, spaces and lines', () => {
		assert.deepEqual(parsePortalHosts('*.wko.at, www.ak.at\nak.at ;ak.at'), ['*.wko.at', 'www.ak.at', 'ak.at']);
	});
});

describe('resolveInstance', () => {
	const instances = [WKO, AK, TEST];

	it('takes the only CMS whose portal hosts match', () => {
		const result = resolveInstance(instances, 'https://www.arbeiterkammer.at/beratung', {});

		assert.equal(result.instance, AK);
		assert.equal(result.host, 'www.arbeiterkammer.at');
	});

	it('lets the user choose among several matching ones, unless chosen before', () => {
		const open = resolveInstance(instances, 'https://test.wko.at/x', {});

		assert.equal(open.instance, null);
		assert.deepEqual(open.candidates, [WKO, TEST]);

		const remembered = resolveInstance(instances, 'https://test.wko.at/x', { 'test.wko.at': TEST.cmsUrl });

		assert.equal(remembered.instance, TEST);
	});

	it('offers every CMS when none matches, and takes a remembered choice', () => {
		assert.deepEqual(resolveInstance(instances, 'https://www.example.com/', {}).candidates, instances);
		assert.equal(resolveInstance(instances, 'https://www.example.com/', { 'www.example.com': WKO.cmsUrl }).instance, WKO);
	});

	it('ignores a remembered CMS that is not configured any more', () => {
		assert.equal(resolveInstance(instances, 'https://www.example.com/', { 'www.example.com': 'https://gone.example.com' }).instance, null);
	});

	it('takes the only CMS there is', () => {
		const only = { name: 'Only', cmsUrl: 'https://cms.example.com', portalHosts: [] };

		assert.equal(resolveInstance([only], 'https://anything.example.org/', {}).instance, only);
	});
});
