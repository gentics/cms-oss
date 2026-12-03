import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { I18nString } from '@gentics/cms-models';
import { ElementValidationState } from '../../models';

interface ValidationEntry {
    severity: 'violation' | 'warning';
    message: string;
    settingLabel: I18nString | null;
}

/**
 * Displays an indicator icon for the validation state of an element.
 * Clicking the indicator opens a dropdown, which lists all violations and warnings of the element.
 */
@Component({
    selector: 'gtx-form-element-validation-indicator',
    templateUrl: './form-element-validation-indicator.component.html',
    styleUrls: ['./form-element-validation-indicator.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: false,
})
export class FormElementValidationIndicatorComponent {

    /** The validation state of the element */
    public readonly validation = input<ElementValidationState | null | undefined>(null);

    public readonly entries = computed<ValidationEntry[]>(() => {
        const state = this.validation();
        if (state == null) {
            return [];
        }

        const violations: ValidationEntry[] = ('violations' in state ? state.violations : []).map((violation): ValidationEntry => ({
            severity: 'violation',
            message: violation.message,
            settingLabel: 'settingLabel' in violation ? violation.settingLabel : null,
        }));
        const warnings: ValidationEntry[] = (state.warnings || []).map((warning): ValidationEntry => ({
            severity: 'warning',
            message: warning.message,
            settingLabel: null,
        }));

        return [...violations, ...warnings];
    });

    /** If the element has at least one violation. Violations take precedence over warnings for the indicator. */
    public readonly hasViolations = computed(() => this.entries().some((entry) => entry.severity === 'violation'));
}
