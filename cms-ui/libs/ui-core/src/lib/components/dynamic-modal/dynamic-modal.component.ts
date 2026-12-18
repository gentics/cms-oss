import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    ComponentRef,
    ElementRef,
    HostListener,
    OnDestroy,
    Type,
    ViewChild,
    ViewContainerRef,
} from '@angular/core';
import { ModalClosingReason } from '@gentics/cms-integration-api-models';
import { DEFAULT_MODAL_OPTIONS, IModalDialog, IModalOptions } from '../../common';

/** Selector for all elements which can receive keyboard focus via tabbing. */
const FOCUSABLE_SELECTOR = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    '[tabindex]:not([tabindex="-1"])',
    '[contenteditable]:not([contenteditable="false"])',
].join(', ');

/**
 * Stack of all currently opened modals, the last entry is the top-most one.
 * Only the top-most modal handles keyboard interactions (focus-trap, escape).
 */
const OPEN_MODAL_STACK: DynamicModal[] = [];

/**
 * This is an internal component which is responsible for creating the modal dialog window and overlay.
 */
@Component({
    selector: 'gtx-dynamic-modal',
    templateUrl: './dynamic-modal.component.html',
    styleUrls: ['./dynamic-modal.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class DynamicModal implements OnDestroy {

    @ViewChild('portal', { read: ViewContainerRef, static: true })
    portal: ViewContainerRef;

    @ViewChild('dialog', { static: true })
    dialog: ElementRef<HTMLElement>;

    dismissFn: (reason?: ModalClosingReason) => any;

    visible = false;
    options: IModalOptions = DEFAULT_MODAL_OPTIONS;

    private cmpRef: ComponentRef<IModalDialog>;
    private openTimer: any;

    /** The element which had the focus before this modal was opened, to restore it once closed. */
    private previouslyFocused: HTMLElement | null = null;

    constructor(
        private changeDetector: ChangeDetectorRef,
        private element: ElementRef<HTMLElement>,
    ) { }

    ngOnDestroy(): void {
        clearTimeout(this.openTimer);
        if (this.cmpRef && this.cmpRef.destroy) {
            this.cmpRef.destroy();
        }

        const wasTopMost = this.isTopMost();
        const index = OPEN_MODAL_STACK.indexOf(this);
        if (index !== -1) {
            OPEN_MODAL_STACK.splice(index, 1);
        }
        if (wasTopMost) {
            this.restoreFocus();
        }
        this.previouslyFocused = null;
    }

    setOptions(options: IModalOptions): void {
        this.options = Object.assign({}, DEFAULT_MODAL_OPTIONS, options);
    }

    /**
     * Inject the component which will appear within the modal.
     */
    injectContent(component: Type<IModalDialog>): ComponentRef<IModalDialog> {
        this.cmpRef = this.portal.createComponent(component);
        return this.cmpRef;
    }

    /**
     * Display the modal
     */
    open(): void {
        clearTimeout(this.openTimer);

        const active = document.activeElement;
        this.previouslyFocused = active instanceof HTMLElement && active !== document.body ? active : null;
        if (!OPEN_MODAL_STACK.includes(this)) {
            OPEN_MODAL_STACK.push(this);
        }

        this.openTimer = setTimeout(() => {
            this.visible = true;
            // Render immediately, as the dialog has to be visible to be able to receive the focus.
            this.changeDetector.detectChanges();
            this.moveFocusIntoDialog();
        }, 50);
    }

    /**
     * Programatically force the modal to close and resolve with the value passed.
     */
    forceClose(val?: any): void {
        this.cmpRef.instance.closeFn(val);
    }

    /**
     * Close the modal and call the cancelFn of the embedded component.
     */
    cancel(reason: ModalClosingReason): void {
        clearTimeout(this.openTimer);
        this.visible = false;
        this.cmpRef.instance.cancelFn(null, reason);
        this.cmpRef.destroy();
    }

    overlayClick(): void {
        if (this.options.closeOnOverlayClick) {
            this.cancel(ModalClosingReason.OVERLAY_CLICK);
        }
    }

    @HostListener('document:keydown', ['$event'])
    keyHandler(e: KeyboardEvent): void {
        // Only the top-most modal may react to keyboard events, otherwise
        // all stacked modals would e.g. be closed at once on escape.
        if (!this.isTopMost()) {
            return;
        }

        if ((e.key === 'Escape' || e.which === 27) && this.options.closeOnEscape) {
            this.cancel(ModalClosingReason.ESCAPE);
            return;
        }

        if (e.key === 'Tab') {
            this.trapTabFocus(e);
        }
    }

    private isTopMost(): boolean {
        return OPEN_MODAL_STACK.length > 0 && OPEN_MODAL_STACK[OPEN_MODAL_STACK.length - 1] === this;
    }

    /**
     * Moves the focus into the dialog, unless the content already took care of it.
     * Prefers elements marked with `autofocus`, otherwise focuses the dialog container itself,
     * to not accidentally trigger an action (e.g. a "Delete" button) via keyboard.
     */
    private moveFocusIntoDialog(): void {
        const dialogEl = this.dialog?.nativeElement;
        if (!dialogEl || !this.isTopMost() || dialogEl.contains(document.activeElement)) {
            return;
        }

        const autofocusTarget = this.findAutofocusTarget(dialogEl);
        (autofocusTarget ?? dialogEl).focus({ preventScroll: autofocusTarget == null });
    }

    private findAutofocusTarget(container: HTMLElement): HTMLElement | null {
        const candidates = Array.from(container.querySelectorAll<HTMLElement>('[autofocus]'));
        for (const candidate of candidates) {
            if (candidate.matches(FOCUSABLE_SELECTOR) && this.isVisible(candidate)) {
                return candidate;
            }
            const nested = this.getFocusableElements(candidate)[0];
            if (nested) {
                return nested;
            }
        }
        return null;
    }

    /**
     * Keeps the focus inside of the dialog when tabbing through it.
     * Focus which is outside of the dialog (e.g. in a dropdown which is rendered in the overlay-host)
     * is left alone, as these are usually part of the modal interaction.
     */
    private trapTabFocus(e: KeyboardEvent): void {
        const dialogEl = this.dialog?.nativeElement;
        const active = document.activeElement;
        if (!dialogEl) {
            return;
        }

        // Focus somehow ended up behind the modal - pull it back in.
        if (active == null || active === document.body || this.isBehindModal(active)) {
            e.preventDefault();
            this.moveFocusIntoDialog();
            return;
        }

        if (!dialogEl.contains(active)) {
            return;
        }

        const focusable = this.getFocusableElements(dialogEl);
        if (focusable.length === 0) {
            e.preventDefault();
            dialogEl.focus();
            return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];

        if (e.shiftKey && (active === first || active === dialogEl)) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
        }
    }

    /**
     * If the element is not part of this modal and is placed before it in the document.
     * Elements after this modal (overlays such as dropdowns, or other modals) are not considered behind it.
     */
    private isBehindModal(el: Element): boolean {
        const host = this.element.nativeElement;
        if (host.contains(el)) {
            return false;
        }
        // eslint-disable-next-line no-bitwise
        return (host.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    }

    private getFocusableElements(container: HTMLElement): HTMLElement[] {
        return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
            .filter((el) => this.isVisible(el));
    }

    private isVisible(el: HTMLElement): boolean {
        return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    }

    /**
     * Gives the focus back to the element which had it before the modal was opened,
     * unless the user/application already moved the focus somewhere else meanwhile.
     */
    private restoreFocus(): void {
        const target = this.previouslyFocused;
        if (!target || !target.isConnected) {
            return;
        }

        const active = document.activeElement;
        const host = this.element.nativeElement;
        const focusIsLost = active == null || active === document.body || host.contains(active);
        if (!focusIsLost) {
            return;
        }

        target.focus({ preventScroll: true });
    }
}
