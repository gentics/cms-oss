import { describe, expect, it } from 'vitest';

import type { TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

import { hasForeignSelectors, mapGenaixSelectors } from './mapGenaixSelectors';

// An imported page and what a GenAIx proposed for it (2026-12-29), shortened.
const page = `<!DOCTYPE html><html lang="en"><head><title>Northwind</title></head><body>
<header><div class="container"><nav>
  <a href="#" class="logo">Northwind</a>
  <ul class="nav-links"><li><a href="#features">Features</a></li><li><a href="#contact">Contact</a></li></ul>
  <a href="#contact" class="btn btn-primary">Get started</a>
</nav></div></header>
<main>
  <section class="hero"><div class="container">
    <span class="badge">New</span><h1>Build faster</h1><p>A lightweight workspace</p>
  </div></section>
  <section id="features"><div class="container">
    <div class="section-head"><h2>Everything you need</h2></div>
    <div class="grid">
      <article class="card"><div class="icon">1</div><h3>Fast</h3><p>Instantly</p></article>
      <article class="card"><div class="icon">2</div><h3>Secure</h3><p>Single sign-on</p></article>
    </div>
  </div></section>
</main>
</body></html>`;
const pages = { home: page };

type Part = NonNullable<TagType['parts']>[number];

const part = (id: string, element: string): Part => ({ id, name: id, element, editors: 'editable' });
const tagType = (selectors: string[], parts: Part[] = [], pageType = 'home'): TagType => ({
    id: 'tt-1', name: 'Tag type', kind: 'content', reusable: false, confirmed: false, source: 'ai',
    spots: selectors.map((selector, index) => ({ region_id: `rg-${index + 1}`, page_type: pageType, selector })), parts,
});
const selectorsOf = ([entry]: TagType[]) => entry!.spots.map((spot) => spot.selector);
const elementsOf = ([entry]: TagType[]) => entry!.parts?.map((entryPart) => entryPart.element);

const hero = 'body > main > section.hero';
const card = (n: number) => `body > main > section:nth-of-type(2) > div > div.grid > article:nth-of-type(${n})`;

describe('mapGenaixSelectors', () => {
    it('names an area by its path from <body>, and parts by theirs from the area, whether written from the area or the page', () => {
        const result = mapGenaixSelectors([tagType(['section.hero'], [part('badge', '.hero .badge'), part('headline', '.hero h1'), part('intro', 'p')])], pages);

        expect(selectorsOf(result)).toEqual([hero]);
        expect(elementsOf(result)).toEqual(['div > span', 'div > h1', 'div > p']);
    });

    it('finds each place of a tag type with several', () => {
        const result = mapGenaixSelectors([tagType(['#features .card:nth-child(1)', '#features .card:nth-child(2)'], [part('icon', '.icon'), part('title', 'h3')])], pages);

        expect(selectorsOf(result)).toEqual([card(1), card(2)]);
        expect(elementsOf(result)).toEqual(['div', 'h3']);
    });

    it('finds parts by their place among siblings', () => {
        const result = mapGenaixSelectors([tagType(['header'], [part('nav', 'header .nav-links li:nth-child(2) a'), part('cta', 'header nav > a.btn')])], pages);

        expect(elementsOf(result)).toEqual(['div > nav > ul > li:nth-of-type(2) > a', 'div > nav > a.btn']);
    });

    it('keeps the Studio\'s own paths as they are, also where an element of the same kind comes first in the area', () => {
        const nested = { home: '<body><section><div><p>Nested</p></div><p>Own</p></section></body>' };
        const own = [tagType(['body > section'], [part('p1', 'p'), part('p2', 'div > p'), part('p3', ':scope')])];

        expect(mapGenaixSelectors(own, nested)).toEqual(own);
    });

    it('keeps a part\'s attribute, and names the area itself as :scope', () => {
        const image = { home: '<body><figure class="teaser"><a><img src="a.png"></a></figure></body>' };
        const result = mapGenaixSelectors([tagType(['.teaser'], [part('p1', 'img@src'), part('p2', '.teaser')])], image);

        expect(elementsOf(result)).toEqual(['a > img@src', ':scope']);
    });

    it('takes a part\'s path from a place that has it', () => {
        const entry = tagType(['.section-head', '.card'], [part('title', 'h3')]);

        entry.spots[0]!.missing_parts = ['title'];

        const result = mapGenaixSelectors([entry], pages);

        expect(elementsOf(result)).toEqual(['h3']);
        expect(result[0]!.spots[0]!.missing_parts).toEqual(['title']);
    });

    it('gives a place on every page one per page, each with that page\'s path', () => {
        const result = mapGenaixSelectors([tagType(['.note'], [], '*')], { about: '<body><div class="note"></div></body>', home: '<body><main><div class="note"></div></main></body>' });

        expect(result[0]!.spots).toEqual([
            { region_id: 'rg-1', page_type: 'about', selector: 'body > div' },
            { region_id: 'rg-2', page_type: 'home', selector: 'body > main > div' },
        ]);
    });

    it('leaves what the page does not have, a selector that is none, and another page\'s place as they are', () => {
        const missing = [tagType(['.gone', 'section..hero'], [part('p1', 'h1')]), tagType(['.hero'], [], 'contact')];

        expect(mapGenaixSelectors(missing, pages)).toEqual(missing);
    });
});

describe('hasForeignSelectors', () => {
    it('is true for what GenAIx proposed and for an area not named by a path from <body>', () => {
        const byHand = { ...tagType(['body > main']), source: 'hand' as const };

        expect(hasForeignSelectors([byHand])).toBe(false);
        expect(hasForeignSelectors([])).toBe(false);
        expect(hasForeignSelectors([byHand, tagType(['body > main'])])).toBe(true);
        expect(hasForeignSelectors([{ ...tagType(['.hero']), source: 'hand' }])).toBe(true);
    });
});
