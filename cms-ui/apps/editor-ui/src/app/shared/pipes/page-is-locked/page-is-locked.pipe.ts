import { Pipe, PipeTransform } from '@angular/core';
import { Form, Page } from '@gentics/cms-models';
import { ApplicationStateService } from '../../../state';

/**
 * Returns true if the page or form is locked by a different user than the current logged in user.
 * If this is the case, the page or form should not be editable.
 */
@Pipe({
    name: 'pageIsLocked',
    standalone: false
})
export class PageIsLockedPipe implements PipeTransform {

    constructor(private state: ApplicationStateService) { }

    transform(page: Page | Form): boolean {
        const currentUserId = this.state.now.auth.user?.id;
        if (page && (page.type === 'page' || page.type === 'form')) {
            if (page.locked) {
                const lockedById = typeof page.lockedBy === 'object' ? page.lockedBy.id : page.lockedBy;
                return lockedById !== currentUserId;
            }
        }
        return false;
    }
}
