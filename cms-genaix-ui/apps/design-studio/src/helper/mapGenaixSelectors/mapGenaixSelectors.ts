import { expandEverywhere, type TagType } from '@/helper/tagTypeStructure/tagTypeStructure';

/**
 * Whether one of `tagTypes` may have selectors that are not the Studio's internal ones, so that they must be mapped
 * (`mapGenaixSelectors`): one GenAIx proposed, or one whose area is not named by a path from `<body>`.
 */
export function hasForeignSelectors(tagTypes: TagType[]): boolean {
    return tagTypes.some((tagType) => tagType.source !== 'hand' || tagType.spots.some((spot) => !/^body( > |$)/.test(spot.selector)));
}

/**
 * Maps GenAIx's selectors in the tag types, of areas and parts, to the Studio's internal selectors, e.g. `section.hero`
 * to `body > main > section.hero`. A `selector` in `decomposition.json` is any CSS selector (`DesignDecomposition`;
 * GenAIx writes `section.hero`, and for a part `h1` or `.hero h1`), while the Studio only finds its internal ones: the
 * full paths the frame gives its elements (`FrameElement.selector`), which it compares as text. `pages` is the HTML of
 * each page type. A part's selector, from its area, is taken from the first place that has the part.
 */
export function mapGenaixSelectors(tagTypes: TagType[], pages: Record<string, string>): TagType[] {
    const documents = new Map(Object.entries(pages).map(([pageType, html]) => [pageType, new DOMParser().parseFromString(html, 'text/html')]));

    // Turns a place on every page (`*`) into one place per page, as the area's path may differ from page to page.
    return expandEverywhere(tagTypes, Object.keys(pages))
        // Maps the selectors of each tag type.
        .map((tagType) => {
            const places = tagType.spots.map((spot) => {
                const document = documents.get(spot.page_type);

                // The place with its element, found by GenAIx's selector in the page's HTML; `null` if there is none.
                return { spot, area: document ? find(document, spot.selector) : null };
            });

            // The tag type with the internal selectors of its places and parts; what was not found keeps its own.
            return {
                ...tagType,
                spots: places.map(({ spot, area }) => (area ? { ...spot, selector: pathOf(area) } : spot)),
                ...(tagType.parts ? {
                    parts: tagType.parts.map((part) => {
                        // An attribute follows the selector (`img@src`).
                        const [selector = '', ...attribute] = part.element.split('@');

                        for (const { spot, area } of places) {
                            const element = area && !spot.missing_parts?.includes(part.id) ? findPart(area, selector) : null;

                            if (area && element) {
                                return { ...part, element: [pathOf(element, area), ...attribute].join('@') };
                            }
                        }

                        return part;
                    }),
                } : {}),
            };
        });
}

// The first element `selector` matches; `null` also for one that is no selector.
function find(within: Document | Element, selector: string): Element | null {
    try {
        return within.querySelector(selector);
    } catch {
        return null;
    }
}

// A part's element in its area: by the Studio's path, whose steps start at the area; else anywhere in it, by a selector
// written from the area or from the page; else the area itself.
function findPart(area: Element, selector: string): Element | null {
    if (selector === ':scope') {
        return area;
    }

    return find(area, `:scope > ${selector}`) ?? find(area, selector) ?? (matches(area, selector) ? area : null);
}

function matches(element: Element, selector: string) {
    try {
        return element.matches(selector);
    } catch {
        return false;
    }
}

/**
 * The Studio's internal selector of the element: its path from `<body>`, or from `area` (`:scope` for itself), as the
 * frame names it. The frame's own
 * (`selectorOf` in `startFrameEditing`) cannot be shared, as that function is sent to the frame as text;
 * `frameEditing.test.ts` checks that both agree.
 */
export function pathOf(element: Element, area?: Element): string {
    if (element === area) {
        return ':scope';
    }

    const parent = element.parentElement;

    if (!parent || element === element.ownerDocument.body) {
        return 'body';
    }

    const name = element.localName;
    const same = Array.from(parent.children).filter((child) => child.localName === name);
    const first = element.classList[0];
    const step = same.length === 1 ? name
        : first && /^-?[_a-zA-Z][\w-]*$/.test(first) && same.filter((child) => child.classList.contains(first)).length === 1 ? `${name}.${first}`
            : `${name}:nth-of-type(${same.indexOf(element) + 1})`;

    return parent === area ? step : `${pathOf(parent, area)} > ${step}`;
}
