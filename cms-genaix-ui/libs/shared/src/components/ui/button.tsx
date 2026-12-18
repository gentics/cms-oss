import { Button as ButtonPrimitive } from '@base-ui/react/button';
import { cva, type VariantProps } from 'class-variance-authority';

import { cn } from './utils';

// design.md §12 "Buttons", §7 sizes, §8 pressed and disabled states, §10 "Drücken". `no-underline`:
// a link rendered in the look of a button (`render={<a />}`, `nativeButton={false}`).
const buttonVariants = cva(
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-6 rounded-lg border border-transparent text-base leading-normal font-medium whitespace-nowrap no-underline transition-[color,background-color,border-color,opacity,scale] select-none not-data-disabled:active:scale-(--press-scale) data-disabled:cursor-not-allowed data-disabled:opacity-42 [&_svg]:pointer-events-none',
    {
        variants: {
            variant: {
                primary: 'border-akzent bg-akzent text-white not-data-disabled:hover:border-azure not-data-disabled:hover:bg-azure',
                secondary: 'border-line2 bg-surface text-ink not-data-disabled:hover:border-azure not-data-disabled:hover:bg-azure/6 not-data-disabled:active:bg-azure/14',
                ghost: 'text-ink not-data-disabled:hover:bg-azure/10 not-data-disabled:active:bg-azure/14 aria-pressed:bg-azure/14',
                danger: 'border-err/30 bg-surface text-err not-data-disabled:hover:border-err not-data-disabled:hover:bg-errbg',
                'ghost-danger': 'text-slate not-data-disabled:hover:bg-errbg not-data-disabled:hover:text-err',
                solid: 'bg-solid text-white',
                // Meta text that opens more (design.md §5.1 `--fg-muted`, 400), e.g. the sources of an answer.
                quiet: 'font-normal text-muted not-data-disabled:hover:text-slate aria-expanded:text-slate',
                // A heading that folds its content in and out: no fill, the text turns blue on hover (design.md §2, §4.1).
                disclosure: 'text-ink not-data-disabled:hover:text-azure',
                // A tile that starts something new in a grid of cards (design.md §12 "Bildraster", upload tile): dashed
                // `--border-strong` on `--bg-subtle`, content stacked and centred; it fills its grid cell.
                tile: 'flex-col gap-8 rounded-2xl border-dashed border-line2 bg-tint font-normal whitespace-normal text-ink not-data-disabled:hover:border-azure',
                // A row of a list in a panel that opens or selects what it names (the Design Studio's tag types, its
                // mockup's `.tree .lrow`): full width, its content from the left, no fill until hovered (`--bg-subtle`).
                row: 'w-full justify-start font-normal text-ink not-data-disabled:hover:bg-tint',
            },
            size: {
                default: 'px-12 py-8',
                sm: 'rounded-md px-10 py-4 text-sm',
                icon: 'size-28 rounded-md p-0',
                'icon-xs': 'size-18 rounded-xs p-0',
                'icon-lg': 'size-34 rounded-lg p-0',
                'icon-xl': 'size-72 rounded-full p-0',
                brand: 'gap-9 py-4 pr-8 pl-4',
                // Inline with text, no padding of its own (meta text, `--font-size-xs`).
                text: 'gap-4 rounded-xs p-0 text-xs',
                // The mockup's list row: at least 36 px high.
                row: 'min-h-36 rounded-md py-8 pr-8 pl-6',
            },
        },
        defaultVariants: {
            variant: 'secondary',
            size: 'default',
        },
    },
);

type ButtonProps = ButtonPrimitive.Props & VariantProps<typeof buttonVariants>;

/** Button in the variants of design.md §12. Icon-only buttons need an `aria-label`. */
function Button({ className, variant = 'secondary', size = 'default', ...props }: ButtonProps) {
    return (
        <ButtonPrimitive
            data-slot="button"
            data-variant={variant}
            data-size={size}
            className={cn(buttonVariants({ variant, size }), className)}
            {...props}
        />
    );
}

export { Button };
export type { ButtonProps };
