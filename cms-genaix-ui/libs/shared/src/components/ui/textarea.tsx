import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';

import { cn } from './utils';

// `fill`: the field is the panel's whole content, e.g. a guideline's text in the right column, so it takes
// the free height of its flex container, keeps it (no resize handle), and is outlined like the panel's
// other lines (`--border-subtle`) instead of a field's border.
const textareaVariants = cva(
    'block min-h-72 w-full min-w-0 rounded-md border bg-surface px-8 py-6 text-base leading-normal text-ink transition-colors outline-none placeholder:text-muted',
    {
        variants: {
            variant: {
                default: 'resize-y border-line-field',
                fill: 'flex-1 resize-none border-line',
            },
        },
        defaultVariants: {
            variant: 'default',
        },
    },
);

type TextareaProps = ComponentProps<'textarea'> & VariantProps<typeof textareaVariants>;

/**
 * Multi-line text field in the look of `Input` (design.md §12 "Eingabefelder": `--bg-surface`,
 * `--border-field`, `--corner-md`, focus as a text field; "Textarea vertikal skalierbar"). Needs a
 * visible `Label` above it (§4.2). Variant `fill` fills a flex container instead (`textareaVariants`).
 */
function Textarea({ className, variant = 'default', ...props }: TextareaProps) {
    return (
        <textarea
            data-slot="textarea"
            data-variant={variant}
            className={cn(
                textareaVariants({ variant }),
                'focus-visible:border-azure focus-visible:shadow-[0_0_0_3px_rgba(var(--interactive-rgb),.16)]',
                'aria-invalid:border-err/55 aria-invalid:bg-errbg',
                'disabled:cursor-not-allowed disabled:opacity-42',
                className,
            )}
            {...props}
        />
    );
}

export { Textarea };
