#!/usr/bin/env python3
"""Compares a GenAIx hand-out in the root of cms-genaix-ui/ with the installed contract, or installs it.

    python3 -I handout.py compare    writes nothing
    python3 -I handout.py install    replaces the contract files and documents, updates INDEX.md's generated parts

Hand-out files are told apart by content, not by name: `llm-full.txt` and `llm-index.txt` have arrived swapped.
"""
import difflib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CONTRACTS = ROOT / '.claude/contracts'
DOCS = CONTRACTS / 'genaix-docs'
HANDOUT = ('openapi.yaml', 'mcp-tools.json', 'llm-full.txt', 'llm-index.txt')
VERSION = r'\d+\.\d+\.\d+(?:-rc\.\d+)?'


def fail(message):
    sys.exit(f'ERROR: {message}')


def read(path):
    # Bytes decoded as they are: read_text would turn CRLF into LF.
    return path.read_bytes().decode('utf-8')


def first(pattern, text, what):
    match = re.search(pattern, text, re.M)
    return match[1] if match else fail(f'{what} not found')


def openapi_version(text):
    return first(rf'^  version: ({VERSION})$', text, 'the version in openapi.yaml')


def load_handout():
    missing = [name for name in HANDOUT if not (ROOT / name).is_file()]
    if missing:
        fail(f'missing in {ROOT}: {", ".join(missing)}')

    openapi, tools, *texts = (read(ROOT / name) for name in HANDOUT)
    full = [text for text in texts if re.search(r'^# File: ', text, re.M)]
    index = [text for text in texts if re.search(r'^## Documents$', text, re.M) and text not in full]
    if len(full) != 1 or len(index) != 1:
        fail('llm-full.txt and llm-index.txt: expected one with "# File:" separators and one with "## Documents"')
    if full[0] is not texts[0]:
        print('NOTE: llm-full.txt and llm-index.txt are swapped; using them by content')

    versions = {
        'openapi.yaml': openapi_version(openapi),
        'mcp-tools.json': json.loads(tools)['version'],
        'index': first(rf'^Contract version: ({VERSION})', index[0], 'the version in the index'),
    }
    if len(set(versions.values())) != 1:
        fail(f'the hand-out mixes versions: {versions}')

    # Names keep their folder with "-" for "/"; blank lines around a document belong to the separator.
    parts = re.split(r'^# File: (.+)$', full[0], flags=re.M)
    names = [name.strip().replace('/', '-') for name in parts[1::2]]
    if len(names) != len(set(names)) or not all(re.fullmatch(r'[\w.-]+\.md', name) for name in names):
        fail(f'unexpected document names: {names}')
    docs = {name: body.strip('\n') + '\n' for name, body in zip(names, parts[2::2])}

    linked = set(re.findall(r'\]\(/[^)]*/md/([^)/]+)\)', index[0]))
    if linked != set(docs):
        fail(f'index and documents differ: {sorted(linked ^ set(docs))}')

    return {'openapi': openapi, 'tools': tools, 'index': index[0], 'docs': docs, 'version': versions['openapi.yaml']}


def changed_lines(old, new):
    diff = difflib.unified_diff(old.splitlines(), new.splitlines(), n=0, lineterm='')
    return sum(1 for line in diff if line[:1] in '+-' and line[:3] not in ('+++', '---'))


def compare(handout):
    old_openapi = read(CONTRACTS / 'openapi.yaml')
    installed = {path.name: read(path) for path in DOCS.glob('*.md') if path.name != 'INDEX.md'}
    print(f'installed {openapi_version(old_openapi)}, hand-out {handout["version"]}\n')
    print(f'openapi.yaml    {changed_lines(old_openapi, handout["openapi"])} lines changed')
    print(f'mcp-tools.json  {changed_lines(read(CONTRACTS / "mcp-tools.json"), handout["tools"])} lines changed\n')

    same = 0
    for name in sorted(installed.keys() | handout['docs'].keys()):
        if name not in installed:
            print(f'NEW      {name}')
        elif name not in handout['docs']:
            print(f'GONE     {name}')
        elif installed[name] != handout['docs'][name]:
            print(f'CHANGED  {name} ({changed_lines(installed[name], handout["docs"][name])} lines)')
        else:
            same += 1
    print(f'{same} of {len(installed)} installed documents are byte-identical')
    if same == 0:
        print('WARNING: none is identical. Check the split before you install.')


def section(text, start, end):
    match = re.search(rf'^{start}\n.*?(?=^{end}$)', text, re.M | re.S)
    return match[0] if match else fail(f'"{start}" up to "{end}" not found')


def updated_index(handout):
    """INDEX.md with the hand-out's document list and version; the reading path and "What changed" are written by hand."""
    text = read(DOCS / 'INDEX.md')
    old = first(rf'^Contract version: ({VERSION})', text, 'the version in INDEX.md')
    documents = re.sub(r'\]\(/[^)]*/md/', '](', section(handout['index'], '## Documents', '## Contracts'))
    text = text.replace(section(text, '## Documents', '## Contracts'), documents)
    text = text.replace(f'Contract version: {old},', f'Contract version: {handout["version"]},')
    return text.replace(f'(contract {old})', f'(contract {handout["version"]})')


def install(handout):
    index = updated_index(handout)
    for path in DOCS.glob('*.md'):
        if path.name != 'INDEX.md' and path.name not in handout['docs']:
            path.unlink()
            print(f'removed {path.name}')
    # Bytes again, so the contracts stay identical to the hand-out.
    (CONTRACTS / 'openapi.yaml').write_bytes(handout['openapi'].encode('utf-8'))
    (CONTRACTS / 'mcp-tools.json').write_bytes(handout['tools'].encode('utf-8'))
    for name, body in handout['docs'].items():
        (DOCS / name).write_bytes(body.encode('utf-8'))
    (DOCS / 'INDEX.md').write_bytes(index.encode('utf-8'))
    print(f'installed {handout["version"]}: 2 contract files, {len(handout["docs"])} documents, INDEX.md (document list, version)')


if __name__ == '__main__':
    commands = {'compare': compare, 'install': install}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        sys.exit(__doc__)
    commands[sys.argv[1]](load_handout())
