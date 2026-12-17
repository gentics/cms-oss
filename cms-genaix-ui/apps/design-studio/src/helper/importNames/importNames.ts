/**
 * The names an import's files are stored under. GenAIx's design file tools take only `A-Z a-z 0-9 . _ -` in a path
 * (`mcp-tools.json`, `write_design_files`), so every other character is replaced, and the references to a renamed file
 * with it, so that the stored set needs no list of its old names.
 */
import { replaceSrcsetReferences, replaceStylesheetReferences, resolveDesignPath } from '@/helper/designPage/designPage';
import { zipRoot } from '@/helper/templateImport/templateImport';

const ALLOWED = /^[A-Za-z0-9._-]+$/;
// `.` and `..` would lead out of the file's folder, so out of the set's directory.
const DOTS = /^\.+$/;

// Letters written as two, or which Unicode does not split into a letter and an accent.
const LETTERS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss', ẞ: 'SS', æ: 'ae', Æ: 'Ae', œ: 'oe', Œ: 'Oe', ø: 'o', Ø: 'O' };

// A file or folder name with allowed characters only: `LETTERS` written out, other accents dropped, each run of other
// characters a `-`, none of them at the start or end of the name or before its extension. `file` if nothing or only dots
// are left: NFKD makes three dots of `…`.
function allowedName(name: string): string {
    if (ALLOWED.test(name) && !DOTS.test(name)) {
        return name;
    }

    const replaced = name
        // macOS writes "ü" as "u" and a combining mark.
        .normalize('NFC')
        .replace(/[äöüÄÖÜßẞæÆœŒøØ]/g, (letter) => LETTERS[letter]!)
        .normalize('NFKD')
        .replace(/\p{M}+/gu, '')
        .replace(/[^A-Za-z0-9._-]+/g, '-');
    const dotAt = replaced.lastIndexOf('.');
    const stem = dotAt > 0 ? replaced.slice(0, dotAt) : replaced;
    const extension = dotAt > 0 ? replaced.slice(dotAt).replace(/-+$/, '') : '';

    const allowed = (stem.replace(/^-+|-+$/g, '') || 'file') + (extension === '.' ? '' : extension);

    return DOTS.test(allowed) ? 'file' : allowed;
}

/**
 * For each of an import's files `names` (paths in the ZIP), the path it is stored under: the same if it has allowed
 * characters only, e.g. `img/Größe 1.png` as `img/Groesse-1.png`. A path another file has gets `-2`, `-3` … before its
 * extension; files that keep their path come first, so no import renames them.
 */
export function storedNames(names: readonly string[]): Map<string, string> {
    const stored = new Map(names.map((name) => [name, name.split('/').map(allowedName).join('/')]));
    const taken = new Set(names.filter((name) => stored.get(name) === name));

    for (const [name, path] of stored) {
        if (path === name) {
            continue;
        }

        const extensionAt = /\.[^./]*$/.exec(path)?.index ?? path.length;
        let free = path;

        for (let count = 2; taken.has(free); count++) {
            free = `${path.slice(0, extensionAt)}-${count}${path.slice(extensionAt)}`;
        }

        taken.add(free);
        stored.set(name, free);
    }

    return stored;
}

// The path from the folder of the file `from` to the file `to`.
function relativePath(from: string, to: string): string {
    const folders = from.split('/').slice(0, -1);
    const target = to.split('/');
    let shared = 0;

    while (shared < folders.length && shared < target.length - 1 && folders[shared] === target[shared]) {
        shared++;
    }

    return [...folders.slice(shared).map(() => '..'), ...target.slice(shared)].join('/');
}

// What `&uuml;` and the like in an attribute's value stand for. Read as an attribute: in text, `&param=2` would become
// `¶m=2`.
function decodeEntities(value: string): string {
    if (!value.includes('&')) {
        return value;
    }

    const page = new DOMParser().parseFromString(`<a title="${value.replaceAll('"', '&quot;')}"></a>`, 'text/html');

    return page.querySelector('a')!.title;
}

// Parts of a page whose content is no HTML, and a start tag.
const RAW_ELEMENT = /(<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)\s*>)/i;
const START_TAG = /<[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi;
// Every attribute is matched, so that one written in another's value is not taken for one.
const ATTRIBUTE = /([^\s"'<>/=]+)(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/g;
const URL_ATTRIBUTE = /^(href|src|poster|xlink:href|action|formaction|data|data-src)$/i;
const SRCSET_ATTRIBUTE = /^(srcset|imagesrcset|data-srcset)$/i;

/**
 * The HTML or CSS `text` of the import's file `from` with each reference to a renamed file leading to its new path.
 * `stored` is the import's `storedNames`. Links between pages count too. Only these references change: the rest of the
 * text stays as it is, unlike with `replacePageReferences`, which serializes the page again. What a script refers to is
 * not changed.
 */
export function renameReferences(text: string, from: string, stored: ReadonlyMap<string, string>): string {
    const root = zipRoot([...stored.keys()]);
    const storedFrom = stored.get(from) ?? from;
    // The renamed files by their old path; a page may write "ü" in another Unicode form than the ZIP.
    const renamed = new Map([...stored].filter(([name, path]) => name !== path).map(([name, path]) => [name.normalize('NFC'), path]));

    function rename(reference: string): string | undefined {
        const trimmed = reference.trim();
        // `/img/a.png` starts at the import's top level; `//host` is another server.
        const isAbsolute = /^\/[^/]/.test(trimmed);
        const file = isAbsolute ? resolveDesignPath(`${root}page`, trimmed.slice(1), '') : resolveDesignPath(from, trimmed, '');
        const path = file && renamed.get(file.path.normalize('NFC'));

        if (!path) {
            return undefined;
        }

        // The root is one folder, renamed with its files.
        const target = isAbsolute ? `/${root ? path.slice(path.indexOf('/') + 1) : path}` : relativePath(storedFrom, path);

        return target + (/[?#].*$/s.exec(trimmed)?.[0] ?? '');
    }

    function renameAttribute(attribute: string, name: string, equals: string, raw: string): string {
        const quote = /^["']/.exec(raw)?.[0] ?? '';
        const value = decodeEntities(quote ? raw.slice(1, -1) : raw);
        let changed: string;

        if (URL_ATTRIBUTE.test(name)) {
            changed = rename(value) ?? value;
        } else if (SRCSET_ATTRIBUTE.test(name)) {
            changed = replaceSrcsetReferences(value, rename);
        } else if (/^style$/i.test(name)) {
            changed = replaceStylesheetReferences(value, rename);
        } else {
            return attribute;
        }

        if (changed === value) {
            return attribute;
        }

        const escaped = changed.replaceAll('&', '&amp;').replaceAll(quote || '"', quote === '\'' ? '&#39;' : '&quot;');

        return `${name}${equals}${quote}${escaped}${quote}`;
    }

    const renameTags = (html: string) => html.replace(START_TAG, (tag) => tag.replace(ATTRIBUTE, renameAttribute));

    if (/\.css$/i.test(from)) {
        return replaceStylesheetReferences(text, rename);
    }

    return text.split(RAW_ELEMENT).map((part, index) => {
        // `split` puts what the pattern captured at the odd places.
        if (index % 2 === 0) {
            return renameTags(part);
        }

        const contentAt = part.indexOf('>') + 1;
        const content = part.slice(contentAt);

        return renameTags(part.slice(0, contentAt)) + (/^<style/i.test(part) ? replaceStylesheetReferences(content, rename) : content);
    }).join('');
}
