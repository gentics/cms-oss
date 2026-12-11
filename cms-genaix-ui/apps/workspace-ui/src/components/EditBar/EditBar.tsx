import type { Editor } from '@tiptap/core';
import { CheckIcon, XIcon } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@shared/components/ui/button';

import { InlineEditorToolbar } from '@/components/InlineEditor/InlineEditorToolbar';
import { RefusalNote } from '@/components/RefusalNote/RefusalNote';
import type { RefusalReason } from '@/helper/cmsEditable/cmsEditable';
import type { ElementBox } from '@/hooks/usePreviewElements';

import styles from './EditBar.module.css';

// How much room the bar needs above the box (its height and gap) as long as it is one row; with less it sits below.
const EDIT_BAR_ROOM = 44;
// The gap between the bar and the box (`.editBar`'s transform), and the least between the bar and the page's right edge.
const EDIT_BAR_GAP = 6;
const EDIT_BAR_INSET = 8;

export interface EditBarProps {
    /** The box the bar sits above (or below, at the page's top edge), e.g. the edited element. */
    box: ElementBox;
    /** The bar's name, e.g. "Paragraph · Text". */
    label: string;
    /** The inline editor, for its formatting buttons; `null` for plain text. */
    editor: Editor | null;
    /** The number of characters written. */
    count: number;
    /** Why the last Apply could not be saved; `null` for none. */
    refusal: RefusalReason | null;
    canApply: boolean;
    onCancel: () => void;
    onApply: () => void;
}

/**
 * The bar of the editing in place (final_draft.html "fmt"): above the edited element, below it at the page's top edge
 * (where its height, measured, since it wraps in a narrow column, would not fit above it); moved left as far as it would
 * otherwise stick out of the page on the right,
 * with the formatting buttons, the character count, why a save was refused, Cancel and Apply.
 */
export function EditBar({ box, label, editor, count, refusal, canApply, onCancel, onApply }: EditBarProps) {
    const { t } = useTranslation();
    const barRef = useRef<HTMLDivElement>(null);
    // The bar's height, and the furthest left it may start so its right edge stays in the page (none before measuring).
    const [measured, setMeasured] = useState<{ height: number; maxLeft: number | null }>({ height: 0, maxLeft: null });
    const isBelow = box.top < Math.max(EDIT_BAR_ROOM, measured.height + EDIT_BAR_GAP);
    const left = measured.maxLeft === null ? box.left : Math.min(box.left, measured.maxLeft);

    // Measured again when it may wrap differently: other text, a refusal, or a box of another width (the column's
    // width changed).
    useLayoutEffect(() => {
        const bar = barRef.current;
        const page = bar?.offsetParent;

        setMeasured({
            height: bar?.offsetHeight ?? 0,
            maxLeft: bar && page ? Math.max(0, page.clientWidth - bar.offsetWidth - EDIT_BAR_INSET) : null,
        });
    }, [box.width, count, refusal, editor]);

    return (
        <div
            ref={barRef}
            className={`${styles.editBar} ${isBelow ? styles.editBarBelow : ''}`}
            style={{ top: isBelow ? box.top + box.height : box.top, left }}
            role="toolbar"
            aria-label={label}
        >
            {editor && <InlineEditorToolbar editor={editor} />}
            <span className={styles.editCount}>{t('preview.edit.characters', { count })}</span>
            {refusal && <RefusalNote reason={refusal} />}
            <Button variant="ghost" size="sm" onClick={onCancel}>
                <XIcon size={14} />
                {t('preview.edit.cancel')}
            </Button>
            <Button variant="primary" size="sm" disabled={!canApply} onClick={onApply}>
                <CheckIcon size={14} />
                {t('preview.edit.apply')}
            </Button>
        </div>
    );
}
