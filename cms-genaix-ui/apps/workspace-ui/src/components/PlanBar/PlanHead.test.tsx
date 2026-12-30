import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ensureSessionCmsAuthorization } from '@shared/helper/sessionAuthorization/sessionAuthorization';
import type { Plan } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { renderWithProviders } from '@shared/test/renderWithProviders';

import { useWorkspaceEventStore } from '@/store/useWorkspaceEventStore';

import { PlanHead } from './PlanHead';

// The CMS credential has tests of its own (`sessionAuthorization.test.ts`).
vi.mock('@shared/helper/sessionAuthorization/sessionAuthorization', () => ({
    ensureSessionCmsAuthorization: vi.fn(),
}));

const SESSION = 's-1';
const TRANSITIONS = `/rest/proxy/genaix/sessions/${SESSION}/plans/pl-1/transitions`;

// A done plan whose one item created the guideline `corporate/seo-basics`.
const createdGuideline: Plan = {
    id: 'pl-1',
    workflows: [{ id: 'content_create', version: '1.0.0' }],
    status: 'done',
    version: 1,
    summary: 'New SEO guideline.',
    items: [{ id: 'p1', label: 'Create the guideline', kind: 'create', workflow: 'content_create', status: 'done', created: { type: 'guideline', id: 'corporate/seo-basics' } }],
};

/**
 * The transition answers with `transition` (default `200` with the plan discarded); every other call with
 * an empty list. Returns the method and URL of every call, in order.
 */
function stubRoutes({ transition }: { transition?: Response } = {}) {
    const calls: string[] = [];

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
        const url = new URL(String(input), 'http://localhost');

        calls.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);

        if (url.pathname === TRANSITIONS) {
            return transition ?? Response.json({ ...createdGuideline, status: 'discarded' });
        }

        return Response.json({ items: [], next_cursor: null });
    }));

    return calls;
}

async function discard() {
    const user = userEvent.setup();

    renderWithProviders(<PlanHead sessionId={SESSION} plan={createdGuideline} />, { path: `/sessions/${SESSION}` });
    await user.click(await screen.findByRole('button', { name: 'Discard' }));

    const dialog = await screen.findByRole('dialog', { name: 'Discard this plan?' });

    expect(await within(dialog).findByText('The plan is closed and the guideline seo-basics it created is deleted.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }));
}

describe('PlanHead', () => {
    beforeEach(() => {
        useWorkspaceEventStore.setState({ sessions: {} });
        useErrorNotificationStore.setState({ errors: [] });
        vi.mocked(ensureSessionCmsAuthorization).mockResolvedValue();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    it('discards a plan that created a guideline and leaves deleting it to GenAIx (rc.6)', async () => {
        const calls = stubRoutes();

        await discard();

        await waitFor(() => expect(calls).toContain(`POST ${TRANSITIONS}`));

        const [, init] = vi.mocked(fetch).mock.calls.find(([input]) => String(input) === TRANSITIONS)!;

        expect(JSON.parse(String(init?.body))).toEqual({ action: 'discard' });
        expect(calls.filter((call) => call.startsWith('DELETE'))).toEqual([]);
        expect(useErrorNotificationStore.getState().errors).toEqual([]);
    });

    it('reports a discard that fails like any transition, and deletes nothing', async () => {
        const calls = stubRoutes({ transition: Response.json({ type: 't', title: 't', status: 409, genaix_code: 'plan_closed' }, { status: 409 }) });

        await discard();

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toMatchObject([{ messageKey: 'planBar.transitionFailed' }]));
        expect(calls.filter((call) => call.startsWith('DELETE'))).toEqual([]);
    });
});
