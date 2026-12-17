import {
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    EventEmitter,
    Input,
    Output,
    ViewChild,
    ViewEncapsulation,
} from '@angular/core';
import { cancelEvent } from '@gentics/common';
import { BaseComponent } from '../base-component/base.component';

/**
 * A very minimalistic container component, to have a consistent form-element design.
 * Used as a container element of form-controls, to have
 * styling and layout to be consistent across all form elements.
 */
@Component({
    selector: 'gtx-form-element-container',
    templateUrl: './form-element-container.component.html',
    styleUrls: ['./form-element-container.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    encapsulation: ViewEncapsulation.None,
    standalone: false,
})
export class FormElementContainerComponent extends BaseComponent {
    /**
     * If the content should be displayed as readonly.
     * Only affects the styling.
     */
    @Input({ transform: booleanAttribute })
    public readonly = false;

    /**
     * If the element is currently the active element.
     * Only affects styling.
     */
    @Input({ transform: booleanAttribute })
    public active = false;

    /**
     * If the box should be focusable.
     * Allows the user to focus the container with the keyboard.
     */
    @Input({ transform: booleanAttribute })
    public focusable = false;

    /**
     * If focusable, if the user should be able to click the container
     * with the keyboard.
     */
    @Input({ transform: booleanAttribute })
    public clickable = false;

    /**
     * Event for when the box is clicked (or with keyboard if focusable).
     */
    @Output()
    public boxClick = new EventEmitter<void>();

    /**
     * Event for when the box has been blurred/lost the focus.
     * May be used to mark the element as touched.
     */
    @Output()
    // eslint-disable-next-line @angular-eslint/no-output-native
    public blur = new EventEmitter<void>();

    /**
     * Event for when the box has been focused.
     */
    @Output()
    // eslint-disable-next-line @angular-eslint/no-output-native
    public focus = new EventEmitter<void>();

    @ViewChild('boxWrapper', { static: true })
    protected boxWrapper: ElementRef<HTMLElement>;

    /**
     * Focuses the box, if it is focusable.
     * Allows content (i.E. dropdowns rendered outside of the box) to give the focus back to the element.
     */
    public focusBox(): void {
        this.boxWrapper.nativeElement.focus();
    }

    public handleKeyPress(event: KeyboardEvent): void {
        if (this.disabled || this.readonly || !this.clickable) {
            return;
        }

        if (event.code === 'Space' || event.code === 'Enter') {
            cancelEvent(event);
            this.boxClick.emit();
        }
    }

    public handleClick(): void {
        this.boxClick.emit();
    }

    public handleFocus(event: Event): void {
        cancelEvent(event);
        this.focus.emit();
    }

    public handleBlur(event: Event): void {
        cancelEvent(event);
        this.blur.emit();
    }
}
