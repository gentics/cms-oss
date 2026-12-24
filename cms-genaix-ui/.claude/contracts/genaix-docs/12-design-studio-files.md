# Design Studio: where a design lives

The CMS is the single source of truth for a design: GenAIx stores no design data of its own. A
set, its variants, its decomposition and its history are **design files** in the CMS, readable and
writable only through its API with a login. Both the Design Studio UI and GenAIx read and write
them there. The tag types and templates a save builds are CMS objects in the design target's
branch (`10-design-studio.md` §3), not files. Devtools package synchronisation is never used.

The user story calls each saved state a **version**; the contract's term is **revision**
(`design_revision`). They are the same thing.

## 1. The storage

Design files live in the CMS's **API-only file storage**: a place no URL serves, readable and
writable only through the CMS API with a login (G1, `10-design-studio.md` §5). Gentics delivers it
as the `files-private` storage of a devtools package (GPU-2795), read with the devtools permission
`readprivatefiles` and written with `updateprivatefiles`.

**Where a design target's files are.** One package, `design-studio`, holds every design target's
files, one directory per CMS branch: `design/` below is
`files-private/branches/<branch id>/design/` of that package. Branches do not cover packages, so
the branch is a directory, not a package variant. An administrator creates the package once; the
Design Studio UI and the MCP tools use the same place. `files` and `files-internal` are served
without a login (verified on CMS 6.5, 2026-11-24) and are never used for design files.

**The conditional write** (G3), so that only one writer moves the revision pointer (§4), is not in
the REST API yet. Until it is, the MCP tool `write_design_files` checks `expectCurrentRevision`
against `design.json` and writes it under one lock in the CMS process: MCP writers never both move
the pointer, but a REST upload of `design.json` bypasses the check.

GenAIx reaches the design files through the design file tools of the CMS MCP server
(`15-design-studio-cms-and-si.md` §1), never through a filesystem.

## 2. Layout, status and revisions

```
design/
  design.json                    the only file that changes: status, current revision, index (§4)
  revisions/r0004-7f3a/          written once, never changed
    revision.json                id, previous revision, label, writer, time
    variants/<variant>/          one directory per variant; an import has one, "imported"
      pages/<page_type>.<lang>.html   e.g. home.de.html
      states/<block>.<state>.html     the design of each state of an integration block
      assets/  fonts/            stylesheets, scripts, images, the web fonts the pages use
      tokens.json                the variant's design tokens (colours, radii, type scale), briefing only
    decomposition.json           the tag types and what each becomes in the CMS (§3)
    evidence/                    the checks' evidence: report.json, screenshots/ (13); harness only
  templates/<template>.json      design metadata per published template (§5)
```

A revision id is a sequence number and four random hex digits (`r0004-7f3a`), so two writers that
start a revision at the same time never write into the same directory.

`design.json`:

```json
{
  "set_id": "umdasch-2026-12",
  "name": "Umdasch website",
  "status": "decomposed",
  "variant": "b",
  "branch_id": 7,
  "node_id": 3,
  "current_revision": "r0004-7f3a",
  "revisions": [
    { "id": "r0001-0a1c", "previous": null, "label": "3 variants generated", "by": "genaix", "at": "2026-12-08T09:00:00Z" },
    { "id": "r0002-51be", "previous": "r0001-0a1c", "label": "Sent to review", "by": "ui", "at": "2026-12-08T10:12:00Z" },
    { "id": "r0003-9e04", "previous": "r0002-51be", "label": "Reviewed: variant B", "by": "ui", "at": "2026-12-08T11:30:00Z" },
    { "id": "r0004-7f3a", "previous": "r0003-9e04", "label": "Decomposed by hand, 3 tag types proposed", "by": "genaix", "at": "2026-12-08T13:05:00Z" }
  ]
}
```

| `status` | Meaning | Set by |
|---|---|---|
| `draft` | Variants from a briefing, being iterated | GenAIx |
| `in_review` | Sent to review; a review link exists | Design Studio |
| `reviewed` | Frozen: an import at once, a briefing with the one signed-off variant (`variant`) | Design Studio; GenAIx for an import |
| `decomposed` | A decomposition exists; saving, checking and publishing happen in this status | GenAIx or Design Studio |
| `published` | The branch is merged; no further change, only "Duplicate as draft" | GenAIx |

The index in `design.json` is a convenience: each revision's own `revision.json` names its previous
revision, so the history can always be rebuilt from the directory listing.

- **Variants.** A briefing writes 2 or 3 variants of the whole set, one directory each, every page
  type in every variant. A change request changes the active variant's `tokens.json` and pages,
  set-wide, as a new revision. Signing off keeps only the chosen variant in the next revision and
  sets `variant`.
- **An import** writes one variant, `imported`, with the files byte-identical; their hashes go into
  the decomposition's `locked_files`.

## 3. The decomposition

`decomposition.json` holds what the designer and GenAIx decided: each tag type, the areas of the
pages it covers, and what it becomes in the CMS. The Design Studio's editor writes it through the
CMS API; GenAIx writes its proposals into it. Its schema is `DesignDecomposition`
(`openapi.yaml`, also `schemas/design-decomposition.schema.json`).

```json
{
  "revision_id": "r0004-7f3a",
  "page_types": [
    { "page_type": "home", "template": { "type": "new", "name": "Startseite", "folder_ids": [12] } },
    { "page_type": "content", "template": { "type": "existing", "template_id": 88 } }
  ],
  "locked_files": { "variants/imported/pages/home.de.html": "sha256:9f1c…" },
  "tag_types": [
    { "id": "tt-hero", "name": "Hero", "kind": "content", "reusable": false,
      "confirmed": true, "source": "hand",
      "spots": [ { "region_id": "rg-hero", "page_type": "home", "selector": "section.hero" } ],
      "parts": [
        { "id": "p1", "name": "Headline", "element": "h1", "field_types": ["heading"], "editors": "required" },
        { "id": "p2", "name": "Image", "element": "img@src", "field_types": ["image"], "editors": "editable" },
        { "id": "p3", "name": "Kicker", "element": "p.kicker", "field_types": ["text"], "editors": "fixed", "value": "Neu" }
      ],
      "target": { "type": "new" },
      "built": { "construct_id": 41, "keyword": "design-hero",
                 "parts": { "p1": ["headline"], "p2": ["image"] },
                 "spots": [ { "region_id": "rg-hero", "page_type": "home", "template_id": 93, "tag": "hero" } ] } },
    { "id": "tt-teaser", "name": "Teaser", "kind": "content", "reusable": true,
      "confirmed": true, "source": "hand",
      "spots": [
        { "region_id": "rg-teaser-1", "page_type": "home", "selector": ".cards > .card:nth-child(1)" },
        { "region_id": "rg-teaser-4", "page_type": "overview", "selector": ".teaser", "missing_parts": ["p2"] }
      ],
      "parts": [
        { "id": "p1", "name": "Title", "element": "h3", "field_types": ["heading"], "editors": "required" },
        { "id": "p2", "name": "Image", "element": "img@src", "field_types": ["image"], "editors": "editable" }
      ],
      "target": { "type": "existing", "construct_id": 17, "binding": { "p1": "headline", "p2": "image" } } },
    { "id": "tt-teaser-list", "name": "Teaser list", "kind": "list", "item": "tt-teaser",
      "confirmed": true, "source": "hand",
      "spots": [ { "region_id": "rg-cards", "page_type": "home", "selector": ".cards" } ] },
    { "id": "tt-footer", "name": "Footer", "kind": "layout_only", "confirmed": true, "source": "hand",
      "spots": [ { "region_id": "rg-footer", "page_type": "*", "selector": "footer" } ] },
    { "id": "tt-events", "name": "Termine", "kind": "integration", "confirmed": false, "source": "ai",
      "confidence": 0.86, "reason": "List with date and title: fits kunde-events list",
      "spots": [ { "region_id": "rg-events", "page_type": "home", "selector": "section.events" } ],
      "target": { "type": "integration", "integration": "kunde-events", "version": 1, "operation": "list",
                  "parameters": { "pageSize": 3, "sort": "start" },
                  "binding": { "title": "h4", "start": "time" },
                  "states": [
                    { "state": "success", "block": "variants/imported/states/termine.success.html" },
                    { "state": "empty", "block": "variants/imported/states/termine.empty.html" },
                    { "state": "error", "block": "variants/imported/states/termine.error.html" }
                  ] } }
  ]
}
```

- **`page_types`:** one template per page type: an `existing` master template the save changes in
  the branch (its folder links stay as they are), or a `new` one with its name and the folders it is
  linked to when the branch is merged.
- **`kind`:**
  - `layout_only`: plain markup nobody edits, kept in the template;
  - `content`: parts editors fill;
  - `integration`: data from another system;
  - `list`: repeats one `item` tag type; editors add or remove items.
- **`reusable`:** `true` puts the tag type in the editors' toolkit; `false` builds it into its spot
  only. New tag types default to `false`.
- **`parts[].editors`:** `editable`, `required` (editors must fill it) or `fixed` (the same on every
  page, with its `value`, not shown to editors). `field_types` lists what the part may hold. On an
  `editable` or `required` part a `value` is a sample for the Design Studio's preview only: a save
  never writes it into the tag type.
- **`spots`:** every place the tag type is used. Spots with the same structure, on one page or
  across page types, are linked by being spots of one tag type. A spot without one of the parts
  names it in `missing_parts`. Unlinking a spot makes it a tag type of its own, with
  `confirmed: false`, outside any list.
- **`confirmed`:** only the designer confirms. A tag type GenAIx proposes has `source: "ai"`, a
  `confidence` and a `reason`, and `confirmed: false`. A proposal never changes a tag type with
  `source: "hand"` or `confirmed: true`.
- **`target`:** what the tag type becomes. GenAIx proposes one; the designer decides.
  - `existing`, with the construct and the binding of parts to its parts; unbound areas and unused
    parts are reported.
  - `new`: a new design tag type of this set.
  - `integration`, with name, version, operation, the operation's `parameters` the template
    configures, a read-only field binding, and per state of the operation the block that designs it
    (`success`, `empty`, `no_results`, `error`).
  - `missing_integration`, with the wanted fields: the template holds a placeholder, and the Design
    Studio hands the System Integrator a task.
- **Region ids** (`rg-…`) stay the same across revisions while the area exists, so comments and
  corrections keep pointing at it. In an import the `selector` alone identifies an area; the files
  stay unchanged.

A save builds what `decomposition.json` says (`11-design-studio-use-cases.md` §4). The CMS objects
it built are recorded in the GenAIx plan's `cms_objects`, each with its `branch_id`.

- **`built`:** after each save GenAIx writes one more revision in which every tag type it built
  carries what it became: the construct's id and keyword, per part the construct part keywords that
  hold it (in the part's `element` order; a link has two, URL then text), and per spot the template
  and the tag's name in it. GenAIx checks every id, keyword and tag against the branch before it
  writes the record. `built` is GenAIx's: the Design Studio never writes it and copies it unchanged
  into its own revisions, and the next save replaces it. A tag type without `built` is not built;
  one the designer makes from others (combining, splitting or unlinking) starts without `built`.
  `target` stays the designer's decision; a built `new` tag type is still `new`.

## 4. Two writers: the UI and GenAIx

Both write a revision the same way:

1. Write a complete new revision directory under a fresh id, `revision.json` naming the revision
   the edit started from.
2. Move the pointer in `design.json` with the storage's **conditional write**: it succeeds only if
   `design.json` is unchanged since the writer read it (G3). A new set's first revision creates `design.json`
   the same way, expecting no current revision.

A revision directory is never changed after it is written, so a half-written revision is never
current and every earlier revision stays readable. When the conditional write fails, the writer
does not move the pointer: GenAIx reports the conflict and builds again on top of the current
revision, and a client's own request to GenAIx that names an outdated revision gets
`409 design_revision_conflict`. The revision whose pointer move failed stays in `revisions/`.

The Design Studio tells GenAIx about a revision it wrote with a message naming it as a
`design_revision` reference; GenAIx's next run starts from the current revision in either case.
Since `1.0.0-rc.8` the Design Studio names it in a `design_action` part instead (`10-design-studio.md`
§2.1). An import the Design Studio reads itself is written the same way, as the set's first
revision with every imported file in `locked_files`. Since `1.0.0-rc.9` this is the only import
path: the Design Studio also builds the import in the branch (`11-design-studio-use-cases.md` §1),
and an upload to GenAIx builds nothing.

Several sessions, also of different users, may write the same set (`10-design-studio.md` §3.3).
The conditional write orders them: whoever moves the pointer second gets the conflict.

## 5. Design metadata after publishing

GenAIx writes these when the Design Studio's merge is recorded with `publish`
(`14-design-studio-publishing.md` §3). Each template a published set creates or changes keeps a file `templates/<template>.json`: its
regions, what each maps to and its bindings, taken from the published revision's decomposition.
A later Design Studio session, or GenAIx, starts from the same region identifiers instead of
decomposing the template again.

## 6. Security

- **Rendering in the UI.** Design files can hold imported HTML and JavaScript. The Design Studio UI
  reads a revision's page and the assets it references through the API, with the designer's
  session, turns each asset into a `blob:` URL and rewrites the page's references to them, and shows
  the result **only** in an `<iframe sandbox="allow-scripts">` without `allow-same-origin`. The page
  then runs with an opaque origin: it cannot read the Workspace, the CMS's cookies or storage, or call
  the CMS API with the designer's session. The UI never opens a design file as a top-level page.
- **Rendering in GenAIx.** Only inside the run sandbox, without credentials
  (`13-design-studio-verification.md` §6).
- **Evidence.** A revision's `evidence/` is written by the GenAIx harness after its checks.
  GenAIx's tool gate refuses the model's design file calls on any `evidence/` path, read or write, as
  it keeps all gate evidence away from the model (`08-workflow-modules.md` §7.5). The UI reads it.
- **Confidentiality.** Design files are drafts of a customer's site, so they are reachable only
  through the authenticated API of the API-only storage (G1).
