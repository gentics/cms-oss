/**
 * Values a CSS Module must take from the tokens in libs/shared/src/index.css instead (design.md §1 "Nur Tokens",
 * §5 and §14 for the weights). `0ms` / `0s` stay allowed, for `prefers-reduced-motion` (§10).
 */
const rules: { name: string; pattern: RegExp }[] = [
    { name: 'hex colour (use a colour token)', pattern: /#[\da-f]{3,8}\b/gi },
    { name: 'literal rgb()/hsl() (use rgba(var(--…-rgb), a))', pattern: /\b(?:rgba?|hsla?)\(\s*[\d.]/gi },
    { name: 'duration (use --duration-state, --duration-popover or --duration-card)', pattern: /(?<![\w.-])(?!0+m?s\b)\d*\.?\d+m?s\b/g },
    { name: 'cubic-bezier() (use --easing)', pattern: /cubic-bezier\(/g },
    { name: 'font weight above 500 (design.md §5: only 400 and 500)', pattern: /font-weight:\s*(?:[6-9]00|bold|bolder)\b/g },
];

/** Every rule broken in `css`, as `line: rule (match)`. Comments are ignored. */
export function findViolations(css: string): string[] {
    const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));

    return withoutComments.split('\n').flatMap((line, index) => rules.flatMap(({ name, pattern }) =>
        [...line.matchAll(pattern)].map((match) => `${index + 1}: ${name} (${match[0]})`)));
}
