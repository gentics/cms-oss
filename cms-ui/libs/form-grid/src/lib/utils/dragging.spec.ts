import { FormElement } from '@gentics/cms-models';
import { FormGridEditMode } from '../models';
import { blockDragForElement } from './dragging';

const ROOT = 'root';

function el(id: string, type: FormElement['type'], elements?: FormElement[]): FormElement {
    return { id, type, label: {}, uiSchemaPage: 0, formGridOptions: { type: 'x' }, elements };
}

describe('blockDragForElement - nested aggregates', () => {
    const container = el('box', 'container', [el('agg', 'aggregate', [])]);
    const elMap: Record<string, FormElement> = {
        box: container,
        agg: container.elements[0],
        other: el('other', 'aggregate', []),
        text: el('text', 'property'),
    };

    function block(moveData: any, targetContext: string, eqInsert?: boolean): boolean {
        return blockDragForElement(moveData, FormGridEditMode.FULL, new Set(), null, targetContext, ROOT, elMap, eqInsert);
    }

    it('blocks inserting an aggregate from the palette into an aggregate', () => {
        const data = { elementId: null, contextId: null, elementType: 'list', inserting: true, aggregate: true };
        expect(block(data, 'other', true)).toBe(true);
        expect(block(data, ROOT, true)).toBe(false);
    });

    it('allows inserting a non-aggregate from the palette into an aggregate', () => {
        const data = { elementId: null, contextId: null, elementType: 'text', inserting: true, aggregate: false };
        expect(block(data, 'other', true)).toBe(false);
    });

    it('blocks moving an aggregate, or a container holding one, into an aggregate', () => {
        expect(block({ elementId: 'agg', contextId: ROOT, elementType: 'list', inserting: false }, 'other', true)).toBe(true);
        expect(block({ elementId: 'box', contextId: ROOT, elementType: 'x', inserting: false }, 'other', true)).toBe(true);
    });

    it('allows moving a plain control into an aggregate', () => {
        expect(block({ elementId: 'text', contextId: ROOT, elementType: 'text', inserting: false }, 'other', true)).toBe(false);
    });
});
