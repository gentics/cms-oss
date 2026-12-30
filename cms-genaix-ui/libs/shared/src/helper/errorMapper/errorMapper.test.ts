import { describe, expect, it } from 'vitest';

import en from '@shared/i18n/locales/en/common.json';
import { GenaixApiError, NoCmsConnectionError } from '@shared/services/apiService/apiService';
import type { Problem } from '@shared/services/apiService/genaix/types';
import { HttpError } from '@shared/services/httpService/httpService';

import { errorMessageKey, problemMessageKey } from './errorMapper';

function genaixError(status: number, genaixCode: string): GenaixApiError {
    const problem = { type: 'https://genaix.gentics.com/problems/x', title: 'x', status, genaix_code: genaixCode } as Problem;

    return new GenaixApiError('/rest/proxy/genaix/x', status, problem, new Headers());
}

function cmsError(status: number, responseCode: string): HttpError {
    return new HttpError('/rest/admin/token', status, { messages: [], responseInfo: { responseCode } }, new Headers());
}

// The value at a dotted i18n key in the English resources, or undefined.
function translation(key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);
}

describe('errorMessageKey', () => {
    it('maps a GenAIx error by its genaix_code', () => {
        expect(errorMessageKey(genaixError(409, 'run_already_active'))).toBe('errors.genaix.run_already_active');
    });

    it('names a verbatim passage missing from its file, and leaves other validation errors generic', () => {
        const problem = {
            type: 'https://genaix.gentics.com/problems/validation-failed',
            title: 'x',
            status: 422,
            genaix_code: 'validation_failed',
            errors: [{ pointer: '/parts/1/text', detail: 'not in the file', code: 'passage_not_found' }],
        } as Problem;

        expect(errorMessageKey(new GenaixApiError('/rest/proxy/genaix/x', 422, problem, new Headers()))).toBe('errors.genaix.passage_not_found');
        expect(translation('errors.genaix.passage_not_found')).toEqual(expect.any(String));
        expect(errorMessageKey(genaixError(422, 'validation_failed'))).toBe('errors.genaix.validation_failed');
    });

    it('names a plan item placed before one it depends on, and a plan that cannot be revised (rc.5)', () => {
        const problem = {
            type: 'x',
            title: 'x',
            status: 422,
            genaix_code: 'validation_failed',
            errors: [{ pointer: '/parts/0/plan/items/1', detail: 'p4 needs p3', code: 'dependency_order' }],
        } as Problem;

        expect(errorMessageKey(new GenaixApiError('/rest/proxy/genaix/x', 422, problem, new Headers()))).toBe('errors.genaix.dependency_order');
        expect(translation('errors.genaix.dependency_order')).toEqual(expect.any(String));
        expect(errorMessageKey(genaixError(409, 'plan_not_revisable'))).toBe('errors.genaix.plan_not_revisable');
        expect(translation('errors.genaix.plan_not_revisable')).toEqual(expect.any(String));
    });

    it('maps the Design Studio problems (rc.7)', () => {
        expect(errorMessageKey(genaixError(409, 'design_revision_conflict'))).toBe('errors.genaix.design_revision_conflict');
        expect(translation('errors.genaix.design_revision_conflict')).toEqual(expect.any(String));
        expect(errorMessageKey(genaixError(422, 'design_target_required'))).toBe('errors.genaix.design_target_required');
        expect(translation('errors.genaix.design_target_required')).toEqual(expect.any(String));
        expect(errorMessageKey(genaixError(409, 'design_target_immutable'))).toBe('errors.genaix.design_target_immutable');
        expect(translation('errors.genaix.design_target_immutable')).toEqual(expect.any(String));
    });

    it.each([[409, 'design_merge_conflict'], [409, 'design_branch_changed'], [422, 'design_action_invalid']] as const)('maps the Design Studio problem %i %s (rc.8)', (status, code) => {
        expect(errorMessageKey(genaixError(status, code))).toBe(`errors.genaix.${code}`);
        expect(translation(`errors.genaix.${code}`)).toEqual(expect.any(String));
    });

    it('maps the Design Studio problem of a branch not merged yet (rc.9)', () => {
        expect(errorMessageKey(genaixError(409, 'design_branch_not_merged'))).toBe('errors.genaix.design_branch_not_merged');
        expect(translation('errors.genaix.design_branch_not_merged')).toEqual(expect.any(String));
    });

    it('names a revise message without a plan to revise (rc.5)', () => {
        const problem = {
            type: 'x',
            title: 'x',
            status: 422,
            genaix_code: 'validation_failed',
            errors: [{ pointer: '/options/plan_id', detail: 'no plan to revise' }],
        } as Problem;

        expect(errorMessageKey(new GenaixApiError('/rest/proxy/genaix/x', 422, problem, new Headers()))).toBe('errors.genaix.revise_plan_missing');
        expect(translation('errors.genaix.revise_plan_missing')).toEqual(expect.any(String));
    });

    it('says when there is no cms connection to start a session with', () => {
        expect(errorMessageKey(new NoCmsConnectionError())).toBe('errors.noCmsConnection');
        expect(translation('errors.noCmsConnection')).toEqual(expect.any(String));
    });

    it('falls back to the status for a genaix_code it does not know', () => {
        expect(errorMessageKey(genaixError(409, 'added_in_a_later_version'))).toBe('errors.http.failed');
        expect(errorMessageKey(genaixError(503, 'added_in_a_later_version'))).toBe('errors.http.server');
    });

    it('maps a CMS error by responseInfo.responseCode', () => {
        expect(errorMessageKey(cmsError(403, 'PERMISSION'))).toBe('errors.cms.PERMISSION');
        expect(errorMessageKey(cmsError(503, 'MAINTENANCEMODE'))).toBe('errors.cms.MAINTENANCEMODE');
    });

    it('falls back to the status for a responseCode it does not know, or a body without one', () => {
        expect(errorMessageKey(cmsError(403, 'SOMETHING_NEW'))).toBe('errors.http.forbidden');
        expect(errorMessageKey(new HttpError('/x', 404, 'Not Found'))).toBe('errors.http.notFound');
        expect(errorMessageKey(new HttpError('/x', 401))).toBe('errors.http.unauthorized');
    });

    it('maps an HttpError by its status', () => {
        expect(errorMessageKey(new HttpError('/x', 429))).toBe('errors.http.tooManyRequests');
        expect(errorMessageKey(new HttpError('/x', 500))).toBe('errors.http.server');
        expect(errorMessageKey(new HttpError('/x', 502))).toBe('errors.http.server');
        expect(errorMessageKey(new HttpError('/x', 400))).toBe('errors.http.failed');
    });

    it('maps a network error, an unreadable body and anything else', () => {
        expect(errorMessageKey(new TypeError('Failed to fetch'))).toBe('errors.network');
        expect(errorMessageKey(new SyntaxError('Unexpected token <'))).toBe('errors.invalidResponse');
        expect(errorMessageKey(new Error('other'))).toBe('errors.unknown');
        expect(errorMessageKey('not an error')).toBe('errors.unknown');
    });

    it('returns only keys that have an English text', () => {
        const keys = [
            errorMessageKey(genaixError(503, 'service_unavailable')),
            errorMessageKey(cmsError(500, 'FAILURE')),
            errorMessageKey(new HttpError('/x', 400)),
            errorMessageKey(new TypeError('x')),
            errorMessageKey(new SyntaxError('x')),
            errorMessageKey(null),
        ];

        keys.forEach((key) => expect(typeof translation(key), key).toBe('string'));
    });
});

describe('problemMessageKey', () => {
    const problem = (status: number, genaixCode: string) => ({ type: 't', title: 'x', status, genaix_code: genaixCode }) as Problem;

    it('maps a Problem from the event stream by its genaix_code', () => {
        expect(problemMessageKey(problem(424, 'mcp_authorization_required'))).toBe('errors.genaix.mcp_authorization_required');
    });

    it('falls back to the status for a genaix_code it does not know', () => {
        expect(problemMessageKey(problem(502, 'added_in_a_later_version'))).toBe('errors.http.server');
        expect(typeof translation(problemMessageKey(problem(423, 'cms_object_locked')))).toBe('string');
    });
});
