# Design Studio: use cases

Each use case below follows the user story "Design Studio Flow" (2026-12-01) as a sequence of
GenAIx API calls and the events a client sees, using only routes and events of `openapi.yaml`
(since `1.0.0-rc.7`; fixed triggers and shared sets since `1.0.0-rc.8`). The new shapes are `SessionContext.design_target`, the `design_revision`
part, the `design_revision` and `design_region` reference types and the optional `revision_id` on
`preview.updated` (`10-design-studio.md` §3, `03-genaix-api.md` §3.2).

One workflow module carries the work: `design_create`. It is listed in `GET /workflows` only for
users with template rights. Its runs work in the session's branch (`10-design-studio.md` §3.2).

What does not change:
- a message starts a run;
- a plan is executed and gated (`03-genaix-api.md` §4, §5.3); since `1.0.0-rc.8` a Design Studio
  session has its design plan from creation (`done`), and every message is a direct revision of it
  whose run starts at once, so the Design Studio never accepts a plan;
- questions are interactions (§9);
- the stream is replayable (§6.1).

What the Design Studio does without GenAIx, through the CMS API:
- the decomposition editor;
- sending a set to review and the review link;
- signing off;
- duplicating a published set.

It tells GenAIx about a change with a message naming the new version: since `1.0.0-rc.8` in a
`design_action` part (`10-design-studio.md` §2.1), before that as a `design_revision` reference.

| Step of the user story | GenAIx API |
|---|---|
| New set, import | `POST /sessions` with the target; the Design Studio writes the import as the first revision (§1), or uploads it in a message |
| New set, briefing | a message with the briefing text and uploaded assets (§2) |
| Iterate on a variant | a message (§2) |
| Send to review, mark as reviewed | the Design Studio, through the CMS API (§2) |
| Decompose with AI, "propose the rest" | a message with `design_action` `decompose` or `propose_rest` (§3) |
| Decompose by hand, correct | the Design Studio, through the CMS API (§3) |
| Save | a message with `design_action` `save` naming the decomposition revision; no confirmation (§4) |
| Run checks | the design plan's `release` transition, from any user's session on the branch (§5) |
| Publish templates | the plan's `publish` transition (§6) |
| Duplicate as draft | a new session on a new branch (§7) |

## 1. Import (the main path)

The designer drops finished templates; GenAIx freezes them as they are.

```mermaid
sequenceDiagram
    actor D as Designer
    participant UI@{ "type": "boundary" } as Design Studio
    participant G@{ "type": "control" } as GenAIx
    participant C@{ "type": "entity" } as CMS
    D->>UI: New template set, import, drop a ZIP
    UI->>G: POST /sessions (workflow design_create, context.design_target)
    UI->>G: POST /sessions/{id}/files (the ZIP, mode source)
    UI->>G: POST /sessions/{id}/messages (text + file_ref)
    G->>C: Write version 1 of the set, files byte-identical, hashes recorded
    G-->>UI: part design_revision (status reviewed, "Imported ‹file›")
    G-->>UI: text "Nothing was changed"
```

1. `POST /sessions` with `workflow: "design_create"` and `context.design_target`
   (`{branch_id, node_id}`). A design module without a target is `422 design_target_required`.
   Since `1.0.0-rc.8` the session has its design plan from creation, in status `done`.

   **Without GenAIx (since `1.0.0-rc.8`):** the Design Studio may read the ZIP itself and write it
   as the set's first revision through the CMS API (`12-design-studio-files.md` §4), every file in
   `locked_files`. Steps 2 to 4 are then not needed; the next step is §3 or §4 on that revision.
2. `POST /sessions/{id}/files` with the ZIP or HTML files (`mode: source`), then a message whose
   parts are a `text` part and a `file_ref` part naming each upload.
3. The run reads the files, records their page types, shared resources and files it could not
   assign, and writes version 1 of the set to the CMS (`12-design-studio-files.md`). The imported
   files stay **byte-identical**; their hashes go into the decomposition as `locked_files`.
4. The run ends with a `design_revision` part, `status: reviewed`, label "Imported ‹file›": an
   import is signed off at once. Its text says that nothing was changed.

A later step that would change a locked file is not made; the run reports it as a finding.

## 2. Briefing, variants, review and sign-off

1. The designer creates a session as in §1 and sends a message: a `text` part with the name,
   brand colour, page types and briefing, `file_ref` parts for uploaded assets (`mode: source`),
   and the number of variants (2 or 3).
2. The run generates every variant for every page type with test content and writes version 1
   ("n variants generated"). Its `design_revision` part has `status: draft` and lists the
   variants.
3. **Iterate.** The designer switches variant, page type or viewport in the Design Studio and
   asks for changes in a message ("rounder", "smaller hero", a hex colour; a `file_ref` as a base
   or as a source). The run changes the design tokens of the active variant for the whole set and
   writes a new version; the answer starts "Updated: …".
4. **Send to review** and **mark as reviewed** happen in the Design Studio, through the CMS API:
   the set becomes `in_review`, then `reviewed` with exactly one variant, which freezes it. The
   Design Studio tells GenAIx with a message naming that version as a `design_revision` reference.

## 3. Decompose

The frozen set is decomposed into tag types. The designer does it by hand in the Design Studio's
editor, which writes the decomposition through the CMS API (`12-design-studio-files.md` §3), or
asks GenAIx for a proposal.

- **"Decompose" with AI:** a message with a `design_action` part, `action: decompose` and the
  `revision_id` to start from (since `1.0.0-rc.8`; before, a message asking for it).
- **"AI: propose the rest":** `action: propose_rest`, only for the areas no tag type covers yet.

Neither asks for an acceptance: the run writes a design revision and no CMS object.

The run reads the frozen set and the current decomposition, and writes a new version with the
proposed tag types added:
- each one with a confidence, a reason and the state "to be reviewed";
- a proposed target per block: an existing tag type with its binding, a new design tag type, an
  integration, or a missing integration.

It never changes a tag type the designer made or confirmed, and writes no CMS object. The
`design_revision` part reports the new version with `status: decomposed`.

The designer reviews in the editor: maps each tag type, corrects boundaries, splits, combines,
links spots with the same structure and confirms. A comment on an area is a message with a
`reference` part of type `design_region`.

## 4. Save

```mermaid
sequenceDiagram
    actor D as Designer
    participant UI@{ "type": "boundary" } as Design Studio
    participant G@{ "type": "control" } as GenAIx
    participant C@{ "type": "entity" } as CMS
    D->>UI: Save (the UI shows "3 tag types are not confirmed yet" itself)
    UI->>G: POST /sessions/{id}/messages (design_action save, revision_id)
    G->>C: Build in the branch: tag types, templates, portal templates
    G-->>UI: plan.updated (items done), tool events
    G-->>UI: part design_revision (saved), text
```

1. The Design Studio sends a message with a `design_action` part, `action: save` and the
   decomposition's `revision_id` (since `1.0.0-rc.8`). The message is a direct revision of the
   session's design plan, and its execute run starts at once.
2. The run reads that version and checks that the branch can hold it. A mapping the branch cannot
   hold (a folder link of an existing template, a localized template) is refused before any write,
   naming what to change.
3. The `save` action is the designer's acceptance, so the run asks no `confirm` (since
   `1.0.0-rc.8`). Before the click, the Design Studio shows what it knows itself, such as the tag
   types not confirmed yet. A write that a free-text message leads to still asks one `confirm`.
4. It builds all of the decomposition in the branch, reviewed or not:
   - tag types first, then one template per page type;
   - then one portal template per integration block, with one block per state.

   Each object is an item of the session's plan (kinds `construct`, `template`,
   `portal_implementation`).
5. A later save brings the branch to exactly the saved decomposition. What earlier saves built is
   read from the branch, whichever session saved it (since `1.0.0-rc.8`): each object an earlier save
   built that the decomposition no longer holds is an item that removes it with `reset_branch_object`
   (a copy of a default-branch object is discarded, an object created in the branch is deleted), a
   portal template block it no longer has is deleted with `delete_portal_implementation_file`, and a
   save that stopped part-way is completed.

The default branch is never touched. If the user may not edit the branch or create tag types, the
CMS refuses the writes and the run reports it. The run ends by reporting what it built and removed;
saving an earlier revision again undoes a save.

## 5. Run checks

`POST /sessions/{id}/plans/{plan_id}/transitions` with `release`. The plan's `before_release` gates
are the five check groups of `13-design-studio-verification.md`. The checks read the branch and its
current revision, not what the session did, so they work on the design plan of any user's session
on the branch (since `1.0.0-rc.8`, `10-design-studio.md` §3.3): Ben checks and publishes a set Anna
saved from his own session.

| Result | Answer |
|---|---|
| Nothing blocks | `200`; one `check.updated` per check group; the plan is `released`; the release records the branch's fingerprint and the decomposition revision |
| A blocking finding | `409 quality_gate_failed` with the findings (`03-genaix-api.md` §4.2) |

The Design Studio offers "Go to tag type" and "Show page" from the findings in each group's
evidence (`13-design-studio-verification.md` §1). Any later change (a new save, a revision, an edit
in the branch or of the decomposition) means the checks run again: a design plan's `release` is
allowed again from `released` for that, and replaces the recorded fingerprint. A design plan's
`release` creates no CMS task.

## 6. Publish

`POST /sessions/{id}/plans/{plan_id}/transitions` with `publish`, after the designer confirmed in
the Design Studio. The run is GenAIx's own, without a model (`14-design-studio-publishing.md`):

1. The gate `branch_unchanged` compares the branch's fingerprint and the current decomposition
   revision with those recorded at `release`. If either differs, the run ends `run.failed` with
   `409 design_branch_changed`; the designer runs the checks again (`release` from `released`).
2. Directly after it, the run merges the branch.
3. Success: the `design_revision` part ends `status: published`, and the run reports what the CMS
   answered: the tag types and templates now live, the pages that use a changed template, and,
   for a portal implementation, whether it still has to be assigned or published.
4. Conflicts: `run.failed` with `409 design_merge_conflict` and the CMS's conflict list. The plan
   stays `released`, and the designer revises it (`POST /sessions/{id}/messages` with
   `options.mode: revise`). The proposing run proposes one item per conflict
   (`14-design-studio-publishing.md` §3) and asks the designer what only the designer may decide.
   After acceptance the run resolves the conflicts; the designer runs the checks again (`release`
   from `released`) and publishes again.

A published set takes no further change: a `revise` of its plan is refused.

## 7. Duplicate as draft

A published set offers only "Duplicate as draft". The Design Studio creates a new branch and a new
session with it, and sends a message naming the published version as a `design_revision`
reference; the copy starts as a `draft` at the iteration step of §2.

## 8. Acceptance scenarios for the pilot

A scenario is accepted when every listed outcome holds on the pilot environment with the real
model, the CMS with branches and the Design Studio UI. Stories 1 to 7 are those of the user story.

| # | Scenario | Accepted when | Use case |
|---|---|---|---|
| A1 | Import a ZIP with a home page, a content page and a detail page | One version, status `reviewed`; files unchanged and hashed; "Nothing was changed" | §1 |
| A2 | Briefing with three variants, iterate, sign off variant B | Three variants for every page type; a change applies to all page types of the active variant; signing off freezes variant B | §2 |
| A3 | Story 1 and 2: create the hero by hand, correct its boundaries | One confirmed hero tag type with named, typed parts; the design unchanged | §3 |
| A4 | Story 3 and 4: a static footer, a fixed logo, teasers as a list | The footer is layout only; the logo fixed; one teaser tag type in a list | §3 |
| A5 | Story 5: link look-alike teasers across page types | Every teaser points to one tag type; a teaser without image records the missing part | §3 |
| A6 | Story 6: bind the events block to `kunde-events` v1 `list` | Title and date bound; a design for each state; GenAIx wrote no integration code | §3 |
| A7 | "Propose the rest" after three hand-made tag types | Proposals only outside those three, each with confidence and reason, all to be reviewed | §3 |
| A8 | Story 7: save with three unconfirmed tag types | The Design Studio names three before the click; the `save` action builds all without a confirmation; the checks block on each by name | §4, §5 |
| A9 | Save again after combining two tag types | The branch holds the combined tag type only | §4 |
| A10 | Checks pass, publish | The gate passes, the branch is merged, the set is `published`, and the live pages render the new templates | §5, §6 |
| A11 | Another editor changes the branch after the checks | Publishing is refused with `design_branch_changed`; nothing is merged | §6 |
| A12 | A live tag type changed since the branch copied it | The merge is refused with the conflict; the revision asks the designer; after the checks the publish succeeds | §6 |
| A13 | A write outside the branch | A write the model attempts without the branch, on another branch or on another node never reaches the CMS | `10` §3.2 |
| A14 | Anna saves a set; Ben opens his own session on the same branch | Ben's `release` runs the checks on Anna's save, and a passed check lets Ben publish from his session | §5, §6, `10` §3.3 |
| A15 | Anna saves after Ben's checks passed | Ben's publish is refused with `design_branch_changed`; nothing is merged | §6, `10` §3.3 |
