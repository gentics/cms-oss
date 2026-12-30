---
name: contract-update
description: Installs a new GenAIx contract hand-out (openapi.yaml, mcp-tools.json, llm-full.txt, llm-index.txt in the root of cms-genaix-ui) into .claude/contracts, then updates INDEX.md, the rules, the generated API types and the code the build needs. Use when a new contract version (rc.x) has arrived, when those four files lie untracked in cms-genaix-ui, or when asked to update, upgrade or install the contract. Not for changing the contract itself - contracts come only from the hand-out.
---

# Contract Update Workflow

The contract files come only from the hand-out. Never edit `openapi.yaml`, `mcp-tools.json` or a
document in `genaix-docs/` by hand, and never regenerate types from a local change. `INDEX.md` is
the one file there that is ours.

All commands run in `cms-genaix-ui/`. Work the phases in order.

## 1. Compare, before anything is written

Settle the branch and ticket first (`00-workflow.md`); if the user names none, ask.

```bash
python3 -I .claude/skills/contract-update/scripts/handout.py compare
```

It checks that the four files belong together (one version; the two `llm-*` files are told apart by
content, they have arrived swapped) and lists new, gone and changed documents. Stop and ask if:

- it ends with `ERROR`, or warns that no document is byte-identical;
- the hand-out's version is older than the installed one, or the same but with changes nobody
  announced (a revised draft of the same version is possible: say so).

## 2. Read what changed

The versions may skip one (rc.8 to rc.10): read the changelog entry of **every** version since the
installed one, in both contract files. They are authoritative.

```bash
diff -U2 .claude/contracts/openapi.yaml openapi.yaml
diff .claude/contracts/mcp-tools.json mcp-tools.json
```

If the `openapi.yaml` diff is too large to read, read the changelog entries and then the diff of
each schema they name. The documents are easier to read after the install, with `git diff`.

## 3. Install

```bash
python3 -I .claude/skills/contract-update/scripts/handout.py install
python3 -I .claude/skills/contract-update/scripts/handout.py compare   # expect 0 lines, all identical
```

It replaces the contract files and documents, removes documents the hand-out no longer has, and
updates the document list and version in `INDEX.md`. If the installed files have uncommitted
changes, show them and ask first: the install overwrites them.

## 4. Update what is written by hand

- **`.claude/contracts/genaix-docs/INDEX.md`**: a new "What changed since `<old>`" paragraph with
  the passages that changed, on top; the previous one becomes "What changed from … to …". Take the
  section numbers from `git diff` and the headings, not from memory.
- **`.claude/rules/genaix-contracts.md`**:
  - title, basis and "What changed since" lines name the new version;
  - a "Since rc.x" entry per version with what the UI must do or must not do, with its source;
  - older entries the new version contradicts are corrected, not left beside the new one;
  - "Local mock": which versions the checkout and the OpenShift stack serve (`git -C
    ../../api-contract branch -a`, `deploy-openshift-README.md`). Do not fetch or switch it.

## 5. Types and code

```bash
(cd libs/shared && npm run generate:api)
npm run typecheck
```

- Fix what no longer compiles. A new `GenaixCode` always fails in
  `libs/shared/src/helper/errorMapper/errorMapper.ts`: add it there, a text under `errors.genaix` in
  both `libs/shared/src/i18n/locales/{en,de}/common.json`, and a case in `errorMapper.test.ts`.
- Search comments and READMEs for statements the new version made wrong
  (`grep -rnE 'contract (has|says)|rc\.[0-9]+' apps libs --include='*.ts*' --include='README.md'`)
  and correct them.
- **Optional members and changed behaviour do not fail the build.** Go through the changelog entries
  one by one and check in the code whether the UI relies on the old behaviour or has a stopgap the
  new version replaces. Report these with file and line. Build them only if the user asks: they are
  their own tickets.

## 6. Verify

ESLint on the changed files, then `npm run check`. If the user runs the tests themselves, run only
the static checks, name the commands left to run, and do not claim that tests pass.

## 7. Report

- **Installed**: from which version to which, and that `compare` shows everything identical.
- **Adapted**: the code that had to change.
- **Follow-ups**: what the new version makes possible, necessary or wrong in the UI, with file and
  line, the ones that break against the new version first.
- **Open**: what was not run or not confirmed.

Then ask whether to delete the four hand-out files in the root; they do not belong in a commit.
Commit only on request, the contract (`.claude/`) and the code adaptation as two commits.
