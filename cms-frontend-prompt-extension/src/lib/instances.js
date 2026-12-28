import { normalizeCmsUrl } from './capture.js';

/**
 * Several CMS installations: each with its URL, a name and the hosts of its portals. Pure helpers, no chrome.* APIs.
 * @typedef {{name: string, cmsUrl: string, portalHosts: string[]}} CmsInstance
 */

/**
 * Normalize a host pattern: lower case, no protocol, path or port. `*.example.com` matches example.com and every
 * subdomain, `www.example.com` only itself. Returns null for anything else.
 * @param {string} value
 * @returns {string|null}
 */
export function normalizeHostPattern(value) {
	if (typeof value !== 'string') {
		return null;
	}
	let host = value.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/:].*$/, '');
	const wildcard = host.startsWith('*.');
	if (wildcard) {
		host = host.slice(2);
	}
	if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(host)) {
		return null;
	}
	return wildcard ? `*.${host}` : host;
}

/**
 * Whether `host` matches the (normalized) pattern
 * @param {string} pattern
 * @param {string} host lower case
 */
export function hostMatches(pattern, host) {
	if (pattern.startsWith('*.')) {
		const domain = pattern.slice(2);
		return host === domain || host.endsWith(`.${domain}`);
	}
	return host === pattern;
}

/**
 * Validate and normalize a list of CMS installations: entries without a valid URL are dropped, the first of
 * several with the same URL wins, the name defaults to the host of the CMS.
 * @param {unknown} raw
 * @returns {CmsInstance[]}
 */
export function normalizeInstances(raw) {
	if (!Array.isArray(raw)) {
		return [];
	}
	const seen = new Set();
	const instances = [];
	for (const entry of raw) {
		const cmsUrl = normalizeCmsUrl(entry?.cmsUrl);
		if (!cmsUrl || seen.has(cmsUrl)) {
			continue;
		}
		seen.add(cmsUrl);
		const hosts = Array.isArray(entry.portalHosts) ? entry.portalHosts : [];
		const portalHosts = [...new Set(hosts.map(normalizeHostPattern).filter(Boolean))];
		const name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 80) : new URL(cmsUrl).host;
		instances.push({ name, cmsUrl, portalHosts });
	}
	return instances;
}

/**
 * Parse the portal hosts as the user writes them in the options: separated by commas, spaces or line breaks
 * @param {string} text
 * @returns {string[]} the valid patterns
 */
export function parsePortalHosts(text) {
	return [...new Set((text ?? '').split(/[\s,;]+/).map(normalizeHostPattern).filter(Boolean))];
}

/**
 * Which CMS a prompt captured on `pageUrl` goes to:
 * 1. the only CMS whose portal hosts match the page,
 * 2. among several matching ones (or none), the one the user chose for this host before,
 * 3. the only CMS there is.
 * Otherwise `instance` is null and the user chooses among `candidates` (the matching ones, or all).
 * @param {CmsInstance[]} instances
 * @param {string} pageUrl
 * @param {Record<string, string>} hostChoices host → cmsUrl the user chose before
 * @returns {{instance: CmsInstance|null, candidates: CmsInstance[], host: string}}
 */
export function resolveInstance(instances, pageUrl, hostChoices = {}) {
	let host = '';
	try {
		host = new URL(pageUrl).hostname.toLowerCase();
	} catch {
		// no web page: the user chooses
	}
	const matching = host ? instances.filter((instance) => instance.portalHosts.some((pattern) => hostMatches(pattern, host))) : [];
	if (matching.length === 1) {
		return { instance: matching[0], candidates: matching, host };
	}
	const candidates = matching.length > 1 ? matching : instances;
	const chosen = candidates.find((instance) => instance.cmsUrl === hostChoices[host]);
	if (chosen) {
		return { instance: chosen, candidates, host };
	}
	return { instance: candidates.length === 1 ? candidates[0] : null, candidates, host };
}
