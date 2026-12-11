import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConstructDraftPart, Interaction } from '@shared/services/apiService/genaix/types';
import { useErrorNotificationStore } from '@shared/store/useErrorNotificationStore';
import { createWrapper } from '@shared/test/renderWithProviders';

import { useInteractionDraftStore } from '@/store/useInteractionDraftStore';

import { focusInteractionCard } from './focusInteractionCard';
import { ConfirmedSettingsCard, InteractionCard } from './InteractionCard';

function interaction(overrides: Partial<Interaction> & Pick<Interaction, 'kind' | 'prompt'>): Interaction {
    return {
        id: 'i-1',
        multi: false,
        other_allowed: false,
        blocking: true,
        status: 'pending',
        requested_at: new Date().toISOString(),
        // The contract's default lifetime: 10 minutes.
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
        ...overrides,
    };
}

function stubAnswer(response: () => Response = () => Response.json({ id: 'i-1', status: 'answered' })) {
    const fetchMock = vi.fn<typeof fetch>(async () => response());

    vi.stubGlobal('fetch', fetchMock);

    return fetchMock;
}

// The `answer` of the one POST the card sent. Reads of the CMS lists a field offers (e.g. `GET /rest/node`
// for the languages) are left out.
async function sentAnswer(fetchMock: ReturnType<typeof stubAnswer>) {
    const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');

    await waitFor(() => expect(posts()).toHaveLength(1));

    const [url, init] = posts()[0]!;

    expect(url).toBe('/rest/proxy/genaix/sessions/s-1/interactions/i-1');
    expect(init?.method).toBe('POST');

    return (JSON.parse(init?.body as string) as { answer: unknown }).answer;
}

function renderCard(value: Interaction) {
    return render(<InteractionCard interaction={value} sessionId="s-1" />, { wrapper: createWrapper() });
}

describe('InteractionCard', () => {
    beforeEach(() => {
        useErrorNotificationStore.setState({ errors: [] });
        useInteractionDraftStore.setState({ drafts: {}, locks: {} });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('answers a settings review with one setting part per proposed and missing key', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({
            kind: 'settings_review',
            prompt: 'Ich habe diese Einstellungen abgeleitet.',
            proposed: [
                { key: 'folder', value: '42', label: 'Richtlinien', source: 'context' },
                { key: 'language', value: 'de', label: 'Deutsch', source: 'text', evidence: 'auf Deutsch' },
            ],
            missing: [{ key: 'template', label: 'Template', other_allowed: false, options: [{ value: '17', label: 'Kampagnen-Landingpage' }, { value: '21', label: 'Themenseite' }] }],
        }));

        // Only the settings; the prompt is not shown.
        expect(screen.queryByText('Ich habe diese Einstellungen abgeleitet.')).not.toBeInTheDocument();
        // Every chosen setting is a select with its value; a proposed one says under it where it came from.
        expect(screen.getByRole('combobox', { name: 'Folder' })).toHaveTextContent('Richtlinien');
        expect(screen.getByRole('combobox', { name: 'Language' })).toHaveTextContent('Deutsch');
        expect(screen.getByText('From your text · „auf Deutsch“')).toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();

        // The missing template: "Selection required" beside its name, and Confirm waits for it.
        const template = screen.getByRole('combobox', { name: 'Template' });
        const confirm = screen.getByRole('button', { name: 'Confirm' });

        expect(screen.getByText('Selection required')).toBeInTheDocument();
        expect(confirm).toBeDisabled();
        expect(screen.getByText('Still to choose: Template')).toBeInTheDocument();

        await user.click(template);
        await user.click(await screen.findByRole('option', { name: 'Kampagnen-Landingpage' }));

        await waitFor(() => expect(screen.queryByText('Still to choose: Template')).not.toBeInTheDocument());
        await user.click(confirm);

        expect(await sentAnswer(fetchMock)).toEqual({
            settings: [
                { type: 'setting', key: 'folder', value: '42', label: 'Richtlinien' },
                { type: 'setting', key: 'language', value: 'de', label: 'Deutsch' },
                { type: 'setting', key: 'template', value: '17', label: 'Kampagnen-Landingpage' },
            ],
        });
    });

    it('preselects the recommended folder for an upload, says so only while it is chosen, and lists the others on a click (rc.5 file_folder)', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({
            kind: 'settings_review',
            prompt: 'In welchen Ordner soll das PDF?',
            missing: [{
                key: 'file_folder',
                label: 'Ordner fuer das PDF',
                recommended: '88',
                reason: 'Downloads ist der Standard-Dateiordner des Knotens.',
                other_allowed: true,
                options: [
                    { value: '88', label: 'Downloads', ref: { type: 'folder', id: '88', node_id: 3, label: 'Downloads', path: '/Downloads/' } },
                    { value: '57', label: 'Veranstaltungen', ref: { type: 'folder', id: '57', node_id: 3, label: 'Veranstaltungen', path: '/Veranstaltungen/' } },
                ],
            }],
        }));

        // A select with the recommended folder and "Recommended" in it, the reason its tooltip; no button of its own.
        const folder = screen.getByRole('combobox', { name: 'Ordner fuer das PDF' });

        expect(folder).toHaveTextContent('Downloads · /Downloads/');
        expect(within(folder).getByText('Recommended')).toHaveAttribute('title', 'Downloads ist der Standard-Dateiordner des Knotens.');
        expect(screen.queryByRole('button', { name: 'Other folder…' })).not.toBeInTheDocument();

        // Its list: GenAIx's folders, and "Other folder…" for the folder search.
        await user.click(folder);

        expect(await screen.findByRole('option', { name: 'Other folder…' })).toBeInTheDocument();

        await user.click(screen.getByRole('option', { name: /Veranstaltungen/ }));

        // Another folder: no "Recommended" in the field any more.
        await waitFor(() => expect(folder).toHaveTextContent('Veranstaltungen'));
        expect(folder).not.toHaveTextContent('Recommended');

        await user.click(screen.getByRole('button', { name: 'Confirm' }));

        expect(await sentAnswer(fetchMock)).toEqual({ settings: [{ type: 'setting', key: 'file_folder', value: '57', label: 'Veranstaltungen' }] });
    });

    it('answers a settings review with a corrected free-text value', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({ kind: 'settings_review', prompt: 'Passt das?', proposed: [{ key: 'filename', value: 'a.html', label: 'a.html', source: 'text' }] }));

        // A typed setting is a text field with its value.
        const field = screen.getByRole('textbox', { name: 'File name' });

        expect(field).toHaveValue('a.html');
        await user.clear(field);
        await user.type(field, 'terms.html');
        await user.click(screen.getByRole('button', { name: 'Confirm' }));

        expect(await sentAnswer(fetchMock)).toEqual({ settings: [{ type: 'setting', key: 'filename', value: 'terms.html', label: 'terms.html' }] });
    });

    it('opens the folder search from the folder select\'s "Other folder…", with no button of its own', async () => {
        const user = userEvent.setup();

        stubAnswer();
        renderCard(interaction({ kind: 'settings_review', prompt: 'Passt das?', proposed: [{ key: 'folder', value: '42', label: 'Richtlinien', source: 'context' }] }));

        expect(screen.queryByRole('button', { name: /Choose folder|Other folder/ })).not.toBeInTheDocument();

        await user.click(screen.getByRole('combobox', { name: 'Folder' }));
        await user.click(await screen.findByRole('option', { name: 'Other folder…' }));

        expect(await screen.findByRole('dialog', { name: 'Choose a folder' })).toBeInTheDocument();
    });

    it('answers a confirm with yes and a comment the user chose to add', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({ kind: 'confirm', prompt: 'Create the construct terms_change_table?' }));

        await user.click(screen.getByRole('button', { name: 'Add a comment' }));

        expect(screen.getByRole('textbox', { name: 'Comment' })).toHaveFocus();
        expect(screen.queryByRole('button', { name: 'Add a comment' })).not.toBeInTheDocument();

        await user.keyboard('Go ahead');
        await user.click(screen.getByRole('button', { name: 'Yes' }));

        expect(await sentAnswer(fetchMock)).toEqual({ approved: true, comment: 'Go ahead' });
    });

    it('answers a confirm with no, offering yes and no without a comment field', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        expect(screen.queryByRole('textbox', { name: 'Comment' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Yes' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'No' }));

        expect(await sentAnswer(fetchMock)).toEqual({ approved: false });
    });

    it('answers a choice with the selected option ids', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({
            kind: 'choice',
            prompt: 'Which pages?',
            multi: true,
            options: [{ id: 'p-1', label: 'Garantiebedingungen' }, { id: 'p-2', label: 'Versand' }],
        }));

        const send = screen.getByRole('button', { name: 'Send' });

        expect(send).toBeDisabled();

        await user.click(screen.getByRole('checkbox', { name: 'Versand' }));
        await user.click(screen.getByRole('checkbox', { name: 'Garantiebedingungen' }));
        await user.click(send);

        expect(await sentAnswer(fetchMock)).toEqual({ selected: ['p-2', 'p-1'] });
    });

    describe('a choice with what GenAIx recommends (rc.5 addition)', () => {
        // S7's run 8: where the FAQ page goes, Service recommended, the user's own answer allowed.
        const faqFolder = interaction({
            kind: 'choice',
            prompt: 'Wo soll die FAQ-Seite liegen?',
            options: [
                { id: 'folder-18', label: 'Aktuelles', reason: 'Dort erscheint die Seite in der Uebersicht der Neuigkeiten.' },
                { id: 'folder-71', label: 'Service', reason: 'Dort liegen die anderen Hilfeseiten.' },
            ],
            recommended: ['folder-71'],
            other_allowed: true,
        });

        it('puts the recommended option first, preselected and badged, each option with its reason', async () => {
            const user = userEvent.setup();
            const fetchMock = stubAnswer();

            renderCard(faqFolder);

            const [first, second] = screen.getAllByRole('radio');

            expect(first).toHaveAccessibleName(/Service/);
            expect(first).toBeChecked();
            expect(second).toHaveAccessibleName(/Aktuelles/);
            expect(screen.getByText('Recommended')).toBeInTheDocument();
            expect(screen.getByText('Dort liegen die anderen Hilfeseiten.')).toBeInTheDocument();
            expect(screen.getByText('Dort erscheint die Seite in der Uebersicht der Neuigkeiten.')).toBeInTheDocument();

            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: ['folder-71'] });
        });

        it('sends the user\'s own text as `other`, with nothing selected, from "Something else"', async () => {
            const user = userEvent.setup();
            const fetchMock = stubAnswer();

            renderCard(faqFolder);

            await user.click(screen.getByRole('radio', { name: 'Something else' }));

            // Chosen, but nothing written yet.
            expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();

            await user.type(screen.getByRole('textbox', { name: 'Your own answer' }), 'Lieber als News-Meldung');
            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: [], other: 'Lieber als News-Meldung' });
        });

        it('chooses "Something else" by typing into its field', async () => {
            const user = userEvent.setup();

            stubAnswer();
            renderCard(faqFolder);

            await user.type(screen.getByRole('textbox', { name: 'Your own answer' }), 'Hilfe');

            expect(screen.getByRole('radio', { name: 'Something else' })).toBeChecked();
            expect(screen.getByRole('radio', { name: /Service/ })).not.toBeChecked();
        });

        it('sends the user\'s own text besides the options chosen in a multiple choice', async () => {
            const user = userEvent.setup();
            const fetchMock = stubAnswer();

            renderCard({ ...faqFolder, multi: true, recommended: ['folder-71', 'folder-18'] });

            expect(screen.getByRole('checkbox', { name: /Service/ })).toBeChecked();
            expect(screen.getByRole('checkbox', { name: /Aktuelles/ })).toBeChecked();

            await user.type(screen.getByRole('textbox', { name: 'Your own answer' }), 'und Hilfe');
            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: ['folder-71', 'folder-18'], other: 'und Hilfe' });
        });

        it('offers no answer of the user\'s own without `other_allowed`, and preselects one option only in a single choice', () => {
            renderCard({ ...faqFolder, other_allowed: false, recommended: ['folder-71', 'folder-18'] });

            expect(screen.queryByRole('radio', { name: 'Something else' })).not.toBeInTheDocument();
            expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
            expect(screen.getByRole('radio', { name: /Service/ })).toBeChecked();
            expect(screen.getByRole('radio', { name: /Aktuelles/ })).not.toBeChecked();
        });
    });

    it('is scrolled to and focused by `focusInteractionCard`', () => {
        renderCard(interaction({ kind: 'ask_user', prompt: 'Which audience?' }));

        expect(focusInteractionCard('i-1')).toBe(true);
        expect(document.activeElement).toHaveAttribute('id', 'interaction-card-i-1');
        expect(document.activeElement).toContainElement(screen.getByText('Which audience?'));
        expect(focusInteractionCard('unknown')).toBe(false);
    });

    it('answers a form with typed values, the required ones first', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({
            kind: 'form',
            prompt: 'Details of the new user',
            schema: {
                type: 'object',
                required: ['login', 'age'],
                properties: {
                    login: { type: 'string', title: 'Login' },
                    age: { type: 'integer', title: 'Age' },
                    admin: { type: 'boolean', title: 'Administrator' },
                    note: { type: 'string', title: 'Note' },
                },
            },
        }));

        const send = screen.getByRole('button', { name: 'Send' });

        await user.type(screen.getByRole('textbox', { name: /Login/ }), 'jdoe');
        expect(send).toBeDisabled();

        await user.type(screen.getByRole('spinbutton', { name: /Age/ }), '42');
        await user.click(screen.getByRole('checkbox', { name: 'Administrator' }));
        await user.click(send);

        expect(await sentAnswer(fetchMock)).toEqual({ values: { login: 'jdoe', age: 42, admin: true } });
    });

    describe('a form field that asks for an image (context-reference reference field, contract 1.0.0-rc.6)', () => {
        const NODE = { id: 3, name: 'Corporate Website', folderId: 7 };
        const WORKSHOP = { id: 4411, name: 'team-workshop-2026.jpg', type: 'image' };

        function headerImageForm(property: Record<string, unknown>) {
            return interaction({
                kind: 'form',
                prompt: 'Which header image should the page get?',
                schema: { type: 'object', required: ['headerImage'], properties: { headerImage: { title: 'Header image', ...property } } },
            });
        }

        // The session works in node 3, which has one image; the answer is accepted.
        function stubSessionCmsAndAnswer() {
            const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
                const url = new URL(String(input), 'http://app.test');

                if (init?.method === 'POST') {
                    return Response.json({ id: 'i-1', status: 'answered' });
                }

                if (url.pathname === '/rest/proxy/genaix/sessions/s-1') {
                    return Response.json({ id: 's-1', status: 'active', context: { node_id: 3 } });
                }

                if (url.pathname === '/rest/node') {
                    return Response.json({ items: [NODE] });
                }

                if (url.pathname === '/rest/folder/getItems/7') {
                    return Response.json({ items: [WORKSHOP] });
                }

                return new Response(null, { status: 404 });
            });

            vi.stubGlobal('fetch', fetchMock);

            return fetchMock;
        }

        it('offers an image picker and answers with the picked image as a reference', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionCmsAndAnswer();

            renderCard(headerImageForm({ type: 'object', format: 'context-reference', 'x-reference-types': ['image', 'session_file'] }));

            const send = screen.getByRole('button', { name: 'Send' });

            expect(screen.getByRole('group', { name: /Header image/ })).toBeInTheDocument();
            expect(screen.queryByRole('textbox', { name: /Header image/ })).not.toBeInTheDocument();
            expect(send).toBeDisabled();

            await user.click(await screen.findByRole('radio', { name: 'team-workshop-2026.jpg' }));
            await user.click(send);

            expect(await sentAnswer(fetchMock)).toEqual({
                values: { headerImage: { type: 'image', id: '4411', node_id: 3, label: 'team-workshop-2026.jpg' } },
            });
        });

        it('takes no other image once the answer is sent: the picker is locked with the card', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionCmsAndAnswer();

            renderCard(headerImageForm({ type: 'object', format: 'context-reference', 'x-reference-types': ['image', 'session_file'] }));

            const workshop = await screen.findByRole('radio', { name: 'team-workshop-2026.jpg' });

            expect(workshop).not.toHaveAttribute('aria-disabled', 'true');

            await user.click(workshop);
            await user.click(screen.getByRole('button', { name: 'Send' }));
            await sentAnswer(fetchMock);

            await waitFor(() => expect(screen.getByRole('radio', { name: 'team-workshop-2026.jpg' })).toHaveAttribute('aria-disabled', 'true'));
            expect(screen.getByRole('searchbox', { name: 'Search images' })).toBeDisabled();
            expect(screen.getByLabelText('Upload image')).toBeDisabled();
        });

        it('keeps a field without the marker a text field, as GenAIx asks today', () => {
            stubSessionCmsAndAnswer();
            renderCard(headerImageForm({ type: 'string' }));

            expect(screen.getByRole('textbox', { name: /Header image/ })).toBeInTheDocument();
            expect(screen.queryByRole('group', { name: /Header image/ })).not.toBeInTheDocument();
        });

    });

    describe('a reference field or choice for other CMS objects (contract 1.0.0-rc.6)', () => {
        const NODE = { id: 3, name: 'Corporate Website', folderId: 7 };
        const CAMPAIGN = { id: 8871, name: 'Campaign launch', type: 'page', path: '/Corporate Website/Campaigns/' };

        function pageForm(types: unknown[]) {
            return interaction({
                kind: 'form',
                prompt: 'Which page should the teaser link to?',
                schema: { type: 'object', required: ['target'], properties: { target: { type: 'object', format: 'context-reference', 'x-reference-types': types, title: 'Target page' } } },
            });
        }

        // The session works in node 3, whose root level holds one page; the answer is accepted, or `answer` replies.
        function stubSessionCmsAndAnswer(answer: () => Response = () => Response.json({ id: 'i-1', status: 'answered' })) {
            const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
                const url = new URL(String(input), 'http://app.test');

                if (init?.method === 'POST') {
                    return answer();
                }

                if (url.pathname === '/rest/proxy/genaix/sessions/s-1') {
                    return Response.json({ id: 's-1', status: 'active', context: { node_id: 3 } });
                }

                if (url.pathname === '/rest/node') {
                    return Response.json({ items: [NODE] });
                }

                if (url.pathname === '/rest/folder/getItems/7' && url.searchParams.get('type') === 'page') {
                    return Response.json({ items: [CAMPAIGN] });
                }

                return new Response(null, { status: 404 });
            });

            vi.stubGlobal('fetch', fetchMock);

            return fetchMock;
        }

        it('offers a picker for a page, not a text field, and answers with the page and its node', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionCmsAndAnswer();

            renderCard(pageForm(['page']));

            expect(screen.getByRole('group', { name: /Target page/ })).toBeInTheDocument();
            expect(screen.queryByRole('textbox', { name: /Target page/ })).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();

            await user.click(await screen.findByRole('radio', { name: /Campaign launch/ }));
            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({
                values: { target: { type: 'page', id: '8871', node_id: 3, label: 'Campaign launch', path: '/Corporate Website/Campaigns/' } },
            });
        });

        it('says so where the UI can pick none of the listed types, never a text field, and a required one cannot be sent', () => {
            stubSessionCmsAndAnswer();
            renderCard(pageForm(['guideline']));

            expect(screen.getByRole('note')).toHaveTextContent('This can\'t be picked here yet.');
            expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
        });

        it('keeps the image picker for a field that names only images and uploads', () => {
            stubSessionCmsAndAnswer();
            renderCard(pageForm(['image', 'session_file']));

            expect(screen.getByLabelText('Upload image')).toBeInTheDocument();
            expect(screen.queryByRole('searchbox', { name: 'Search CMS objects' })).not.toBeInTheDocument();
        });

        it('can be answered again when GenAIx refuses the picked object (422)', async () => {
            const user = userEvent.setup();

            stubSessionCmsAndAnswer(() => Response.json({ type: 't', title: 'Invalid', status: 422, genaix_code: 'validation_failed' }, { status: 422 }));
            renderCard(pageForm(['page']));

            await user.click(await screen.findByRole('radio', { name: /Campaign launch/ }));
            await user.click(screen.getByRole('button', { name: 'Send' }));

            await waitFor(() => expect(useErrorNotificationStore.getState().errors).toHaveLength(1));
            expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
            expect(screen.getByRole('radio', { name: /Campaign launch/ })).not.toHaveAttribute('aria-disabled', 'true');
        });

        describe('a choice with `reference_types`', () => {
            const whereTo = interaction({
                kind: 'choice',
                prompt: 'Where should the teaser link to?',
                options: [
                    { id: 'opt-news', label: 'News', ref: { type: 'folder', id: '18', node_id: 3, label: 'News folder' } },
                    { id: 'opt-service', label: 'Service' },
                ],
                reference_types: ['page'],
            });

            it('offers a picker below the options and sends the picked page as `reference`, with nothing selected', async () => {
                const user = userEvent.setup();
                const fetchMock = stubSessionCmsAndAnswer();

                renderCard(whereTo);

                expect(screen.getByRole('group', { name: 'Or pick it yourself' })).toBeInTheDocument();

                await user.click(await screen.findByRole('radio', { name: /Campaign launch/ }));
                await user.click(screen.getByRole('button', { name: 'Send' }));

                expect(await sentAnswer(fetchMock)).toEqual({
                    selected: [],
                    reference: { type: 'page', id: '8871', node_id: 3, label: 'Campaign launch', path: '/Corporate Website/Campaigns/' },
                });
            });

            it('drops the picked object when an option is chosen in a single choice, and the option when an object is picked', async () => {
                const user = userEvent.setup();
                const fetchMock = stubSessionCmsAndAnswer();

                renderCard(whereTo);

                await user.click(screen.getByRole('radio', { name: /Service/ }));
                await user.click(await screen.findByRole('radio', { name: /Campaign launch/ }));

                expect(screen.getByRole('radio', { name: /Service/ })).not.toBeChecked();

                await user.click(screen.getByRole('radio', { name: /Service/ }));

                expect(screen.getByRole('radio', { name: /Campaign launch/ })).not.toBeChecked();

                await user.click(screen.getByRole('button', { name: 'Send' }));

                expect(await sentAnswer(fetchMock)).toEqual({ selected: ['opt-service'] });
            });

            it('shows an option that names a CMS object as that object', () => {
                stubSessionCmsAndAnswer();
                renderCard(whereTo);

                expect(screen.getByText('News folder')).toBeInTheDocument();
            });

            it('offers no picker without `reference_types`', () => {
                stubSessionCmsAndAnswer();
                renderCard({ ...whereTo, reference_types: undefined });

                expect(screen.queryByRole('group', { name: 'Or pick it yourself' })).not.toBeInTheDocument();
            });
        });
    });

    describe('the group for a new user (admin_user, contract 1.0.0-rc.7)', () => {
        const CHIEF_EDITORS = { type: 'group' as const, id: '31', label: 'Chief Content Creator' };
        const whichGroup = interaction({
            kind: 'choice',
            prompt: 'Which group should s.kaiser join?',
            options: [
                { id: 'g31', label: 'Chief Content Creator', reason: 'Grants creating and publishing pages, nothing more.', ref: CHIEF_EDITORS },
                { id: 'g27', label: 'Marketing', reason: 'Also grants editing templates.', ref: { type: 'group', id: '27', label: 'Marketing' } },
            ],
            recommended: ['g31'],
            reference_types: ['group'],
        });

        // The session and the groups the administrator may add users to; the answer is accepted.
        function stubGroupsAndAnswer() {
            const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
                const url = new URL(String(input), 'http://app.test');

                if (init?.method === 'POST') {
                    return Response.json({ id: 'i-1', status: 'answered' });
                }

                switch (url.pathname) {
                    case '/rest/proxy/genaix/sessions/s-1':
                        return Response.json({ id: 's-1', status: 'active', context: {} });
                    case '/rest/node':
                        return Response.json({ items: [] });
                    case '/rest/group':
                        return Response.json({ items: [{ id: 31, name: 'Chief Content Creator' }, { id: 40, name: 'Editors', description: 'Edits pages' }] });
                    default:
                        return new Response(null, { status: 404 });
                }
            });

            vi.stubGlobal('fetch', fetchMock);

            return fetchMock;
        }

        it('shows each group as a group token and sends the recommended one as preselected', async () => {
            const user = userEvent.setup();
            const fetchMock = stubGroupsAndAnswer();
            const { container } = renderCard(whichGroup);

            expect(container.querySelectorAll('.lucide-users').length).toBeGreaterThanOrEqual(2);

            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: ['g31'] });
        });

        it('offers a group picker beside the options and sends another group as `reference`', async () => {
            const user = userEvent.setup();
            const fetchMock = stubGroupsAndAnswer();

            renderCard(whichGroup);

            const picker = screen.getByRole('group', { name: 'Or pick it yourself' });

            await user.click(await within(picker).findByRole('radio', { name: /Editors/ }));
            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: [], reference: { type: 'group', id: '40', label: 'Editors' } });
        });
    });

    describe('a form field or a choice that asks for a CMS form (contract 1.0.0-rc.6)', () => {
        const NODE = { id: 3, name: 'Corporate Website', folderId: 7 };

        // The session works in node 3, which has a CMS form and an external one; the answer is accepted.
        function stubSessionFormsAndAnswer() {
            const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
                const url = new URL(String(input), 'http://app.test');

                if (init?.method === 'POST') {
                    return Response.json({ id: 'i-1', status: 'answered' });
                }

                if (url.pathname === '/rest/proxy/genaix/sessions/s-1') {
                    return Response.json({ id: 's-1', status: 'active', context: { node_id: 3 } });
                }

                if (url.pathname === '/rest/node') {
                    return Response.json({ items: [NODE] });
                }

                if (url.pathname === '/rest/form') {
                    return Response.json({ items: [{ id: 4410, name: 'Kontaktformular', formType: 'contact' }, { id: 4412, name: 'Newsletter-Anmeldung', formType: 'crm-lead' }] });
                }

                if (url.pathname === '/rest/form/types') {
                    return Response.json({ items: [{ type: 'crm-lead', external: true }] });
                }

                return new Response(null, { status: 404 });
            });

            vi.stubGlobal('fetch', fetchMock);

            return fetchMock;
        }

        it('offers a form picker for a reference field that lists form, and answers with the picked form', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionFormsAndAnswer();

            renderCard(interaction({
                kind: 'form',
                prompt: 'Which form should the page embed?',
                schema: { type: 'object', required: ['form'], properties: { form: { title: 'Form', type: 'object', format: 'context-reference', 'x-reference-types': ['form'] } } },
            }));

            const send = screen.getByRole('button', { name: 'Send' });

            expect(screen.queryByRole('textbox', { name: /Form/ })).not.toBeInTheDocument();
            expect(send).toBeDisabled();

            await user.click(await screen.findByRole('radio', { name: /Newsletter-Anmeldung/ }));
            await user.click(send);

            expect(await sentAnswer(fetchMock)).toEqual({
                values: { form: { type: 'form', id: '4412', node_id: 3, label: 'Newsletter-Anmeldung', external: true } },
            });
        });

        // The form a content module picked, confirmed on a choice (08-workflow-modules.md §8.6).
        const formChoice = interaction({
            kind: 'choice',
            prompt: 'Welches Formular soll die Seite einbetten?',
            options: [
                { id: 'form-4410', label: 'Kontaktformular', reason: 'Fragt Name, E-Mail und Nachricht ab.', ref: { type: 'form', id: '4410', node_id: 3, label: 'Kontaktformular' } },
                { id: 'form-4412', label: 'Newsletter-Anmeldung', ref: { type: 'form', id: '4412', node_id: 3, label: 'Newsletter-Anmeldung', external: true } },
            ],
            recommended: ['form-4410'],
            reference_types: ['form'],
        });

        it('answers a choice with another form picked beside the options as reference, no option selected', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionFormsAndAnswer();

            renderCard(formChoice);

            const [recommended] = screen.getAllByRole('radio');

            expect(recommended).toBeChecked();

            await user.click(within(await screen.findByRole('radiogroup', { name: 'Or pick another form' })).getByRole('radio', { name: /Kontaktformular/ }));

            expect(recommended).not.toBeChecked();

            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: [], reference: { type: 'form', id: '4410', node_id: 3, label: 'Kontaktformular' } });
        });

        it('drops a picked form again when an option is chosen after it', async () => {
            const user = userEvent.setup();
            const fetchMock = stubSessionFormsAndAnswer();

            renderCard(formChoice);

            const picker = await screen.findByRole('radiogroup', { name: 'Or pick another form' });

            await user.click(within(picker).getByRole('radio', { name: /Newsletter-Anmeldung/ }));
            await user.click(within(screen.getByRole('radiogroup', { name: 'Welches Formular soll die Seite einbetten?' })).getByRole('radio', { name: /Newsletter-Anmeldung/ }));
            await user.click(screen.getByRole('button', { name: 'Send' }));

            expect(await sentAnswer(fetchMock)).toEqual({ selected: ['form-4412'] });
        });

        it('shows an option\'s form as a token marked external where it is one', () => {
            stubSessionFormsAndAnswer();
            renderCard(formChoice);

            expect(screen.getByTitle('Newsletter-Anmeldung · External')).toBeInTheDocument();
        });

        it('offers no form picker for a choice without reference_types', () => {
            stubSessionFormsAndAnswer();
            renderCard(interaction({ kind: 'choice', prompt: 'Which one?', options: [{ id: 'a', label: 'A' }] }));

            expect(screen.queryByText('Or pick another form')).not.toBeInTheDocument();
        });
    });

    it('answers an ask_user with the text', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({ kind: 'ask_user', prompt: 'Which audience?' }));

        await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Existing customers');
        await user.click(screen.getByRole('button', { name: 'Send' }));

        expect(await sentAnswer(fetchMock)).toEqual({ text: 'Existing customers' });
    });

    it('is answered once: locked while the answer is on its way, and marked as answered after', async () => {
        const user = userEvent.setup();
        let accept: (response: Response) => void = () => {};
        const fetchMock = vi.fn<typeof fetch>(() => new Promise((resolve) => {
            accept = resolve;
        }));

        vi.stubGlobal('fetch', fetchMock);
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        await user.click(screen.getByRole('button', { name: 'Yes' }));

        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'No' })).toBeDisabled();

        accept(Response.json({ id: 'i-1', status: 'answered' }));

        expect(await screen.findByText('Answered')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('stays locked while the composer sends an answer to it', () => {
        useInteractionDraftStore.getState().lock('i-1', 'sending');
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
        expect(screen.queryByText('Answered')).not.toBeInTheDocument();
    });

    it('shows an error and locks as expired when GenAIx refuses the answer with 410', async () => {
        const user = userEvent.setup();

        stubAnswer(() => Response.json({ type: 't', title: 'Expired', status: 410, genaix_code: 'interaction_expired' }, { status: 410 }));
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        await user.click(screen.getByRole('button', { name: 'Yes' }));

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toMatchObject([
            { messageKey: 'chat.interaction.answerFailed', detailKey: 'errors.genaix.interaction_expired' },
        ]));
        expect(screen.getByText('Expired')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
    });

    it('shows an error and locks as answered when GenAIx already has an answer (409)', async () => {
        const user = userEvent.setup();

        stubAnswer(() => Response.json({ type: 't', title: 'Answered', status: 409, genaix_code: 'interaction_already_answered' }, { status: 409 }));
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        await user.click(screen.getByRole('button', { name: 'Yes' }));

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toMatchObject([
            { messageKey: 'chat.interaction.answerFailed', detailKey: 'errors.genaix.interaction_already_answered' },
        ]));
        expect(screen.getByText('Answered')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
    });

    it('can be answered again after any other failure', async () => {
        const user = userEvent.setup();

        stubAnswer(() => Response.json({ type: 't', title: 'Invalid', status: 422, genaix_code: 'validation_failed' }, { status: 422 }));
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?' }));

        await user.click(screen.getByRole('button', { name: 'Yes' }));

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toHaveLength(1));
        expect(screen.getByRole('button', { name: 'Yes' })).toBeEnabled();
        expect(screen.queryByText('Expired')).not.toBeInTheDocument();
    });

    it('cannot be answered once it has expired', async () => {
        const user = userEvent.setup();
        const fetchMock = stubAnswer();

        renderCard(interaction({ kind: 'ask_user', prompt: 'Which audience?', expires_at: new Date(Date.now() - 1000).toISOString() }));

        expect(screen.getByText('Expired')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeDisabled();

        await user.type(screen.getByRole('textbox', { name: 'Your answer' }), 'Existing customers{Enter}');

        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('locks at the moment it expires', () => {
        vi.useFakeTimers({ now: new Date('2026-10-07T09:23:16Z') });
        renderCard(interaction({ kind: 'confirm', prompt: 'Publish now?', expires_at: '2026-10-07T09:33:16Z' }));

        act(() => vi.advanceTimersByTime(10 * 60_000 - 1));

        expect(screen.getByRole('button', { name: 'Yes' })).toBeEnabled();

        act(() => vi.advanceTimersByTime(1));

        expect(screen.getByRole('button', { name: 'Yes' })).toBeDisabled();
        expect(screen.getByText('Expired')).toBeInTheDocument();
    });
});

describe('ConfirmedSettingsCard', () => {
    it('shows the confirmed settings under their names, read-only, marked as confirmed', () => {
        render(
            <ConfirmedSettingsCard
                settings={[
                    { type: 'setting', key: 'template', value: '17', label: 'Kampagnen-Landingpage' },
                    { type: 'setting', key: 'language', value: 'de', label: '' },
                    { type: 'setting', key: 'audience', value: 'Fachhandel', label: 'Fachhandel' },
                ]}
            />,
            { wrapper: createWrapper() },
        );

        const card = screen.getByRole('region', { name: 'Check settings' });
        const terms = screen.getAllByRole('term').map((term) => term.textContent);
        const values = screen.getAllByRole('definition').map((value) => value.textContent);

        // The setting's name, its raw key where there is none; the wording, its value where there is none.
        expect(terms).toEqual(['Template', 'Language', 'audience']);
        expect(values).toEqual(['Kampagnen-Landingpage', 'de', 'Fachhandel']);
        expect(card).toHaveTextContent('Confirmed');
        expect(screen.queryByRole('button')).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
        expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    });
});

// The session `s-1` on node 3, whose package `corporate` has the one guideline `seo-basics`.
function stubGuidelines() {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
        const url = new URL(String(input), 'http://localhost');

        if (url.pathname === '/rest/proxy/genaix/sessions/s-1') {
            return Response.json({ id: 's-1', context: { node_id: 3, references: [], guidelines: [], connection_ids: [] } });
        }

        if (url.pathname === '/rest/devtools/nodes/3/packages') {
            return Response.json({ items: [{ name: 'corporate' }] });
        }

        if (url.pathname === '/rest/devtools/packages/corporate/files-internal') {
            return Response.json({ items: [{ path: 'guidelines/20_seo-basics.md', name: '20_seo-basics.md', directory: false, size: 0, lastModified: 0 }] });
        }

        return Response.json({ items: [], next_cursor: null });
    }));
}

describe('InteractionCard guidelines', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('names an option\'s guideline the session\'s node no longer has as removed or renamed', async () => {
        stubGuidelines();
        renderCard(interaction({
            kind: 'choice',
            prompt: 'Which guideline should I edit?',
            options: [
                { id: 'o-1', label: 'SEO', ref: { type: 'guideline', id: 'corporate/seo-basics', label: 'SEO basics' } },
                { id: 'o-2', label: 'Tone', ref: { type: 'guideline', id: 'corporate/tone-of-voice', label: 'Tone of voice' } },
            ],
        }));

        expect(await screen.findByText('Tone of voice was removed or renamed')).toBeInTheDocument();
        expect(screen.getByText('SEO basics')).toBeInTheDocument();
    });
});

describe('InteractionCard, a construct request', () => {
    // A choice with the reserved option `request_construct` (`constructRequest.ts`), as proposed to GenAIx.
    const constructRequest = interaction({
        kind: 'choice',
        prompt: 'No construct fits, and you may not create one. How should I go on?',
        options: [
            { id: 'request_construct', label: 'Request construct', ref: { type: 'page', id: '9142', node_id: 3, label: 'Terms of use' } },
            { id: 'continue_without', label: 'Go on without a new construct' },
        ],
        recommended: ['request_construct'],
        run_id: 'r-1',
    });

    const draft: ConstructDraftPart = {
        type: 'construct_draft',
        keyword: 'terms_change_table',
        name: { en: 'Terms change table' },
        parts: [{ keyword: 'heading', name: { en: 'Heading' }, type_id: 1, editable: true, mandatory: false, hidden: false }],
        template: '<table>{{cms.tag.parts.heading}}</table>',
        can_create: true,
    };

    // The CMS answers `POST /rest/task` with `task` (or `taskStatus`), GenAIx the answer.
    function stubCmsAndGenaix(taskStatus = 200) {
        const fetchMock = vi.fn<typeof fetch>(async (input) => (String(input) === '/rest/task'
            ? Response.json({ responseInfo: { responseCode: 'OK' }, task: { id: '31', source: 'manual', type: 'requestConstruct', status: 'open', actions: [] } }, { status: taskStatus })
            : Response.json({ id: 'i-1', status: 'answered' })));

        vi.stubGlobal('fetch', fetchMock);

        return fetchMock;
    }

    const posts = (fetchMock: ReturnType<typeof stubCmsAndGenaix>) => fetchMock.mock.calls
        .filter(([, init]) => init?.method === 'POST')
        .map(([url, init]) => ({ url: String(url), body: JSON.parse(init?.body as string) as unknown }));

    function renderRequest(constructDraft: ConstructDraftPart | undefined = draft) {
        return render(<InteractionCard interaction={constructRequest} sessionId="s-1" constructDraft={constructDraft} />, { wrapper: createWrapper() });
    }

    beforeEach(() => {
        useErrorNotificationStore.setState({ errors: [] });
        useInteractionDraftStore.setState({ drafts: {}, locks: {} });
        vi.stubEnv('VITE_CONSTRUCT_REQUEST_GROUP_ID', '9');
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.unstubAllEnvs();
    });

    it('creates the task for the group first, then answers with the request option', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCmsAndGenaix();

        renderRequest();
        await user.click(screen.getByRole('button', { name: 'Send' }));

        await waitFor(() => expect(posts(fetchMock)).toHaveLength(2));

        const [task, answer] = posts(fetchMock);

        expect(task).toMatchObject({
            url: '/rest/task',
            body: {
                type: 'requestConstruct',
                title: 'Create construct: Terms change table',
                assignee: { type: 'group', id: 9 },
                objects: [{ type: 'page', id: 9142, nodeId: 3, name: 'Terms of use' }],
                externalKey: 'i-1',
                genaix: { instruction: expect.stringContaining('terms_change_table') as unknown },
            },
        });
        expect(answer).toEqual({ url: '/rest/proxy/genaix/sessions/s-1/interactions/i-1', body: { answer: { selected: ['request_construct'] } } });
    });

    it('does not answer when the CMS refuses the task, and can be sent again', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCmsAndGenaix(400);

        renderRequest();
        await user.click(screen.getByRole('button', { name: 'Send' }));

        await waitFor(() => expect(useErrorNotificationStore.getState().errors).toMatchObject([{ messageKey: 'chat.constructRequest.failed' }]));
        expect(posts(fetchMock).map(({ url }) => url)).toEqual(['/rest/task']);
        expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled();
    });

    it('requests nothing and does not answer without a group set up', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCmsAndGenaix();

        // Not set means group 2; a value that is no group id leaves none.
        vi.stubEnv('VITE_CONSTRUCT_REQUEST_GROUP_ID', 'chief-cc');
        renderRequest();
        await user.click(screen.getByRole('button', { name: 'Send' }));

        expect(useErrorNotificationStore.getState().errors).toMatchObject([{ messageKey: 'chat.constructRequest.noGroup' }]);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('requests nothing and does not answer without the draft', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCmsAndGenaix();

        // Not `renderRequest(undefined)`: `undefined` takes the parameter's default, the draft.
        render(<InteractionCard interaction={constructRequest} sessionId="s-1" />, { wrapper: createWrapper() });
        await user.click(screen.getByRole('button', { name: 'Send' }));

        expect(useErrorNotificationStore.getState().errors).toMatchObject([{ messageKey: 'chat.constructRequest.noDraft' }]);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('only answers when the user goes on without a new construct', async () => {
        const user = userEvent.setup();
        const fetchMock = stubCmsAndGenaix();

        renderRequest();
        await user.click(screen.getByRole('radio', { name: /Go on without a new construct/ }));
        await user.click(screen.getByRole('button', { name: 'Send' }));

        await waitFor(() => expect(posts(fetchMock)).toEqual([
            { url: '/rest/proxy/genaix/sessions/s-1/interactions/i-1', body: { answer: { selected: ['continue_without'] } } },
        ]));
    });

    it('gives the composer no answer while the request is chosen, so it cannot skip the task', async () => {
        const user = userEvent.setup();

        stubCmsAndGenaix();
        renderRequest();

        expect(useInteractionDraftStore.getState().drafts['i-1']).toBeUndefined();

        await user.click(screen.getByRole('radio', { name: /Go on without a new construct/ }));

        expect(useInteractionDraftStore.getState().drafts['i-1']).toEqual({ selected: ['continue_without'] });
    });
});
