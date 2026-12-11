import { Form, Page } from '@gentics/cms-models';
// The state has to be loaded before the pipe, because of the circular import
// page-is-locked.pipe -> state -> ... -> shared.module -> page-is-locked.pipe
import '../../../state';
import type { ApplicationStateService } from '../../../state';
import { PageIsLockedPipe } from './page-is-locked.pipe';

const CURRENT_USER_ID = 1;
const OTHER_USER_ID = 2;

describe('PageIsLockedPipe', () => {

    let pipe: PageIsLockedPipe;

    beforeEach(() => {
        const state = { now: { auth: { user: { id: CURRENT_USER_ID } } } } as ApplicationStateService;
        pipe = new PageIsLockedPipe(state);
    });

    function item(type: 'page' | 'form', locked: boolean, lockedBy?: number): Page & Form {
        return { type, locked, lockedBy } as any;
    }

    it('returns true for a page locked by another user', () => {
        expect(pipe.transform(item('page', true, OTHER_USER_ID))).toBeTrue();
    });

    it('returns true for a form locked by another user', () => {
        expect(pipe.transform(item('form', true, OTHER_USER_ID))).toBeTrue();
    });

    it('returns true for a form locked by another user, when lockedBy is a user object', () => {
        expect(pipe.transform({ type: 'form', locked: true, lockedBy: { id: OTHER_USER_ID } } as any)).toBeTrue();
    });

    it('returns false for a form locked by the current user', () => {
        expect(pipe.transform(item('form', true, CURRENT_USER_ID))).toBeFalse();
    });

    it('returns false for a form which is not locked', () => {
        expect(pipe.transform(item('form', false))).toBeFalse();
    });
});
