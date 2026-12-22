import {
    Component,
    EventEmitter,
    inject,
    Input,
    NO_ERRORS_SCHEMA,
    Output,
    provideAppInitializer,
    provideZoneChangeDetection,
    ViewEncapsulation,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { CmsComponentsModule } from '@gentics/cms-components';
import { FormCondition, FormElement, FormSchema } from '@gentics/cms-models';
import { GenticsUICoreModule } from '@gentics/ui-core';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { FormGridModule } from '../../form-grid.module';
import { UNIQUE_ID_GLUE } from '../../models';

function element(id: string, label: string): FormElement {
    return {
        id,
        type: 'property',
        label: { en: label },
        uiSchemaPage: 0,
    };
}

const ELEMENT_MAP: Record<string, FormElement> = {
    email: element('email', 'Email address'),
    company: element('company', 'Company'),
    phone: element('phone', 'Phone'),
};

const SCHEMA: FormSchema = {
    key: 'test',
    version: '1',
    properties: {
        email: { type: 'string' },
        company: { type: 'string' },
        phone: { type: 'string' },
    },
};

/** Elements of a form with two aggregates, keyed by the unique element ID (like the form-grid builds it). */
const AGGREGATE_ELEMENT_MAP: Record<string, FormElement> = {
    email: element('email', 'Email address'),
    persons: { ...element('persons', 'Persons'), type: 'aggregate' },
    [`persons${UNIQUE_ID_GLUE}firstName`]: element('firstName', 'First name'),
    [`persons${UNIQUE_ID_GLUE}lastName`]: element('lastName', 'Last name'),
    addresses: { ...element('addresses', 'Addresses'), type: 'aggregate' },
    [`addresses${UNIQUE_ID_GLUE}street`]: element('street', 'Street'),
};

const AGGREGATE_SCHEMA: FormSchema = {
    key: 'test',
    version: '1',
    properties: {
        email: { type: 'string' },
        persons: {
            type: 'aggregate',
            properties: {
                firstName: { type: 'string' },
                lastName: { type: 'string' },
            },
        },
        addresses: {
            type: 'aggregate',
            properties: {
                street: { type: 'string' },
            },
        },
    },
};

const SPY_VALUE_CHANGE = '@valueChangeSpy';

const QUERY_INPUT = 'gtx-form-condition-input';
const QUERY_LABEL = `${QUERY_INPUT} > label.gtx-form-element-label`;
const QUERY_CHIP = `${QUERY_INPUT} gtx-condition-chip`;
const QUERY_SELECT = `${QUERY_INPUT} gtx-select.condition-source-select`;
const QUERY_SELECT_TRIGGER = `${QUERY_SELECT} .view-value`;

/** Options of the open source select, which are rendered in the overlay host. */
function selectOption(id: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`gtx-dropdown-content-wrapper .select-option[data-id="${id}"]`);
}

/** Options of an open chip dropdown, which are rendered in the overlay host. */
function chipOption(id: string): Cypress.Chainable<JQuery<HTMLElement>> {
    return cy.get(`gtx-dropdown-content-wrapper gtx-dropdown-item[data-id="${id}"]`);
}

function width($el: JQuery<HTMLElement>): number {
    return $el[0].getBoundingClientRect().width;
}

/** Host which applies the emitted value, like the element settings do. */
@Component({
    template: `
        <gtx-form-condition-input
            label="Display condition"
            [schema]="schema"
            [element]="element"
            [elementMap]="elementMap"
            [contextId]="contextId"
            [disabled]="disabled"
            [value]="value"
            (valueChange)="handleChange($event)"
        />
        <gtx-overlay-host />
    `,
    styleUrl: '../../../../../ui-core/src/styles/core.scss',
    encapsulation: ViewEncapsulation.None,
    standalone: false,
})
class TestComponent {
    @Input()
    public schema: FormSchema = SCHEMA;

    @Input()
    public element: FormElement = ELEMENT_MAP['email'];

    @Input()
    public elementMap: Record<string, FormElement> = ELEMENT_MAP;

    @Input()
    public contextId: string | null = null;

    @Input()
    public disabled = false;

    @Input()
    public value: FormCondition | null = null;

    @Output()
    public valueChange = new EventEmitter<FormCondition | null>();

    public handleChange(value: FormCondition | null): void {
        this.value = value;
        this.valueChange.emit(value);
    }
}

describe('FormConditionInputComponent', () => {

    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [
                FormsModule,
                ReactiveFormsModule,
                GenticsUICoreModule.forRoot(),
                CmsComponentsModule,
                FormGridModule,
            ],
            providers: [
                provideTranslateService(),
                provideZoneChangeDetection(),
                // No translations are loaded, but the element labels are resolved by the current language
                provideAppInitializer(() => {
                    inject(TranslateService).use('en');
                }),
            ],
            declarations: [TestComponent],
            schemas: [NO_ERRORS_SCHEMA],
        });
    });

    function mount(properties: Partial<TestComponent> = {}): void {
        cy.mount(TestComponent, {
            autoSpyOutputs: true,
            componentProperties: properties,
        });
    }

    it('renders the label without a form-element-container', () => {
        mount();

        cy.get(QUERY_LABEL).should('have.text', 'Display condition');
        cy.get(`${QUERY_INPUT} > gtx-form-element-container`).should('not.exist');
    });

    it('renders a source select with placeholder and without label, when no condition is set', () => {
        mount();

        cy.get(QUERY_CHIP).should('not.exist');
        cy.get(`${QUERY_SELECT} .placeholder`).should('have.text', 'form_grid.condition_add');
        cy.get(`${QUERY_SELECT} label`).should('not.exist');
        // Only the label of the condition input itself
        cy.get(`${QUERY_INPUT} label`).should('have.length', 1);
    });

    it('offers all other elements as source', () => {
        mount();

        cy.get(QUERY_SELECT_TRIGGER).click();
        selectOption('company').should('contain.text', 'Company');
        selectOption('phone').should('contain.text', 'Phone');
        // The element itself can not be used as source
        selectOption('email').should('not.exist');
    });

    it('creates an equals condition by selecting a source, and renders the chip', () => {
        mount();

        cy.get(QUERY_SELECT_TRIGGER).click();
        selectOption('phone').click();

        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
            source: { control: 'phone' },
            equals: '',
        });
        cy.get(QUERY_SELECT).should('not.exist');
        cy.get(`${QUERY_CHIP} [data-action="select-source"]`).should('contain.text', 'Phone');
        cy.get(`${QUERY_CHIP} [data-action="select-condition"]`).should('contain.text', 'form_grid.condition_type_equals');
    });

    it('creates and edits a visible condition', () => {
        mount();

        cy.get(QUERY_SELECT_TRIGGER).click();
        selectOption('company').click();
        cy.get(`${QUERY_CHIP} [data-action="select-condition"]`).click();
        chipOption('visible').click();

        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
            source: { control: 'company' },
            visible: true,
        });

        cy.get(`${QUERY_CHIP} .chip-value gtx-checkbox label`).click();
        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
            source: { control: 'company' },
            visible: false,
        });
    });

    it('edits the compare value of an equals condition', () => {
        mount({ value: { source: { control: 'company' }, equals: '' } });

        cy.get(`${QUERY_CHIP} input.chip-value-input`).type('ACME');

        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
            source: { control: 'company' },
            equals: 'ACME',
        });
    });

    it('removes the condition via the chip, and shows the source select again', () => {
        mount({ value: { source: { control: 'company' }, visible: true } });

        cy.get(`${QUERY_CHIP} [data-action="remove"]`).click();

        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', null);
        cy.get(QUERY_CHIP).should('not.exist');
        cy.get(QUERY_SELECT).should('exist');
    });

    describe('layout', () => {
        it('renders the chip in full width and grows the value for boolean conditions', () => {
            mount({ value: { source: { control: 'company' }, visible: true } });

            cy.get(QUERY_INPUT).then(($input) => {
                cy.get(QUERY_CHIP).should(($chip) => {
                    expect(width($chip)).to.be.closeTo(width($input), 1);
                });
            });
            cy.get(`${QUERY_CHIP} .chip-source`).then(($source) => {
                cy.get(`${QUERY_CHIP} .chip-condition`).then(($condition) => {
                    cy.get(`${QUERY_CHIP} .chip-value`).should(($value) => {
                        expect(width($value)).to.be.greaterThan(width($source));
                        expect(width($value)).to.be.greaterThan(width($condition));
                    });
                });
            });
        });

        it('renders the chip in full width and grows the value for string conditions', () => {
            mount({ value: { source: { control: 'company' }, equals: 'x' } });

            cy.get(QUERY_INPUT).then(($input) => {
                cy.get(QUERY_CHIP).should(($chip) => {
                    expect(width($chip)).to.be.closeTo(width($input), 1);
                });
            });
            cy.get(`${QUERY_CHIP} .chip-source`).then(($source) => {
                cy.get(`${QUERY_CHIP} .chip-value`).should(($value) => {
                    expect(width($value)).to.be.greaterThan(width($source));
                });
            });
            cy.get(`${QUERY_CHIP} .chip-value`).then(($value) => {
                cy.get(`${QUERY_CHIP} input.chip-value-input`).should(($valueInput) => {
                    // The input fills the value segment (minus its padding)
                    expect(width($valueInput)).to.be.greaterThan(width($value) * 0.8);
                });
            });
        });
    });

    it('can not add a condition when disabled', () => {
        mount({ disabled: true });

        cy.get(QUERY_SELECT_TRIGGER).should('have.attr', 'disabled');
    });

    it('can not add a condition without other elements', () => {
        mount({ elementMap: { email: ELEMENT_MAP['email'] } });

        cy.get(QUERY_SELECT_TRIGGER).should('have.attr', 'disabled');
    });

    describe('aggregates', () => {
        it('offers the root controls and the other controls of the same aggregate to an element within an aggregate', () => {
            mount({
                schema: AGGREGATE_SCHEMA,
                elementMap: AGGREGATE_ELEMENT_MAP,
                element: AGGREGATE_ELEMENT_MAP[`persons${UNIQUE_ID_GLUE}firstName`],
                contextId: 'persons',
            });

            cy.get(QUERY_SELECT_TRIGGER).click();
            selectOption('email').should('contain.text', 'Email address');
            selectOption('persons').should('contain.text', 'Persons');
            selectOption('addresses').should('contain.text', 'Addresses');
            selectOption('lastName').should('contain.text', 'Last name');
            // Neither the element itself, nor controls of other aggregates
            selectOption('firstName').should('not.exist');
            selectOption('street').should('not.exist');
        });

        it('stores only the control ID when selecting a control of the same aggregate', () => {
            mount({
                schema: AGGREGATE_SCHEMA,
                elementMap: AGGREGATE_ELEMENT_MAP,
                element: AGGREGATE_ELEMENT_MAP[`persons${UNIQUE_ID_GLUE}firstName`],
                contextId: 'persons',
            });

            cy.get(QUERY_SELECT_TRIGGER).click();
            selectOption('lastName').click();

            cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', {
                source: { control: 'lastName' },
                equals: '',
            });
            cy.get(`${QUERY_CHIP} [data-action="select-source"]`).should('contain.text', 'Last name');
        });

        it('does not offer controls within aggregates to a root level element', () => {
            mount({
                schema: AGGREGATE_SCHEMA,
                elementMap: AGGREGATE_ELEMENT_MAP,
                element: AGGREGATE_ELEMENT_MAP['email'],
                contextId: 'root-container-id',
            });

            cy.get(QUERY_SELECT_TRIGGER).click();
            selectOption('persons').should('exist');
            selectOption('addresses').should('exist');
            selectOption('firstName').should('not.exist');
            selectOption('lastName').should('not.exist');
            selectOption('street').should('not.exist');
        });
    });

    it('shows unsupported conditions and allows to remove them', () => {
        mount({ value: { and: [{ source: { control: 'company' }, visible: true }] } });

        cy.get(QUERY_CHIP).should('not.exist');
        cy.get(QUERY_SELECT).should('not.exist');
        cy.get(`${QUERY_INPUT} .unsupported-message`).should('have.text', 'form_grid.condition_unsupported');

        cy.get(`${QUERY_INPUT} [data-action="clear-condition"]`).click();

        cy.get(SPY_VALUE_CHANGE).should('have.been.calledWith', null);
        cy.get(QUERY_SELECT).should('exist');
    });
});
