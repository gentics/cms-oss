# Design Studio: architecture

This document starts the Design Studio section of the handout (documents 10 to 15, since
`1.0.0-rc.7`, a draft for the pilot that starts with CMP 9.0). It says what the Design Studio is
from GenAIx's side, how it uses the CMS's branches, and who builds which part. Read
`01-architecture.md` and `03-genaix-api.md` first: the Design Studio uses the same API, sessions,
plans, events and interactions as the Workspace, and this section adds only what is new.

The flow follows the user story "Design Studio Flow" (2026-12-01), which is the source of truth for
it. The Design Studio's HTML prototype illustrates it and specifies nothing.

| # | Document | Covers |
|---|---|---|
| 10 | `10-design-studio.md` | This architecture: the mode in the shell, the branch as the design target, who builds what |
| 11 | `11-design-studio-use-cases.md` | The flow of the user story as API calls and events, and the pilot's acceptance scenarios |
| 12 | `12-design-studio-files.md` | Where a design lives: the set, its variants, the decomposition, versions and status |
| 13 | `13-design-studio-verification.md` | The checks before publishing: decomposition, tag types, integrations, render difference, accessibility |
| 14 | `14-design-studio-publishing.md` | Publishing: the Design Studio's branch merge, and what GenAIx records |
| 15 | `15-design-studio-cms-and-si.md` | The CMS MCP tools this needs, and what a System Integrator's integration must declare |

## 1. What the Design Studio is

The Design Studio is a no-code tool for Template Designers. A designer imports a finished template
set or starts from a briefing, decomposes the frozen set into Gentics tag types, and publishes
checked templates to the CMS, without needing the System Integrator again.

Six decisions shape everything in this section:

1. **A mode of the Workspace UI, not a second application.** The Design Studio and the Workspace
   are two views of one application shell, switched by permission. Both use the GenAIx API as it
   is; a session with a design target is a Design Studio session (§3).
2. **The design target is a CMS branch.** The designer's work is saved in a branch of the CMS,
   never on the live site, and goes live only when the branch is merged. There is no other backing:
   no preview node, temporary package or separate Mesh project.
3. **The designer decides; GenAIx proposes and builds.** The designer decomposes the set into tag
   types, by hand or by asking GenAIx for a proposal, and confirms every tag type. GenAIx builds the
   tag types, templates and portal templates in the branch when the designer saves. What the
   Design Studio changes itself goes through the CMS API, as in the Workspace.
4. **The CMS holds the design.** The set, its variants, the decomposition and the versions live in
   the CMS, readable only through its API with a login (`12-design-studio-files.md`). Devtools
   package synchronisation is never used.
5. **Checked before publishing.** GenAIx checks the saved state in five groups
   (`13-design-studio-verification.md`), and green checks only make publishing possible.
6. **Publishing is the CMS's branch merge**, which the Design Studio makes after the checks
   passed; GenAIx records it (since `1.0.0-rc.9`, `14-design-studio-publishing.md`).

The Design Studio never implements system integrations. A block whose data comes from an external
system is mapped to an integration a System Integrator built in code
(`15-design-studio-cms-and-si.md` §2).

## 2. The flow

```mermaid
flowchart LR
    I["Import<br/>Design Studio builds it in the branch"] --> F
    B["Briefing<br/>text and assets"] --> V["Variants<br/>2 or 3, iterate"] --> R["Review<br/>sign-off, one variant"] --> F
    F["Frozen set"] --> D["Decompose<br/>by hand, or GenAIx proposes"]
    D --> S["Save<br/>GenAIx builds the decomposition in the branch"]
    S --> C["Checks<br/>five groups"]
    C -->|"blocking finding"| D
    C -->|"green"| P["Publish<br/>Design Studio merges, GenAIx records"]
```

- **Import** is the main path: finished templates are frozen at once and never changed. Since
  `1.0.0-rc.9` the Design Studio builds the import in the branch itself
  (`11-design-studio-use-cases.md` §1).
- **Briefing** starts from text and uploaded assets: GenAIx generates 2 or 3 variants of the whole
  set; the designer iterates, sends the set to review, and signs off one variant, which freezes it.
- The **URL** of an existing site is an optional source, to be implemented later.
- The set's status follows the flow: `draft`, `in_review`, `reviewed`, `decomposed`, `published`
  (`12-design-studio-files.md` §2). After publishing, a set can only be duplicated as a new draft.

### 2.1 Fixed triggers (since `1.0.0-rc.8`)

The Design Studio starts GenAIx's tasks with fixed triggers, never with free text the model has to
interpret, and never shows a plan to accept:

| Task | Trigger | Acceptance |
|---|---|---|
| Decompose the whole set | message with a `design_action` part, `action: decompose`, `revision_id` | none: it writes a design revision and no CMS object |
| Propose the rest | `design_action`, `action: propose_rest` | none, as above |
| Save | `design_action`, `action: save`, `revision_id` of the decomposition | the action itself: no `confirm` |
| Run checks | the design plan's `release` transition | a passed check is the approval to publish |
| Publish | the Design Studio merges the branch, then calls the design plan's `publish` transition (since `1.0.0-rc.9`) | the designer's click |

Each Design Studio session has its design plan from creation (`done`, nothing built), so the
transitions work at once and every message is a direct revision of it. Free-text messages stay
for briefings, change requests and comments; a write that one of them leads to asks the module's
one `confirm`, because only a fixed trigger counts as the designer's acceptance.

## 3. The design target

A design target is the CMS branch the designer's work is saved in, and the node the design is
for. The contract names it `SessionContext.design_target` (`03-genaix-api.md` §3.2,
`openapi.yaml`):

| Field | Meaning |
|---|---|
| `branch_id` | The CMS branch (its local ID) the design is saved in |
| `node_id` | The CMS node whose templates the design is for |

The UI sets up the branch on the CMS side and sends the target when it creates the session.
GenAIx pins it to the session together with the session's CMS connection, because branch IDs are
local to one CMS; it refuses to change it afterwards (`409 design_target_immutable`) and fails a
run whose pinned connection is gone. GenAIx never creates, renames or deletes branches.

### 3.1 What the branch holds

The CMS branch API (cms-oss `f-gpu-2793`, the guide `admin_branches.textile`) shapes what a
design can do:

- **Branched objects:** constructs (tag types), templates, portal implementations, datasources,
  CR fragments and object property definitions. Every endpoint of these resources takes a `branch`
  parameter; without it the default branch is used.
- **Copy on first change:** an object of the default branch is copied into the branch the first
  time the branch changes it, and stays addressable by its original ID there. The live site keeps
  rendering the original until the merge.
- **Pages are not branched.** A template created in the branch cannot be used by a page before the
  merge, and pages cannot be changed in a branch.
- **Limits:** folder links can change only for templates created in the branch; only master
  templates can be created or changed; a portal implementation created in the branch can be
  assigned to nodes only after the merge.
- **Rendering:** pages can be rendered in the branch through the CMS, with the branch's tag types
  and templates. Portals do not evaluate the branch yet.
- **Merging** applies everything in one transaction, or refuses as a whole with a list of
  conflicts (`14-design-studio-publishing.md`). Since `1.0.0-rc.9` the Design Studio merges.
- **Permissions** on branches work like those on ContentRepositories: view, edit (which includes
  merging), delete.

### 3.2 Every call stays in the branch

GenAIx sets the target branch on every CMS call of a design session's runs on a branched object,
reads included, and refuses a call naming another branch. It refuses a write the CMS cannot make in
a branch, a write through a tool without branch support, and a write naming a node other than the
target's. The model never chooses a branch. GenAIx makes no change to the default branch: the
merge, and assigning a portal implementation after it, are the Design Studio's (since `1.0.0-rc.9`,
`14-design-studio-publishing.md`). A refused call is a tool error inside the run, never a failed
run.

### 3.3 One set, several users (since `1.0.0-rc.8`)

A template set is its branch and its design files, not a GenAIx session. Several sessions, also of
different users, may name the same design target. A session still belongs to its user (others get
`403 session_forbidden`), so each user opens their own session on the branch: with their own CMS
rights, their own conversation and their own design plan, from which they can check and publish
the set whoever saved it. A save reads what earlier saves built from the branch, so it also
reconciles another session's build.

Concurrent work is caught where it meets: a revision write that expects another current revision
is a conflict (`12-design-studio-files.md` §4), and a save after the checks changes the branch's
fingerprint, which the released plan exposes (`14-design-studio-publishing.md` §2).

## 4. Who builds what

| Who | Builds |
|---|---|
| Design Studio UI (Gentics) | The mode in the shell; the gallery, import and briefing dialogs; showing sets and variants; the import save in the branch (static files, page views, templates, since `1.0.0-rc.9`); the visual decomposition editor and its tag type settings; review links and sign-off; setting up the branch; the merge, the structure repair and conflicts (since `1.0.0-rc.9`); creating CMS tasks the agent hands over, such as a missing integration (`03-genaix-api.md` §9.2) |
| GenAIx (ioflair) | Variants from a briefing and set-wide changes; decomposition proposals; building tag types, templates and portal templates in the branch on save; the branch rule (§3.2); the five checks; recording the merge (since `1.0.0-rc.9`); this handout |
| CMS core (Gentics) | Branches (GPU-2793); the API-only file storage for design files with a conditional write (§5); portal implementations as CMS objects; the integration object |
| CMS MCP server (ioflair builds, on a cms-oss branch) | The tools in `15-design-studio-cms-and-si.md` §1, branch-aware |
| Portals (Gentics) | Evaluating the branch for previews |
| System Integrator | Integrations with external systems, in the project repository, against the Integration Kit of the CMP version. GenAIx maps a block to a registered integration and never implements one |

## 5. Gentics TODO

What the Gentics CMS team does for the Design Studio. The numbers are used across this section.

| # | TODO | Why the Design Studio needs it |
|---|---|---|
| G1 | **An API-only file storage** for design files: a place that no URL serves, readable and writable only through the API with a login, under the devtools rights, as decided in the 2026-11-30 review. Gentics delivered it as a devtools package's `files-private` storage with its own read and update permissions (GPU-2795, in review 2026-12-10). | The set, its variants and the decomposition are a customer's unpublished site (`12-design-studio-files.md`) |
| G2 | **A login for `files-internal`** (and probably `files`), as decided in the 2026-11-30 review. | Both are served without a login today (verified on CMS 6.5, 2026-11-24) |
| G3 | **A conditional write in that storage**: an upload that succeeds only if the file is unchanged (`If-Match` on an ETag) or does not exist yet. Not in GPU-2795: until then the MCP tool checks it for MCP writers only (`12-design-studio-files.md` §1). | The UI and GenAIx both move the version pointer (`12-design-studio-files.md` §4) |
| G5 | **Release portal implementations (GPU-2770)**, and let a portal load an implementation from a branch. | Portal templates of integration blocks are portal implementation files |
| G8 | **Name the endpoint that lists the pages using a template**, for `get_template_usage`. | Publishing reports the live pages a changed template affects |
| G9 | **Merge branches (GPU-2793) into a release**, with what is still open: showing a template created in a branch on a page before the merge, and portals evaluating the branch. | The design target (§3) and the render check (`13-design-studio-verification.md`) |
| G10 | **Define the integration object in the CMS** and how it is listed and read, with the contents of `15-design-studio-cms-and-si.md` §2. | GenAIx maps integration blocks to registered integrations |
| G11 | Optional: **a conditional merge** (merge only if the branch is unchanged since a given state). | It would let the Design Studio merge only the branch the checks passed (`14-design-studio-publishing.md` §5) |

G4 (a publish run of a design node) and G7 (a preview URL per node copy) went with the preview
node.
