import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';
import type { MessagePart, UnknownPart } from '@shared/services/apiService/genaix/types';

import { PartRenderer } from './MessageParts';

import '@/i18n';

function renderPart(part: MessagePart | UnknownPart) {
    return render(<PartRenderer part={part} sessionId="s-1" />, { wrapper: UiProvider });
}

describe('PartRenderer', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('renders a text part', () => {
        renderPart({ type: 'text', format: 'plain', text: 'Ich habe die Aktualisierung gelesen.' });

        expect(screen.getByText('Ich habe die Aktualisierung gelesen.')).toBeInTheDocument();
    });

    it('renders a status note with its kind', () => {
        renderPart({ type: 'status_note', kind: 'warning', text: 'Saved a snapshot for comparison.' });

        expect(screen.getByText('Saved a snapshot for comparison.')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'Warning' })).toBeInTheDocument();
    });

    it('renders a tree view as a card with its nodes', () => {
        renderPart({ type: 'tree_view', label: 'Candidate folders', nodes: [{ id: '3', label: 'Acme GmbH', type: 'node', children: [{ id: '42', label: 'Richtlinien', type: 'folder', children: [] }] }] });

        const card = screen.getByRole('region', { name: 'Candidate folders' });

        expect(within(card).getByRole('checkbox', { name: 'Acme GmbH' })).toBeInTheDocument();
        expect(within(card).getByRole('checkbox', { name: 'Richtlinien' })).toBeInTheDocument();
    });

    it('renders a selectable list with its items', () => {
        renderPart({ type: 'selectable_list', label: 'Which template?', multi: false, items: [{ id: 'tpl-17', label: 'Kampagnen-Landingpage', description: 'Hero, text columns, form embed.' }] });

        expect(screen.getByRole('radio', { name: /Kampagnen-Landingpage/ })).toBeInTheDocument();
        expect(screen.getByText('Hero, text columns, form embed.')).toBeInTheDocument();
    });

    it('shows a form as a form token, and says when it is an external one', () => {
        const { container } = renderPart({
            type: 'selectable_list',
            label: 'Forms',
            multi: false,
            items: [
                { id: '4410', label: 'Contact', ref: { type: 'form', id: '4410', node_id: 3, label: 'Contact form' } },
                { id: '4412', label: 'Newsletter', ref: { type: 'form', id: '4412', node_id: 3, label: 'Newsletter sign-up', external: true } },
            ],
        });

        expect(container.querySelectorAll('.lucide-clipboard-list')).toHaveLength(2);
        expect(screen.getByTitle('Contact form')).toBeInTheDocument();
        expect(screen.getByTitle('Newsletter sign-up · External')).toHaveTextContent('Newsletter sign-upExternal');
    });

    it('shows a group and a user as their own tokens', () => {
        const { container } = renderPart({
            type: 'selectable_list',
            label: 'Groups',
            multi: false,
            items: [
                { id: 'g31', label: 'Chief Content Creator', ref: { type: 'group', id: '31', label: 'Chief Content Creator' } },
                { id: 'u1342', label: 'Sophie Kaiser', ref: { type: 'user', id: '1342', label: 'Sophie Kaiser' } },
            ],
        });

        expect(container.querySelectorAll('.lucide-users')).toHaveLength(1);
        expect(container.querySelectorAll('.lucide-user')).toHaveLength(1);
        expect(container.querySelectorAll('.lucide-at-sign')).toHaveLength(0);
    });

    it('renders a properties list as label and value, a reference as its token, and null as a dash', () => {
        renderPart({
            type: 'properties_list',
            label: 'Derived settings',
            items: [
                { key: 'folder', label: 'Folder', value: 'Richtlinien', ref: { type: 'folder', id: '42', node_id: 3 } },
                { key: 'language', label: 'Language', value: 'de' },
                { key: 'publish_at', label: 'Publish at', value: null },
            ],
        });

        const card = screen.getByRole('region', { name: 'Derived settings' });
        const terms = within(card).getAllByRole('term').map((term) => term.textContent);
        const values = within(card).getAllByRole('definition').map((value) => value.textContent);

        expect(terms).toEqual(['Folder', 'Language', 'Publish at']);
        expect(values).toEqual(['Richtlinien', 'de', '–']);
    });

    it('renders an image grid with every image', () => {
        renderPart({ type: 'image_grid', label: 'Hero images', items: [{ id: 'img-1', url: '/img/1.jpg', alt: 'Campaign visual' }, { id: 'img-2', url: '/img/2.jpg' }] });

        expect(screen.getByRole('img', { name: 'Campaign visual' })).toHaveAttribute('src', '/img/1.jpg');
        expect(screen.getByRole('img', { name: 'Image 2' })).toHaveAttribute('src', '/img/2.jpg');
    });

    it('renders a table with its columns and rows', () => {
        renderPart({ type: 'table', label: 'Pages', columns: [{ key: 'page', label: 'Page' }], rows: [{ page: 'Garantiebedingungen' }] });

        expect(screen.getByRole('columnheader', { name: 'Page' })).toBeInTheDocument();
        expect(screen.getByRole('cell', { name: 'Garantiebedingungen' })).toBeInTheDocument();
    });

    it('renders a page structure with the status of every block, not by colour alone', () => {
        renderPart({
            type: 'page_structure',
            label: 'Seitenstruktur',
            page_ref: { type: 'page', id: 9142, name: 'Neue Nutzungsbedingungen ab Q3' },
            blocks: [
                { id: 'content_1', construct_keyword: 'hero_teaser', label: 'Hero', status: 'created', tag_keyword: 'content_1' },
                { id: 'content_3', construct_keyword: 'quote_block', label: 'Widerrufsbelehrung', status: 'planned', verbatim: true },
            ],
        });

        const blocks = screen.getAllByRole('listitem');

        expect(blocks[0]).toHaveTextContent('Hero');
        expect(blocks[0]).toHaveTextContent('Created');
        expect(blocks[1]).toHaveTextContent('Planned');
        expect(within(blocks[1]!).getByRole('img', { name: 'Word for word' })).toBeInTheDocument();
        expect(screen.getByText('Neue Nutzungsbedingungen ab Q3')).toBeInTheDocument();
    });

    it('says a tag type was drafted, with its name, and folds its details away until opened', async () => {
        renderPart({
            type: 'construct_draft',
            keyword: 'terms_change_table',
            name: { de: 'Aenderungstabelle', en: 'Terms change table' },
            parts: [{ keyword: 'heading', name: { en: 'Heading' }, type_id: 1, editable: true, mandatory: true }],
            template: '<table>{{cms.tag.parts.heading}}</table>',
            validation: { ok: true, issues: [{ severity: 'warning', message: 'Set a default row count.', line: 3 }] },
        });

        const card = screen.getByRole('region', { name: 'New tag type' });

        expect(card).toHaveTextContent('Terms change tableNot created yet1 finding');
        expect(screen.getByText('Set a default row count.')).not.toBeVisible();

        const details = screen.getByRole('button', { name: 'Details' });

        expect(details).toHaveAttribute('aria-expanded', 'false');
        await userEvent.click(details);

        expect(screen.getByText('terms_change_table')).toBeVisible();
        expect(screen.getByRole('list', { name: 'Parts' })).toHaveTextContent('HeadingheadingRequired');
        expect(screen.getByText('The template is valid')).toBeVisible();
        expect(screen.getByRole('img', { name: 'Warning' })).toBeInTheDocument();
        expect(screen.getByText('Set a default row count.')).toBeVisible();

        // The template is folded once more until opened.
        const template = screen.getByRole('button', { name: 'Template' });

        expect(screen.getByText('<table>{{cms.tag.parts.heading}}</table>')).not.toBeVisible();
        await userEvent.click(template);
        expect(screen.getByText('<table>{{cms.tag.parts.heading}}</table>')).toBeVisible();
    });

    it('says a tag type was created once the CMS has it (created_ref)', () => {
        renderPart({
            type: 'construct_draft',
            keyword: 'digi_countdown',
            name: { en: 'DIGI Bonus Countdown' },
            parts: [],
            template: '<div></div>',
            validation: { ok: true, issues: [] },
            created_ref: { type: 'construct', id: 412 },
        });

        expect(screen.getByRole('region', { name: 'New tag type' })).toHaveTextContent('DIGI Bonus CountdownCreated');
    });

    it('says when a construct draft\'s template is not valid, and lists no findings it does not have', async () => {
        renderPart({ type: 'construct_draft', keyword: 'teaser', name: { en: 'Teaser' }, parts: [], template: '{{#if}}', validation: { ok: false, issues: [] } });

        await userEvent.click(screen.getByRole('button', { name: 'Details' }));

        expect(screen.getByText('The template is not valid')).toBeVisible();
        expect(screen.queryByRole('list', { name: 'Validation' })).not.toBeInTheDocument();
    });

    it('renders an API call log collapsed to the number of calls, opened with each call', async () => {
        renderPart({ type: 'api_call_log', label: 'Create construct digi_countdown', calls: [{ method: 'POST', path: '/rest/construct?nodeId=3', summary: 'Create construct', status: 200 }] });
        const toggle = within(screen.getByRole('region', { name: 'Create construct digi_countdown' })).getByRole('button', { name: '1 CMS call' });

        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('cell', { name: 'Create construct' })).not.toBeInTheDocument();

        await userEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('cell', { name: 'POST /rest/construct?nodeId=3' })).toBeVisible();
        expect(screen.getByRole('cell', { name: '200' })).toBeVisible();
        expect(screen.getByRole('cell', { name: 'Create construct' })).toBeVisible();
    });

    it('says how many calls of an API call log failed while it is collapsed', () => {
        renderPart({
            type: 'api_call_log',
            calls: [
                { method: 'GET', path: '/rest/construct/88', summary: 'Read construct', status: 200 },
                { method: 'PUT', path: '/rest/construct/88', summary: 'Update template', status: 409 },
            ],
        });

        expect(screen.getByRole('button', { name: '2 CMS calls · 1 failed' })).toHaveAttribute('aria-expanded', 'false');
    });

    it('renders a citation collapsed to "Sources", opened with its marker and the highlighted passage as text, not as HTML', async () => {
        const { container } = renderPart({
            type: 'citation',
            refs: [{ marker: '[1]', ref: { type: 'page', id: '8871', label: 'Garantiebedingungen' }, snippet: 'ab einem Warenwert von <em>35 Euro</em> <img src=x onerror=alert(1)>kostenfrei' }],
        });
        const toggle = screen.getByRole('button', { name: 'Sources' });

        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        expect(screen.getByText('Garantiebedingungen')).not.toBeVisible();

        await userEvent.click(toggle);

        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByText('Garantiebedingungen')).toBeVisible();
        expect(screen.getByText('[1]')).toBeInTheDocument();
        expect(screen.getByText('Garantiebedingungen')).toBeInTheDocument();
        expect(container.querySelector('mark')).toHaveTextContent('35 Euro');
        expect(container.querySelector('img')).toBeNull();
    });

    it('renders a file reference as a download link into the session', () => {
        renderPart({ type: 'file_ref', file_id: 'f-1', name: 'page-draft-9142.json' });

        expect(screen.getByRole('link', { name: /page-draft-9142\.json/ })).toHaveAttribute('href', '/rest/proxy/genaix/sessions/s-1/files/f-1/content');
    });

    it('shows a design revision by the UnknownPart rule, as its text (Design Studio not built yet)', () => {
        renderPart({ type: 'design_revision', revision_id: 'r0004-7f3a', package: 'design-pkg', path: 'revisions/r0004-7f3a', status: 'verified', text: 'Revision r0004-7f3a, verified.' });

        expect(screen.getByText('Revision r0004-7f3a, verified.')).toBeInTheDocument();
    });

    describe('a part type outside the registry (contract `UnknownPart`)', () => {
        it('shows its text', () => {
            renderPart({ type: 'chart_v2', text: 'Three pages changed this week.', series: [1, 2, 3] });

            expect(screen.getByText('Three pages changed this week.')).toBeInTheDocument();
        });

        it('shows nothing without text, and no JSON', () => {
            const { container } = renderPart({ type: 'chart_v2', series: [1, 2, 3] });

            expect(container).toBeEmptyDOMElement();
        });
    });

    it('falls back to the UnknownPart rule when a known part has a shape it cannot render', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        // `rows` holds no objects: the table cannot read its cells.
        const { container } = renderPart({ type: 'table', columns: [{ key: 'a', label: 'A' }], rows: [null] } as unknown as MessagePart);

        expect(container).toBeEmptyDOMElement();
    });
});
