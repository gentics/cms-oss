import {
    Component,
    EventEmitter,
    Input,
    NO_ERRORS_SCHEMA,
    Output,
    provideZoneChangeDetection,
    ViewEncapsulation,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ChipCondition, ChipEnum, ChipSource, ConditionChipValue } from '../../common';
import { GenticsUICoreModule } from '../../ui-core.module';

const SOURCES: ChipSource[] = [
    { id: 'company', label: 'Company' },
    { id: 'phone', label: 'Phone' },
];

const CONDITIONS: ChipCondition[] = [
    { id: 'equals', label: 'equals', valueType: 'string' },
    { id: 'matches', label: 'matches', valueType: 'string' },
    { id: 'visible', label: 'visible', valueType: 'boolean' },
    { id: 'biggerThan', label: 'bigger than', valueType: 'number' },
    { id: 'includedIn', label: 'one of', valueType: 'string', multipleValues: true },
    { id: 'numbersIn', label: 'one of numbers', valueType: 'number', multipleValues: true },
    { id: 'type', label: 'type', valueType: 'enum' },
    { id: 'types', label: 'types', valueType: 'enum', multipleValues: true },
    { id: 'empty', label: 'is empty' },
];

const ENUMS: ChipEnum[] = [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
];

const SPY_VALUE_CHANGE = '@valueChangeSpy';
const SPY_REMOVE = '@removeSpy';

const QUERY_CHIP = 'gtx-condition-chip';
const QUERY_REMOVE = 'gtx-condition-chip [data-action="remove"]';
const QUERY_SOURCE_TRIGGER = 'gtx-condition-chip [data-action="select-source"]';
const QUERY_CONDITION_TRIGGER = 'gtx-condition-chip [data-action="select-condition"]';
const QUERY_VALUE_TRIGGER = 'gtx-condition-chip [data-action="select-value"]';
const QUERY_VALUE_INPUT = 'gtx-condition-chip .chip-value input.chip-value-input';
const QUERY_VALUE_CHECKBOX = 'gtx-condition-chip .chip-value gtx-checkbox';
const QUERY_VALUE_ENTRY = 'gtx-condition-chip .chip-value-entry';

/** Options of the currently open dropdown, which is rendered in the overlay host. */
function option(id: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`gtx-dropdown-content-wrapper gtx-dropdown-item[data-id="${id}"]`);
}

function closeOpenDropdown(): void {
    cy.get('gtx-scroll-mask').click({ force: true });
    cy.get('gtx-dropdown-content-wrapper').should('not.exist');
}

/**
 * Host which behaves like a regular parent component: It always applies the emitted value,
 * so `pure` and non-`pure` chips have to behave identically from the users point of view.
 * Removing the chip is handled by the host as well, by clearing the value.
 */
@Component({
    template: `
        <gtx-condition-chip
            [sources]="sources"
            [conditions]="conditions"
            [enumList]="enumList"
            [pure]="pure"
            [disabled]="disabled"
            [value]="value"
            (valueChange)="handleChange($event)"
            (remove)="handleRemove()"
        />
        <gtx-overlay-host />
    `,
    styleUrl: '../../../styles/core.scss',
    encapsulation: ViewEncapsulation.None,
    standalone: false,
})
class TestComponent {
    @Input()
    public sources: ChipSource[] = SOURCES;

    @Input()
    public conditions: ChipCondition[] = CONDITIONS;

    @Input()
    public enumList: ChipEnum[] = ENUMS;

    @Input()
    public pure = false;

    @Input()
    public disabled = false;

    @Input()
    public value: ConditionChipValue | null = null;

    @Output()
    public valueChange = new EventEmitter<ConditionChipValue | null>();

    @Output()
    public remove = new EventEmitter<void>();

    public handleChange(value: ConditionChipValue | null): void {
        this.value = value;
        this.valueChange.emit(value);
    }

    public handleRemove(): void {
        this.value = null;
        this.remove.emit();
    }
}

@Component({
    template: `
        <gtx-condition-chip
            [sources]="sources"
            [conditions]="conditions"
            [formControl]="control"
        />
        <gtx-overlay-host />
    `,
    styleUrl: '../../../styles/core.scss',
    encapsulation: ViewEncapsulation.None,
    standalone: false,
})
class FormControlTestComponent {
    public sources = SOURCES;
    public conditions = CONDITIONS;
    public control = new FormControl<ConditionChipValue | null>(null);
}

describe('ConditionChipComponent', () => {

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [
                FormsModule,
                ReactiveFormsModule,
                GenticsUICoreModule.forRoot(),
            ],
            providers: [
                provideZoneChangeDetection(),
            ],
            declarations: [TestComponent, FormControlTestComponent],
            schemas: [NO_ERRORS_SCHEMA],
        });
    });

    function mount(properties: Partial<TestComponent>): void {
        cy.mount(TestComponent, {
            autoSpyOutputs: true,
            componentProperties: properties,
        });
    }

    for (const pure of [false, true]) {
        describe(pure ? 'pure' : 'not pure', () => {

            describe('editing a chip', () => {
                it('types a string value', () => {
                    mount({ pure, value: { source: 'company', condition: 'equals', value: '' } });

                    cy.get(QUERY_VALUE_INPUT).type('yes');

                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'equals',
                        value: 'yes',
                    });
                    cy.get(QUERY_VALUE_INPUT).should('have.value', 'yes');
                });

                it('types a number value, and emits null when cleared', () => {
                    mount({ pure, value: { source: 'company', condition: 'biggerThan', value: null } });

                    cy.get(QUERY_VALUE_INPUT)
                        .should('have.attr', 'type', 'number')
                        .type('42');
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'biggerThan',
                        value: 42,
                    });

                    cy.get(QUERY_VALUE_INPUT).clear();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'biggerThan',
                        value: null,
                    });
                });

                it('changes the source and keeps condition and value', () => {
                    mount({ pure, value: { source: 'company', condition: 'visible', value: false } });

                    cy.get(QUERY_SOURCE_TRIGGER).click();
                    option('phone').click();

                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'phone',
                        condition: 'visible',
                        value: false,
                    });
                    cy.get(QUERY_SOURCE_TRIGGER).should('contain.text', 'Phone');
                });

                it('keeps the value when switching to a condition with the same value type', () => {
                    mount({ pure, value: { source: 'company', condition: 'equals', value: 'yes' } });

                    cy.get(QUERY_CONDITION_TRIGGER).click();
                    option('matches').click();

                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'matches',
                        value: 'yes',
                    });
                    cy.get(QUERY_VALUE_INPUT).should('have.value', 'yes');
                });

                it('resets the value when switching to a condition with another value type', () => {
                    mount({ pure, value: { source: 'company', condition: 'equals', value: 'yes' } });

                    cy.get(QUERY_CONDITION_TRIGGER).click();
                    option('visible').click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'visible',
                        value: true,
                    });
                    cy.get(QUERY_VALUE_CHECKBOX).should('exist');
                    cy.get(QUERY_VALUE_INPUT).should('not.exist');

                    cy.get(QUERY_CONDITION_TRIGGER).click();
                    option('empty').click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'empty',
                    });
                    cy.get('gtx-condition-chip .chip-value').should('not.exist');
                });

                it('toggles a boolean value', () => {
                    mount({ pure, value: { source: 'company', condition: 'visible', value: true } });

                    cy.get(`${QUERY_VALUE_CHECKBOX} label`).click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'visible',
                        value: false,
                    });

                    cy.get(`${QUERY_VALUE_CHECKBOX} label`).click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'visible',
                        value: true,
                    });
                });

                it('selects a single enum value', () => {
                    mount({ pure, value: { source: 'company', condition: 'type', value: null } });

                    cy.get(QUERY_VALUE_TRIGGER).should('contain.text', 'Value').click();
                    option('b').click();

                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'type',
                        value: 'b',
                    });
                    cy.get(QUERY_VALUE_TRIGGER).should('contain.text', 'Beta');
                });

                it('toggles multiple enum values while the dropdown stays open', () => {
                    mount({ pure, value: { source: 'company', condition: 'types', value: [] } });

                    cy.get(QUERY_VALUE_TRIGGER).click();
                    option('a').click();
                    option('b').click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'types',
                        value: ['a', 'b'],
                    });

                    option('a').click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'types',
                        value: ['b'],
                    });

                    closeOpenDropdown();
                    cy.get(QUERY_VALUE_TRIGGER).should('contain.text', 'Beta');
                });

                it('adds and removes string list entries', () => {
                    mount({ pure, value: { source: 'company', condition: 'includedIn', value: [] } });

                    cy.get(QUERY_VALUE_INPUT).type('a{enter}');
                    cy.get(QUERY_VALUE_INPUT).type(' b {enter}');
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'includedIn',
                        value: ['a', 'b'],
                    });
                    cy.get(QUERY_VALUE_ENTRY).should('have.length', 2);
                    cy.get(QUERY_VALUE_INPUT).should('have.value', '');

                    // Duplicates and empty entries are ignored and discarded
                    cy.get(QUERY_VALUE_INPUT).type('a{enter}');
                    cy.get(QUERY_VALUE_INPUT).should('have.value', '');
                    cy.get(QUERY_VALUE_INPUT).type('   {enter}');
                    cy.get(QUERY_VALUE_INPUT).should('have.value', '');
                    cy.get(QUERY_VALUE_ENTRY).should('have.length', 2);

                    // Remove via the button of the entry
                    cy.get(QUERY_VALUE_ENTRY).first().find('[data-action="remove-entry"]').click();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'includedIn',
                        value: ['b'],
                    });

                    // Remove the last entry with backspace in the empty input
                    cy.get(QUERY_VALUE_INPUT).type('{backspace}');
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'includedIn',
                        value: [],
                    });
                    cy.get(QUERY_VALUE_ENTRY).should('not.exist');
                });

                it('adds number list entries and ignores invalid numbers', () => {
                    mount({ pure, value: { source: 'company', condition: 'numbersIn', value: [1] } });

                    cy.get(QUERY_VALUE_INPUT).type('2{enter}');
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'numbersIn',
                        value: [1, 2],
                    });
                    cy.get(QUERY_VALUE_ENTRY).should('have.length', 2);
                });

                it('commits a pending list entry when leaving the input', () => {
                    mount({ pure, value: { source: 'company', condition: 'includedIn', value: [] } });

                    cy.get(QUERY_VALUE_INPUT).type('pending');
                    cy.get(QUERY_VALUE_INPUT).blur();
                    cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                        source: 'company',
                        condition: 'includedIn',
                        value: ['pending'],
                    });
                });

                it('requests the removal without changing the value itself', () => {
                    mount({ pure, value: { source: 'company', condition: 'equals', value: 'yes' } });

                    cy.get(QUERY_REMOVE).click();

                    cy.get(SPY_REMOVE).should('have.been.calledOnce');
                    cy.get(SPY_VALUE_CHANGE).should('not.have.been.called');
                    // The host cleared the value, so the chip is not rendered anymore
                    cy.get(QUERY_CHIP).should('not.be.visible');
                    cy.get(QUERY_REMOVE).should('not.exist');
                });
            });
        });
    }

    describe('displaying values', () => {
        it('renders only the chip, and nothing without a value', () => {
            mount({ value: null });

            cy.get(QUERY_CHIP).should('not.be.visible');
            cy.get(`${QUERY_CHIP} *`).should('not.exist');
        });

        it('renders the source, condition and value of the chip', () => {
            mount({ value: { source: 'phone', condition: 'equals', value: 'yes' } });

            cy.get(QUERY_CHIP).should('be.visible').and('have.attr', 'data-source', 'phone');
            cy.get(QUERY_SOURCE_TRIGGER).should('contain.text', 'Phone');
            cy.get(QUERY_CONDITION_TRIGGER).should('contain.text', 'equals');
            cy.get(QUERY_VALUE_INPUT).should('have.value', 'yes');
            cy.get(`${QUERY_CHIP} label, ${QUERY_CHIP} gtx-form-element-container`).should('not.exist');
        });

        it('does not render a value control for conditions without a value type', () => {
            mount({ value: { source: 'company', condition: 'empty' } });

            cy.get(QUERY_CONDITION_TRIGGER).should('contain.text', 'is empty');
            cy.get('gtx-condition-chip .chip-value').should('not.exist');
        });

        it('displays the labels of the selected enum values, and unknown ids as-is', () => {
            mount({ value: { source: 'company', condition: 'types', value: ['b', 'a', 'unknown'] } });

            cy.get(QUERY_VALUE_TRIGGER).should('contain.text', 'Beta, Alpha, unknown');
        });

        it('marks the chip as invalid when the source is unknown', () => {
            mount({ value: { source: 'removed-control', condition: 'equals', value: '' } });

            cy.get(QUERY_CHIP).should('have.class', 'chip-invalid');
            cy.get(QUERY_SOURCE_TRIGGER).should('contain.text', 'removed-control');
        });

        it('updates when the value is changed from the outside', () => {
            cy.mount(TestComponent, {
                componentProperties: {
                    value: { source: 'company', condition: 'equals', value: 'yes' },
                },
            }).then(({ fixture }) => {
                cy.get(QUERY_VALUE_INPUT).should('have.value', 'yes');

                cy.wrap(null).then(() => {
                    fixture.componentRef.setInput('value', { source: 'phone', condition: 'visible', value: false });
                    fixture.detectChanges();
                });
                cy.get(QUERY_SOURCE_TRIGGER).should('contain.text', 'Phone');
                cy.get(QUERY_CONDITION_TRIGGER).should('contain.text', 'visible');
                cy.get(QUERY_VALUE_INPUT).should('not.exist');

                cy.wrap(null).then(() => {
                    fixture.componentRef.setInput('value', null);
                    fixture.detectChanges();
                });
                cy.get(QUERY_CHIP).should('not.be.visible');
            });
        });
    });

    describe('disabled', () => {
        it('disables all controls and does not open any selection', () => {
            mount({ disabled: true, value: { source: 'company', condition: 'equals', value: 'yes' } });

            cy.get(QUERY_SOURCE_TRIGGER).should('be.disabled');
            cy.get(QUERY_CONDITION_TRIGGER).should('be.disabled');
            cy.get(QUERY_VALUE_INPUT).should('be.disabled');
            cy.get(QUERY_REMOVE).should('be.disabled');

            cy.get(QUERY_SOURCE_TRIGGER).click({ force: true });
            cy.get('gtx-dropdown-content-wrapper').should('not.exist');
            cy.get(SPY_VALUE_CHANGE).should('not.have.been.called');
        });
    });

    describe('reactive forms', () => {
        it('writes the selection to the form control', () => {
            cy.mount(FormControlTestComponent).then(({ component, fixture }) => {
                cy.wrap(null).then(() => {
                    component.control.setValue({ source: 'company', condition: 'equals', value: '' });
                    fixture.detectChanges();
                });
                cy.get(QUERY_CONDITION_TRIGGER).click();
                option('visible').click();
                cy.get(`${QUERY_VALUE_CHECKBOX} label`).click();

                cy.wrap(null).then(() => {
                    expect(component.control.value).to.deep.equal({
                        source: 'company',
                        condition: 'visible',
                        value: false,
                    });
                    expect(component.control.touched).to.equal(true);
                });
            });
        });

        it('displays the value of the form control and follows its disabled state', () => {
            cy.mount(FormControlTestComponent).then(({ component, fixture }) => {
                component.control.setValue({ source: 'phone', condition: 'equals', value: 'x' });
                fixture.detectChanges();

                cy.get(QUERY_SOURCE_TRIGGER).should('contain.text', 'Phone');
                cy.get(QUERY_VALUE_INPUT).should('have.value', 'x');

                cy.wrap(null).then(() => {
                    component.control.disable();
                    fixture.detectChanges();
                });
                cy.get(QUERY_VALUE_INPUT).should('be.disabled');
            });
        });
    });
});
