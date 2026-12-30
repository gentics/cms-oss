import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { UiProvider } from '@shared/components/ui/provider';

import { readTemplateImport, type TemplateImport, TemplateImportError } from '@/helper/templateImport/templateImport';
import i18n from '@/i18n';
import { TemplateSetNameTakenError } from '@/services/templateSetService/templateSetService';

import { NewTemplateSetDialog } from './NewTemplateSetDialog';

// The real reader, replaced per test for what a ZIP holds.
vi.mock('@/helper/templateImport/templateImport', async (importOriginal) => {
    const original = await importOriginal<typeof import('@/helper/templateImport/templateImport')>();

    return { ...original, readTemplateImport: vi.fn(original.readTemplateImport) };
});

const nordlicht: TemplateImport = {
    file: new File([''], 'nordlicht-release.zip'),
    fileName: 'nordlicht-release.zip',
    templates: ['index.html', 'news/detail.html'],
    shared: ['css/main.css', 'js/app.js', 'img/logo.svg'],
    unassignable: ['README.md', 'data.json'],
    unsupported: 1,
};

// The dialog with the upload limit `maxBytes`, by default GenAIx's 25 MB.
function renderDialog(onImport = vi.fn<(name: string, templateImport: TemplateImport) => Promise<void>>(async () => {}), maxBytes = 26_214_400) {
    const onOpenChange = vi.fn();

    render(<NewTemplateSetDialog open onOpenChange={onOpenChange} maxBytes={maxBytes} onImport={onImport} />, { wrapper: UiProvider });

    return { onOpenChange, onImport };
}

async function openImport(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Import templates' }));
}

const html = new File(['<html></html>'], 'Startseite.html', { type: 'text/html' });
const zip = new File(['zip'], 'nordlicht-release.zip', { type: 'application/zip' });

describe('NewTemplateSetDialog', () => {
    afterEach(async () => {
        vi.mocked(readTemplateImport).mockClear();
        await i18n.changeLanguage('en');
    });

    it('offers the two ways to start, from a briefing not yet', async () => {
        const user = userEvent.setup();
        const { onOpenChange } = renderDialog();

        expect(await screen.findByRole('dialog', { name: 'New template set' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'From a briefing' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'From a briefing' })).toHaveAccessibleDescription('Describe look & feel – get variants of the whole set');
        expect(screen.getByRole('button', { name: 'Import templates' })).toHaveAccessibleDescription('HTML files or a repository ZIP, locked on import');

        await user.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('imports an HTML file: shows it as the one template, names the set after it, and hands on the name and what it holds', async () => {
        const user = userEvent.setup();
        const { onImport } = renderDialog();

        await openImport(user);

        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeDisabled();
        expect(screen.getByText('The file is stored as the set\'s first version.')).toBeInTheDocument();

        await user.upload(screen.getByLabelText('Template file'), html);

        const overview = await screen.findByRole('region', { name: 'Import overview · Startseite.html' });

        expect(within(overview).getByText('Startseite.html')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Startseite');

        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(onImport).toHaveBeenCalledWith('Startseite', { file: html, fileName: 'Startseite.html', templates: ['Startseite.html'], shared: [], unassignable: [], unsupported: 0 });
    });

    it('shows what a ZIP holds: templates, shared resources with their types, the rest, and the files left out', async () => {
        const user = userEvent.setup();

        vi.mocked(readTemplateImport).mockResolvedValueOnce(nordlicht);
        renderDialog();
        await openImport(user);

        await user.upload(screen.getByLabelText('Template file'), zip);

        const overview = await screen.findByRole('region', { name: 'Import overview · nordlicht-release.zip' });
        const row = (term: string) => within(overview).getByText(term).closest('div');

        expect(row('Templates found')).toHaveTextContent('2');
        expect(row('index.html')).toHaveTextContent('Template');
        expect(row('news/detail.html')).toHaveTextContent('Stored, not shown as a template');
        expect(row('Shared resources')).toHaveTextContent('3 · css, js, svg');
        expect(row('Not assignable')).toHaveTextContent('2 · README.md …');
        expect(within(overview).getByText('1 file in the ZIP is password-protected or uses an unsupported compression and was left out')).toBeInTheDocument();
        expect(within(overview).queryByText(/hashed/)).not.toBeInTheDocument();
    });

    it('refuses an import with file names not allowed, lists the first five and offers the drop tile again', async () => {
        const user = userEvent.setup();
        const { onImport } = renderDialog();

        vi.mocked(readTemplateImport).mockRejectedValueOnce(new TemplateImportError('names', ['Über uns.html', 'a b.css', 'c d.css', 'e f.css', 'g h.css', 'i j.css', 'k l.css']));
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), zip);

        const alert = await screen.findByRole('alert');

        expect(alert).toHaveTextContent('7 file names are not allowed. Use only A–Z, a–z, 0–9, dots, hyphens and underscores, in folder names too.');
        expect(within(alert).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Über uns.html', 'a b.css', 'c d.css', 'e f.css', 'g h.css', 'and 2 more']);
        expect(screen.getByRole('button', { name: 'Drop HTML files or a ZIP' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeDisabled();
        expect(onImport).not.toHaveBeenCalled();
    });

    it('says in German which HTML file has a name not allowed, and takes it once renamed', async () => {
        const user = userEvent.setup();

        await i18n.changeLanguage('de');
        renderDialog();
        await user.click(await screen.findByRole('button', { name: 'Templates importieren' }));
        await user.upload(screen.getByLabelText('Template-Datei'), new File(['<html></html>'], 'Über uns.html', { type: 'text/html' }));

        const alert = await screen.findByRole('alert');

        expect(alert).toHaveTextContent('1 Dateiname ist nicht erlaubt.');
        expect(within(alert).getByText('Über uns.html')).toBeInTheDocument();

        await user.upload(screen.getByLabelText('Template-Datei'), new File(['<html></html>'], 'Ueber-uns.html', { type: 'text/html' }));

        expect(await screen.findByRole('region', { name: 'Import-Übersicht · Ueber-uns.html' })).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('keeps a name already given', async () => {
        const user = userEvent.setup();
        const { onImport } = renderDialog();

        await openImport(user);
        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Agentur-Relaunch');
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(onImport).toHaveBeenCalledWith('Agentur-Relaunch', expect.anything());
    });

    it('asks for a name before importing', async () => {
        const user = userEvent.setup();
        const { onImport } = renderDialog();

        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });
        await user.clear(screen.getByRole('textbox', { name: 'Name' }));
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(onImport).not.toHaveBeenCalled();
        expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
        expect(screen.getByRole('textbox', { name: 'Name' })).toBeInvalid();

        await user.type(screen.getByRole('textbox', { name: 'Name' }), 'X');

        expect(screen.getByRole('textbox', { name: 'Name' })).toBeValid();
    });

    it('refuses another file type with an error toast and keeps what was read', async () => {
        const user = userEvent.setup({ applyAccept: false });

        renderDialog();
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });

        await user.upload(screen.getByLabelText('Template file'), new File([''], 'CI-Handbuch.pdf'));

        expect(await screen.findByText('CI-Handbuch.pdf was not attached')).toBeInTheDocument();
        expect(screen.getByText('Only .zip, .html or .htm')).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Import overview · Startseite.html' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeEnabled();
    });

    it.each([
        ['unreadable', 'The file cannot be read'],
        ['noHtml', 'No HTML file found – a template set needs at least one'],
    ] as const)('says why a ZIP cannot be imported (%s) and offers the drop tile again', async (problem, text) => {
        const user = userEvent.setup();

        vi.mocked(readTemplateImport).mockRejectedValueOnce(new TemplateImportError(problem));
        renderDialog();
        await openImport(user);

        await user.upload(screen.getByLabelText('Template file'), zip);

        expect(await screen.findByRole('alert')).toHaveTextContent(text);
        expect(screen.getByRole('button', { name: 'Drop HTML files or a ZIP' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeDisabled();
    });

    // A file of `size` bytes without its content; an HTML file is not read, so only its size counts.
    function fileOfSize(name: string, size: number) {
        const file = new File(['<html></html>'], name, { type: 'text/html' });

        Object.defineProperty(file, 'size', { value: size });

        return file;
    }

    it('refuses a file above 25 MB with an error toast naming its size, and keeps what was read', async () => {
        const user = userEvent.setup();

        renderDialog();
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });

        await user.upload(screen.getByLabelText('Template file'), fileOfSize('Riesig.html', 26_214_401 + 5 * 1_048_576));

        expect(await screen.findByText('Riesig.html was not attached')).toBeInTheDocument();
        expect(screen.getByText('It is 30.0 MB; files can be up to 25 MB.')).toBeInTheDocument();
        expect(screen.getByRole('region', { name: 'Import overview · Startseite.html' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeEnabled();
    });

    it('refuses a file above the limit it is given, naming that limit', async () => {
        const user = userEvent.setup();

        renderDialog(undefined, 10_485_760);
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), fileOfSize('Gross.html', 12_582_912));

        expect(await screen.findByText('Gross.html was not attached')).toBeInTheDocument();
        expect(screen.getByText('It is 12.0 MB; files can be up to 10 MB.')).toBeInTheDocument();

        await user.upload(screen.getByLabelText('Template file'), fileOfSize('Grenze.html', 10_485_760));

        expect(await screen.findByRole('region', { name: 'Import overview · Grenze.html' })).toBeInTheDocument();
    });

    it('takes a file of exactly 25 MB', async () => {
        const user = userEvent.setup();

        renderDialog();
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), fileOfSize('Grenze.html', 26_214_400));

        expect(await screen.findByRole('region', { name: 'Import overview · Grenze.html' })).toBeInTheDocument();
        expect(screen.queryByText('Grenze.html was not attached')).not.toBeInTheDocument();
    });

    it('names the sizes in German', async () => {
        const user = userEvent.setup();

        await i18n.changeLanguage('de');
        renderDialog();
        await user.click(await screen.findByRole('button', { name: 'Templates importieren' }));
        await user.upload(screen.getByLabelText('Template-Datei'), fileOfSize('Riesig.html', 31_500_000));

        expect(await screen.findByText('Die Datei ist 30,0 MB groß; erlaubt sind bis zu 25 MB.')).toBeInTheDocument();
    });

    it('takes a file dropped on it', async () => {
        const user = userEvent.setup();
        const { onImport } = renderDialog();
        await openImport(user);

        fireEvent.drop(screen.getByRole('button', { name: 'Drop HTML files or a ZIP' }), { dataTransfer: { types: ['Files'], files: [html] } });

        expect(await screen.findByRole('region', { name: 'Import overview · Startseite.html' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(onImport.mock.calls[0]![1]).toMatchObject({ fileName: 'Startseite.html' });
    });

    it('shows the file being analysed until it is read', async () => {
        const user = userEvent.setup();
        let resolve!: (result: TemplateImport) => void;

        vi.mocked(readTemplateImport).mockReturnValueOnce(new Promise((resolveRead) => {
            resolve = resolveRead;
        }));
        renderDialog();
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), zip);

        expect(await screen.findByRole('region', { name: 'nordlicht-release.zip · analysing' })).toHaveAttribute('aria-busy', 'true');
        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeDisabled();

        resolve(nordlicht);

        expect(await screen.findByRole('region', { name: 'Import overview · nordlicht-release.zip' })).toBeInTheDocument();
    });

    it('disables "Import & lock" while the import runs', async () => {
        const user = userEvent.setup();
        let finish!: () => void;

        renderDialog(vi.fn(() => new Promise<void>((resolve) => {
            finish = resolve;
        })));
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        expect(screen.getByRole('button', { name: 'Import & lock' })).toBeDisabled();

        finish();

        await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Import & lock' })).toBeEnabled());
    });

    it('marks the name as taken when another set has it, until it is changed', async () => {
        const user = userEvent.setup();

        renderDialog(vi.fn(async (name: string) => {
            throw new TemplateSetNameTakenError(name);
        }));
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        const name = screen.getByRole('textbox', { name: 'Name' });

        await vi.waitFor(() => expect(name).toBeInvalid());
        expect(name).toHaveAccessibleDescription('A template set with this name exists already.');
        expect(name).toHaveFocus();
        expect(screen.getByRole('region', { name: 'Import overview · Startseite.html' })).toBeInTheDocument();

        await user.type(name, '-2');

        expect(name).toBeValid();
        expect(screen.queryByText('A template set with this name exists already.')).not.toBeInTheDocument();
    });

    it('stays as it is when the import fails for another reason, to try again', async () => {
        const user = userEvent.setup();

        renderDialog(vi.fn(async () => {
            throw new TypeError('Failed to fetch');
        }));
        await openImport(user);
        await user.upload(screen.getByLabelText('Template file'), html);
        await screen.findByRole('region', { name: /^Import overview/ });
        await user.click(screen.getByRole('button', { name: 'Import & lock' }));

        await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Import & lock' })).toBeEnabled());
        expect(screen.getByRole('textbox', { name: 'Name' })).toBeValid();
        expect(screen.getByRole('region', { name: 'Import overview · Startseite.html' })).toBeInTheDocument();
    });

    it('says in German that the name is taken', async () => {
        const user = userEvent.setup();

        await i18n.changeLanguage('de');
        renderDialog(vi.fn(async (name: string) => {
            throw new TemplateSetNameTakenError(name);
        }));
        await user.click(await screen.findByRole('button', { name: 'Templates importieren' }));
        await user.upload(screen.getByLabelText('Template-Datei'), html);
        await screen.findByRole('region', { name: /Startseite\.html/ });
        await user.click(screen.getByRole('button', { name: 'Importieren & sperren' }));

        expect(await screen.findByText('Ein Template-Set mit diesem Namen gibt es schon.')).toBeInTheDocument();
    });

    it('goes back to the two ways to start', async () => {
        const user = userEvent.setup();

        renderDialog();
        await openImport(user);
        await user.click(screen.getByRole('button', { name: 'Back' }));

        expect(screen.getByRole('button', { name: 'Import templates' })).toBeInTheDocument();
    });

    it('speaks German', async () => {
        const user = userEvent.setup();

        await i18n.changeLanguage('de');
        renderDialog();
        await user.click(await screen.findByRole('button', { name: 'Templates importieren' }));

        expect(screen.getByRole('dialog', { name: 'Neues Template-Set' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Importieren & sperren' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'HTML-Dateien oder ein ZIP ablegen' })).toHaveAccessibleDescription('oder klicken zum Auswählen');
    });
});
