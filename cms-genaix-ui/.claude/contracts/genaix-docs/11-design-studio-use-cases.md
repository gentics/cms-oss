# Design Studio: use cases

Each use case below follows the user story "Design Studio Flow" (2026-12-01) as a sequence of
GenAIx API calls and the events a client sees, using only routes and events of `openapi.yaml`
(since `1.0.0-rc.7`; fixed triggers and shared sets since `1.0.0-rc.8`; the Design Studio's import
save and merge since `1.0.0-rc.9`). The new shapes are `SessionContext.design_target`, the `design_revision`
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
- the import save in the branch (§1, since `1.0.0-rc.9`);
- the decomposition editor;
- sending a set to review and the review link;
- signing off;
- the merge, the structure repair and merge conflicts (§6, since `1.0.0-rc.9`);
- duplicating a published set.

It tells GenAIx about a change with a message naming the new version: since `1.0.0-rc.8` in a
`design_action` part (`10-design-studio.md` §2.1), before that as a `design_revision` reference.

| Step of the user story | GenAIx API |
|---|---|
| New set, import | `POST /sessions` with the target; the Design Studio builds the import in the branch and writes it as the first revision (§1) |
| New set, briefing | a message with the briefing text and uploaded assets (§2) |
| Iterate on a variant | a message (§2) |
| Send to review, mark as reviewed | the Design Studio, through the CMS API (§2) |
| Decompose with AI, "propose the rest" | a message with `design_action` `decompose` or `propose_rest` (§3) |
| Decompose by hand, correct | the Design Studio, through the CMS API (§3) |
| Save | a message with `design_action` `save` naming the decomposition revision; no confirmation (§4) |
| Run checks | the design plan's `release` transition, from any user's session on the branch (§5) |
| Publish templates | the Design Studio merges the branch, then the plan's `publish` transition records it (§6) |
| Duplicate as draft | a new session on a new branch (§7) |

## 1. Import (the main path)

The designer drops finished templates; they are frozen as they are. Since `1.0.0-rc.9` the Design
Studio builds the import in the branch itself, through the CMS API; GenAIx builds nothing for it.

```mermaid
sequenceDiagram
    actor D as Designer
    participant UI@{ "type": "boundary" } as Design Studio
    participant G@{ "type": "control" } as GenAIx
    participant C@{ "type": "entity" } as CMS
    D->>UI: New template set, import, drop a ZIP
    UI->>G: POST /sessions (workflow design_create, context.design_target)
    UI->>C: Static files, page views, templates in the branch
    UI->>C: Version 1 of the set, files byte-identical, hashes recorded
    UI->>C: Structure repair
    UI->>G: POST /sessions/{id}/messages (design_action decompose, revision_id)
```

1. `POST /sessions` with `workflow: "design_create"` and `context.design_target`
   (`{branch_id, node_id}`). A design module without a target is `422 design_target_required`.
   Since `1.0.0-rc.8` the session has its design plan from creation, in status `done`.
2. The Design Studio reads the ZIP and builds the import in the branch:
   - every file that is not a page (CSS, images, fonts) under `static/design/<branch id>/` of the
     node's portal implementation, with the references in the pages rewritten to
     `/static/design/<branch id>/…`;
   - one portal view per page type, `design-<branch id>-<page type>` (in `templates/` for Portal
     Java, `views/` for Portal PHP), for now a pass-through that prints the page the CMS rendered;
   - one CMS template per page type, with the page as its source and the view's name in
     `object.templateName`.
3. It writes the set's first revision (`12-design-studio-files.md` §4): the files byte-identical,
   every file in `locked_files` with its hash, status `reviewed`. An import is signed off at once.
4. It runs the structure repair of the node's content repository
   (`PUT /rest/contentrepositories/{id}/structure/repair`), so that the portal receives the new
   files.
5. The next step is §3 or §4 on that revision.

GenAIx never writes a page view, a static file or `object.templateName`, and never runs the
structure repair. Uploading the source to GenAIx (`POST /sessions/{id}/files`, `mode: source`) stays
possible, as material for a message, but builds nothing in the branch.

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
   - then, per integration block, one portal template per state in the node's portal
     implementation, `templates/design-<branch id>/<keyword>.<state>.hbs` (since `1.0.0-rc.10`).

   A page type's template that already exists in the branch, such as the one the Design Studio's
   import created (§1), is updated from its current source in the branch: each mapped spot is
   replaced by its tag, and the rest of the source stays as it is. Its `object.templateName` and its
   references to `/static/design/<branch id>/` are kept (since `1.0.0-rc.9`). The imported file is
   never the source of a template that exists.

   An integration block reaches the page through an evaluating view (Portal Java, since
   `1.0.0-rc.10`). For a page type with an integration spot, the save replaces that page type's view
   `templates/design-<branch id>-<page type>.hbs` with `{{{evaluate node.fields.content}}}`, and the
   integration tag type renders `<eval>{{> design-<branch id>/<keyword>.success}}</eval>` at its
   spot. The portal compiles only the text between `<eval>` and `</eval>`, so imported text such as
   `{{…}}` stays as written. The name in `object.templateName` does not change, and page types
   without an integration spot keep the Design Studio's pass-through view. Until the integration
   object exists the page shows the `success` state. On Portal PHP no view is written and the save
   reports it: Portal PHP is not part of the pilot.

   On a page type with an integration spot, the save builds tag type parts only as text the CMS
   escapes, so that nothing an editor types is compiled. A part that would output raw HTML there is
   not built, and the save reports it to the designer.

   Each object is an item of the session's plan (kinds `construct`, `template`,
   `portal_implementation`).
5. A later save brings the branch to exactly the saved decomposition. What earlier saves built is
   read from the branch, whichever session saved it (since `1.0.0-rc.8`): each object an earlier save
   built that the decomposition no longer holds is an item that removes it with `reset_branch_object`
   (a copy of a default-branch object is discarded, an object created in the branch is deleted), a
   portal template block it no longer has is deleted with `delete_portal_implementation_file`, and a
   save that stopped part-way is completed.

The default branch is never touched. If the user may not edit the branch or create tag types, the
CMS refuses the writes and the run reports it. The run ends by reporting what it built and removed,
and records it as `built` in one more revision (`12-design-studio-files.md` §3, since `1.0.0-rc.10`);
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

Since `1.0.0-rc.9` the Design Studio publishes (`14-design-studio-publishing.md`):

1. After the designer confirmed, it merges the branch (`POST /rest/branch/{id}/merge`). On conflicts
   nothing is changed; the Design Studio lists them, and after a resolution the checks run again
   (`release` from `released`).
2. After a successful merge it runs the structure repair, and a regular publish makes portal
   implementations live.
3. Then it calls `POST /sessions/{id}/plans/{plan_id}/transitions` with `publish`. GenAIx's run, without
   a model, reads the branch:
   - still holds changes: `run.failed` with `409 design_branch_not_merged`, nothing changed, the plan
     stays `released`;
   - empty: the plan is `published`, and the `design_revision` part ends `status: published`.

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
| A1 | Import a ZIP with a home page, a content page and a detail page | The Design Studio builds static files, page views and templates in the branch; one version, status `reviewed`; files unchanged and hashed | §1 |
| A2 | Briefing with three variants, iterate, sign off variant B | Three variants for every page type; a change applies to all page types of the active variant; signing off freezes variant B | §2 |
| A3 | Story 1 and 2: create the hero by hand, correct its boundaries | One confirmed hero tag type with named, typed parts; the design unchanged | §3 |
| A4 | Story 3 and 4: a static footer, a fixed logo, teasers as a list | The footer is layout only; the logo fixed; one teaser tag type in a list | §3 |
| A5 | Story 5: link look-alike teasers across page types | Every teaser points to one tag type; a teaser without image records the missing part | §3 |
| A6 | Story 6: bind the events block to `kunde-events` v1 `list` | Title and date bound; a design for each state; GenAIx wrote no integration code | §3 |
| A7 | "Propose the rest" after three hand-made tag types | Proposals only outside those three, each with confidence and reason, all to be reviewed | §3 |
| A8 | Story 7: save with three unconfirmed tag types | The Design Studio names three before the click; the `save` action builds all without a confirmation; the checks block on each by name | §4, §5 |
| A9 | Save again after combining two tag types | The branch holds the combined tag type only | §4 |
| A10 | Checks pass, publish | The Design Studio merges the branch, `publish` records the set as `published`, and the live pages render the new templates | §5, §6 |
| A11 | Another editor changes the branch after the checks | The branch's fingerprint no longer matches the plan's `design_release`; the checks run again before the merge | §5, §6 |
| A12 | A live tag type changed since the branch copied it | The Design Studio's merge is refused with the conflict and nothing changes; after a resolution the checks run again | §6 |
| A13 | A write outside the branch | A write the model attempts without the branch, on another branch or on another node never reaches the CMS | `10` §3.2 |
| A14 | Anna saves a set; Ben opens his own session on the same branch | Ben's `release` runs the checks on Anna's save; after the Design Studio's merge, `publish` from Ben's session records the set | §5, §6, `10` §3.3 |
| A15 | Anna saves after Ben's checks passed | The fingerprint on Ben's plan no longer matches the branch; the checks run again before the merge | §5, §6, `10` §3.3 |
| A16 | `publish` before the Design Studio merged | `409 design_branch_not_merged`; nothing changed, the plan stays `released` | §6 |
| A17 | Save a decomposition of an imported page type | The template holds the tags in place of the spots and still names its view and its `/static/design/<branch id>/` references | §1, §4 |
