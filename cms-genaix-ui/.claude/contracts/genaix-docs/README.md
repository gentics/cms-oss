# GenAIx Phase One contracts

This package is the set of contracts for integrating GenAIx into Gentics CMP9's Agentic
Workspace: a standardized GenAIx API, the CMS MCP layer specification, the Content RAG contract,
construct and devtools requirements, workflow modules with quality gates, and the integration
guide tying the pieces together. It is designed by ioflair. It is not working software for the
final integration; it is what that integration is built against, together with mocks and a
reference client that let it be tried out end to end.

## Reading order

| # | Document | Covers |
|---|---|---|
| 01 | `01-architecture.md` | The architecture of the GenAIx/CMP9 integration: what GenAIx does, how it connects to the CMS, and the contracts the Workspace UI and the CMS team build against |
| 02 | `02-auth-and-context-flow.md` | Identity, authentication and context propagation in full: actors, headers, sequence diagrams, failure modes, the external-agent path |
| 03 | `03-genaix-api.md` | Narrative guide to `openapi.yaml`: resources, the session as a conversation and its plans, the plan lifecycle, revising and redirecting a plan, plans across several modules, the event model, the message-part registry, the plan view, errors, and scenario walkthroughs |
| 04 | `04-mcp-scope.md` | The CMS MCP server: tool groups, per-tool purpose/input/output/REST mapping/role, scenario coverage, what is explicitly excluded |
| 05 | `05-content-rag-contract.md` | The `search_content` tool family, the search endpoint it wraps, and example questions through to answers |
| 06 | `06-construct-devtools-requirements.md` | Construct (tag type) creation through the CMS REST API: the REST call sequence, validation and similarity checks, what remains filesystem-only |
| 08 | `08-workflow-modules.md` | Workflows as versioned modules with quality gates: module layout, the manifest and verdict schemas, how several modules compose in one plan, the four gate kinds, the gate catalogue per scenario, security boundaries |
| 09 | `09-integration-guide.md` | How the API contract and the MCP specification are wired together: the CMS custom proxy configuration and the two caller modes, credential provisioning, header forwarding, streaming, plan cards (propose, adjust, accept, revise, stop and change), several plans in one conversation, multi-page edits and per-page publishing from the Workspace |

Since `1.0.0-rc.7` a **Design Studio section** follows, a draft for the pilot:

| # | Document | Covers |
|---|---|---|
| 10 | `10-design-studio.md` | The Design Studio as a mode of the Workspace UI shell, the flow of the user story, the design target as a CMS branch, who builds what |
| 11 | `11-design-studio-use-cases.md` | Import, briefing with variants, review, decompose, save, checks, publish and duplicate, as API call and event sequences; the pilot's acceptance scenarios |
| 12 | `12-design-studio-files.md` | Where a design lives: the set, its variants, the decomposition, revisions and status in the CMS's API-only storage; two writers |
| 13 | `13-design-studio-verification.md` | The five checks before publishing: decomposition, tag types, integrations, render difference in the branch, accessibility |
| 14 | `14-design-studio-publishing.md` | Publishing: the Design Studio's branch merge, and what GenAIx records |
| 15 | `15-design-studio-cms-and-si.md` | The CMS MCP tools the Design Studio needs, and what a System Integrator's integration must declare |

Read 01 first regardless of role. A Workspace UI developer then wants 03, 08 and the
`examples/` directory; a CMS integrator wants 02, 04, 05, 06 and 09. A Design Studio UI developer
reads 01 and 03, then 10 to 14; the CMS and portal teams read 10, 12 and 15.

The documents describe **`1.0.0-rc.10`, a draft** (what a Design Studio save built, below) on
**`1.0.0-rc.9`, a draft** (the Design Studio imports and merges, below) on
**`1.0.0-rc.8`, a draft** (Design Studio triggers and shared sets, below) on
**`1.0.0-rc.7`, a draft** (requesting what the user may not create, below) on
**`1.0.0-rc.6`, a draft** (Forms, guidelines, user administration and
reference fields, below), on top of **`1.0.0-rc.5`, agreed by all parties on 2026-10-15** (living plans,
below). Passages that change with rc.5 say "since `1.0.0-rc.5`", so a reader can tell what rc.4
did: for the living plan
start with `03-genaix-api.md` §4.4 to §4.6, for module composition `08-workflow-modules.md` §6.7,
and for the plan card `09-integration-guide.md` "The plan card".

## Machine-readable artifacts

These are normative: where a prose document and one of these disagree, the artifact wins.

- **`openapi.yaml`** — the GenAIx API, OpenAPI 3.1, complete schemas, examples and SSE event
  catalogues. What `03-genaix-api.md` narrates.
- **`schemas/events.schema.json`**, **`schemas/parts.schema.json`**,
  **`schemas/user-parts.schema.json`**, **`schemas/problem.schema.json`**,
  **`schemas/workflow-manifest.schema.json`**, **`schemas/gate-verdict.schema.json`** — standalone
  JSON Schema for the SSE event payloads, assistant message parts, user message parts, error
  bodies, the workflow module manifest and the quality-gate verdict shape, for anyone validating
  offline without an OpenAPI toolchain.
- **`mcp/tools.json`** (with `mcp/README.md`) — the machine-readable CMS MCP tool specification:
  every tool's name, input/output schema and REST mapping. What `04-mcp-scope.md` narrates.
- **`examples/`** — `requests.http` (every GenAIx API operation as a runnable request, in
  lifecycle order, in direct mode, with a commented proxied-mode example), `.sse` transcripts
  (one per core scenario, a failure-and-recovery transcript for the error and
  credential-recovery events, `s6-content-edit.sse` for a three-page `content_edit` plan,
  `s7-continuous-session.sse` for one conversation with several plans (since `1.0.0-rc.4`), and
  `s8-living-plan.sse` for one plan revised four times across two modules, with a redirect (since
  `1.0.0-rc.5`), `s9-design-studio-save.sse` and `s10-design-studio-publish.sse` for the Design Studio's
  save to the branch and publishing by merge (since `1.0.0-rc.7`), each a complete schema-valid event stream), and `session-lifecycle.md` (the same ground as `03-genaix-api.md`, ordered as a
  client's call sequence).

## Mocks and reference client

Two mock services and one static client let integration work start before the real components
exist:

- **`mocks/genaix-mock/`** — a Python service implementing every route of `openapi.yaml` with
  in-memory state, replaying the recorded scenario transcripts in `examples/` as live
  Server-Sent Events. Run with `./run.sh` from that directory; see `mocks/genaix-mock/README.md`.
- **`mocks/cms-mcp-mock/`** — a mock/skeleton of the CMS MCP server, generated from
  `mcp/tools.json`, with fixture CMS data. Run with `./run.sh` from that directory; see
  `mocks/cms-mcp-mock/README.md`.
- **`client/`** — a static HTML/JS reference client consuming the API end to end: chat, message
  parts, the live event stream, interactions, MCP connections, quality gates and the session
  lifecycle. No build step. Serve with `./serve.sh` from that directory; see `client/README.md`.

## Rendered documentation

- **`html/`** — a static HTML rendering of every markdown document here, for reading outside an
  editor. Regenerate with `python3 html/build-html.py` after editing any `.md` file; open
  `html/index.html`.
- **`docs/`** — a browsable rendering of `openapi.yaml` and `mcp/tools.json` with a standard API
  documentation renderer, plus a summary page. Regenerate with `python3 docs/build-docs.py`
  after editing either contract file; open `docs/index.html`.

## Docker compose stack

`deploy/` serves everything above on one port without installing anything locally:
`cd stage1/deploy && docker compose up -d --build`, then <http://localhost:8123/>. One nginx
serves the documents, the contracts, the rendered sites and the reference client, and proxies
the two mocks onto the same origin, so the API mock is at `/api/v1/`, the CMS MCP mock at
`/mcp`, and the whole package is also readable as `/llms.txt`, `/llms-full.txt` and raw
markdown under `/md/`. See `deploy/README.md` for the URL map, the fixture credentials and how
to rebuild after a contract change.

## Contract versions

The GenAIx API (`openapi.yaml`) and the CMS MCP tool specification (`mcp/tools.json`) share the
same version line. `openapi.yaml` and `mcp/tools.json` carry `1.0.0-rc.10`, a draft for agreement.
`1.0.0-rc.5`, **agreed by all parties on 2026-10-15**, stays frozen for development until then:
implementations build against it as it stands. A change from here is made by agreement, recorded in the changelogs, and a breaking change only where no additive form exists. A revision that touches only one of the two leaves the other at its previous number. Both files carry their own changelog; the summary below
omits detail already there.

- **`1.0.0-draft.1`** — first contract: sessions, messages, runs, the SSE event model, message
  parts, files, the workflow view, RFC 9457 errors.
- **`1.0.0-draft.2`** — MCP access became a first-class resource, with the client registering
  its own credential and GenAIx only verifying, storing and using it. Workflows became versioned
  modules with quality gates: the workflow catalogue publishes each module's inputs, required
  connectors, tool-group allowlist and quality gates; the workflow view gained gate results;
  checks gained gate provenance; transitions gained acknowledgeable non-blocking failures and a
  refusal on unresolved blocking ones.
- **`1.0.0-draft.3`** — MCP access remodelled as connector **types** plus per-user
  **connections**, each connection carrying its own URL and its own credential, so a user can
  hold more than one connection of a type. Connector types are read-only; connections and their
  authorization are managed by the user.
- **`1.0.0-draft.4`** — documentation reorganized: integration guidance moved into its own
  guide, so the API narrative describes GenAIx behaviour and contracts only. No contract change.
- **`1.0.0-draft.5`** — MCP endpoint `/mcp` decided; CMS MCP tool fields camelCase as the REST
  models; typed user message parts. A user message became a list of **typed parts** (`text`,
  `verbatim`, `reference`, `file_ref`, `setting`, `filter`), with the plain text as their
  documented rendering and the references derived from them; input parts are strict where output
  parts fall back to text, and the offset-based verbatim spans are gone. Verbatim files: locking
  a whole upload hashes its extracted text block by block (`unit: blocks`), locking a passage out
  of one hashes just that text (`unit: chars`), and extraction runs in GenAIx either way.
- **`1.0.0-draft.6`** — GenAIx API only, no change to the MCP tool specification. A session can
  be created together with its first message in one call, with the first run already started and
  its id in the response; the two-call flow stays the path for a turn with uploaded files. The
  session's `intent` became derived and read-only: it is the plain rendering of the first user
  message.
- **`1.0.0-draft.7`** — GenAIx API only, no change to the MCP tool specification. Two security
  changes. **Pseudonymous identity**: the caller is one opaque header, `X-GCMS-Subject`,
  optionally a signed assertion GenAIx verifies; the user id, login and group headers are gone,
  no user id or login appears in the contract, and `DELETE /subjects/{subject}` erases
  everything held for one subject. **Session-scoped credentials**: a client registers the token
  one session uses for one connection, on the session or on the create call next to the first
  message, and GenAIx deletes it when the session is published, discarded, archived or the
  token expires. Nothing long-lived is stored. The per-user authorization stays as an optional
  standing fallback, and the session one takes precedence. Every example with a message now shows the `parts` form first, with the plain
  `content` form kept alongside it as the plain client variant.
- **`1.0.0-draft.8`** — GenAIx API only, no change to the MCP tool specification. Settings may be
  stated as plain text and are parsed by GenAIx itself, so the composer's chips are no longer the
  only way to be understood — but a setting that was inferred is never used for a CMS write until
  the user has confirmed it. A new interaction kind, `settings_review`, carries what the run
  proposes (each value with its source, and with the quoted evidence behind an inference) and what
  it could not derive; the answer is a list of `setting` parts. GenAIx stores those confirmed parts
  as a user message linked back to the review and lists their keys in
  `derived_settings.corrected_by_user`, so the decision sits in the history as the user's own. The
  write-governing settings — `node`, `folder`, `template`, `language`, `publish_at` — must come
  from a chip, from the session context, or from a confirmed review before the first write; read
  and search tools may run before it.
- **`1.0.0-rc.1`** — agreed by all parties and frozen for development. No change against
  `1.0.0-draft.8` in either file; the number marks the checkpoint implementations build from.
- **`1.0.0-rc.2`** — agreed by all parties after the first GenAIx implementation against `rc.1`, which
  found the kit silent or inconsistent in a number of places. Both files change, nothing is
  renamed or removed. GenAIx API: `QualityGate.triggers` (a gate bound to several steps or to
  a step and a transition; `when` / `step_id` keep the first trigger), `substeps` on the
  catalogue's step template, `publish_at` on `DerivedSettings` and `SessionContext`, a
  `document` reference type, `model_rate_limited` as a run failure code, `label` and three
  session fields required as every example already showed them; decided that `tool.started.tool`
  is the bare wire name with `group` alongside, how `Check.blocking` and `attempt` are counted,
  the `WorkflowState.state` derivation, the order of gates and run cancellation on `release`,
  the idempotency and `202` body of transitions, and that `request_review` reaches the CMS only
  for a user who cannot publish directly; and clarifications of the event stream, the settings
  review, availability at session creation, credential verification, the verbatim reading of an
  upload and the error vocabulary. CMS MCP: five input schemas lost their root-level `anyOf`
  (the rule moved to a tool-level `inputRule` the server enforces), `tools/list` is computed
  per tool so a content creator sees the construct catalogue reads, `list_templates` is phase
  one in `content_read`, part references are `cms.tag.parts.<keyword>`, `count_content`
  counts what `search_content` matches, and `X-GenAIx-Gate` is a correlation header. The S1,
  S2 and S3 transcripts were re-recorded to the same rules (bare tool names, every declared
  step gate reported, no type 43 part in a draft, an anonymous user actor in the approval
  chain), and both mocks follow.
- **`1.0.0-rc.3`** (agreed 2026-10-08) — GenAIx API only, no change to the MCP tool
  specification. **Identity from the existing CMS custom proxy**: in production the proxy
  (`/rest/proxy/{key}`, `custom_proxy` configuration, no CMS code change) sends the installation
  token as `X-GenAIx-Installation` and a per-request RS256 identity assertion as
  `Authorization: Bearer`; GenAIx verifies it against the CMS public key, derives the subject
  from `sub` itself and discards the assertion, so it keeps nothing that names the person.
  `X-GCMS-Subject` stays only as the direct mode for development, mocks and tooling on an
  installation without a CMS key, and its signed variant is removed. `POST /subjects/erase`
  takes the CMS login (`cms_sub`) or the subject; `PATCH` routes accept `POST` with
  `X-HTTP-Method-Override: PATCH`, since the proxy forwards no `PATCH`. **The Workspace
  workarounds as standard**: a typed `plan` part executes an edited plan (`409 plan_outdated`
  when it is stale), and `content_create` and `content_edit` wait for plan approval before
  writing; `content_edit` is an official module for one to twenty existing pages, with a
  follow-up session linked by `continued_from`; a session publishes every page it created or
  changed, reported per page in `WorkflowState.publications` and `publications.updated`;
  `GET /sessions` filters by `label` and `continued_from`. Switching workflows inside one
  session remains open.
- **`1.0.0-rc.4`** (agreed 2026-10-12, drafted 2026-10-09) — **the session is the conversation, the plan is the
  unit of work.** A session no longer has one workflow: it starts with the session agent, which
  reads and answers freely and drafts plans (`draft_plan`), and each plan runs under its own
  workflow module with its own steps, checks, gates, publications and lifecycle (`drafting`,
  `proposed`, `accepted`, `running`, `done`, `released`, `published`, `review_requested`,
  `discarded`, `superseded`). Only the user's own message accepts a plan (a `plan` part now
  names its `plan_id`); at most one plan executes at a time; a CMS write outside the executing
  plan is refused (`plan_scope_violation`); reading needs no plan, and a message sent while a
  plan runs gets a read-only side run. Release, publish, request review, reopen and discard are
  plan transitions (`POST /sessions/{session_id}/plans/{plan_id}/transitions`); the session
  keeps `archive` and gains `unarchive`; `SessionStatus` is `active`, `waiting_for_input`,
  `archived`; session credentials live until archive, deletion or expiry. New routes
  `GET /sessions/{session_id}/plans` and `.../plans/{plan_id}`; `plan_id` on the plan-scoped
  events; `Workflow.plan_policy`; `GET .../workflow` deprecated; `free_chat` replaced by the
  session agent. The agent's context leads with the current plan and an uncompacted record of
  closed plans and decisions, and `recall` returns history exactly. `mcp/tools.json` lists the
  new GenAIx-side tools `draft_plan`, `recall`, `load_skill` and `upload_session_file`, the new CMS tool
  `create_folder` and the normative URL source of `upload_file`; `GET /file-links/{token}` serves
  that URL. New
  transcript `s7-continuous-session.sse`; S1 to S6 carry the rc.4 shapes. The genaix-mock and
  the reference client follow.
- **`1.0.0-rc.5`** (drafted 2026-10-14, agreed by all parties 2026-10-15) — **living
  plans, across modules.** A follow-up on the work of a plan revises it as a new version under the
  same `id` instead of opening another: items finished in an earlier version stay `done` and are
  not run again, every version is accepted with a `plan` part, and each item's `change` says what
  the version did against the last accepted one (`Plan.versions` holds the history). Every plan
  but a `discarded` or `superseded` one is revisable, a published one too, so `reopen` is removed;
  `superseded` remains only for a proposal the user replaces with unrelated work. A message while
  a plan executes is a question (side run) or a redirection, decided by GenAIx's router or forced
  by `options.mode: revise`; the execute run ends `run.cancelled` with `cancel_reason:
  redirected` and the proposing run follows. Several plans may be open (`Session.open_plan_ids`;
  `plan_policy.concurrency` is removed), at most one executes, and `Session.open_plan_id` is the
  plan the conversation currently works on. One plan may use several modules: `Plan.workflows`
  (`{id, version}` in run order) replaces `workflow` and `workflow_version`, items carry
  `workflow` and `depends_on` and GenAIx orders them (`422` `dependency_order` otherwise), one
  execute run runs per contiguous segment of one module's items (`Run.workflow`), step and check
  ids are always `<workflow>/<id>`, there is one settings review per version, with the advisory
  keys `file_folder` and `image_folder`. **Breaking** for rc.4 clients, with no compatibility
  switch. `mcp/tools.json` lists `revise_plan` and a `draft_plan` with optional `workflows`; the
  CMS tools are unchanged. New transcript `s8-living-plan.sse`; S1 to S7 carry the rc.5 shapes,
  and S7's "make it a news item instead" revises the proposed plan. The genaix-mock and the
  reference client follow.
- **`1.0.0-rc.10`** (draft, 2026-12-22) — **Design Studio: what a save built.** Answers the Design
  Studio team's points of 2026-12-22. After each save GenAIx writes one more revision in which every
  tag type it built carries `built` (construct id and keyword, the construct part keywords per part,
  the template and tag per spot), checked against the branch; the Design Studio copies it unchanged.
  On an `editable` or `required` part `value` is a preview sample, never content. Integration blocks
  reach a Portal Java page through an evaluating view (`{{{evaluate node.fields.content}}}` and an
  `<eval>` partial include per spot); Portal PHP is not part of the pilot, and a page with an
  integration gets text parts only. `mcp/tools.json` moves to `1.0.0-rc.10` without a tool change.
- **`1.0.0-rc.9`** (draft, 2026-12-22) — **Design Studio: the Studio imports and merges.** As
  agreed with the Design Studio team on 2026-12-21. The Design Studio builds an import in the
  branch (static files under `static/design/<branch id>/`, a view per page type
  `design-<branch id>-<page type>`, templates naming it in `object.templateName`), merges the branch,
  runs the structure repair and handles conflicts. GenAIx decomposes, saves decompositions (keeping
  a template's `object.templateName` and static references) and checks; `publish` on a design plan
  only records the merge, with the new problem `design_branch_not_merged` (`409`), and
  `Plan.design_release` shows what the checks checked. Open: how an integration block reaches the
  page, and a proof before the merge in the CMS REST API. `mcp/tools.json` moves to `1.0.0-rc.9`
  with five tool descriptions changed.
- **`1.0.0-rc.8`** (draft, 2026-12-17) — **Design Studio: fixed triggers and shared sets.** The user
  part `design_action` (`decompose`, `propose_rest`, `save` on a named design revision) starts a
  Design Studio task without free text; a `save` action is the designer's acceptance and asks no
  `confirm`. A Design Studio session has its design plan from creation (`done`, nothing built), so
  `release` and `publish` work at once. Several sessions, also of different users, may share one
  design target: the branch and its design files are the shared state. The Design Studio may
  write an import as the first revision itself; the source upload is then optional. New problem
  `design_action_invalid` (`422`). `mcp/tools.json` moves to `1.0.0-rc.8` without a tool change.
- **`1.0.0-rc.7`** (draft, 2026-11-24) — **Requesting what the user may not create.** When a plan needs a write the
  user has no permission for, GenAIx checks before writing and asks a `choice` built from the
  module's new `permission_fallbacks`, never by the model. A `choice` option may carry an `action`
  (`ClientAction`, `create_task`) the client performs. A `construct_draft` part says `can_create`
  and `missing_permission`. First use: a Content Creator without `updateconstructs` gets
  `request_construct` (the client creates a `requestConstruct` task) or `continue_without`
  (`03-genaix-api.md` §9.2, `08-workflow-modules.md` §4 and §8.3). **Design Studio section**
  (documents 10 to 15): `SessionContext.design_target`, the `design_revision` part, the
  `design_revision` and `design_region` reference types, `revision_id` on `preview.updated`,
  `template` and `portal_implementation` as plan item kinds and planned objects, and three problems
  (`design_target_required`, `design_target_immutable`, `design_revision_conflict`).
  `mcp/tools.json` moves to `1.0.0-rc.7` with the `design` group for the pilot. **Revised
  2026-12-07** along the user story "Design Studio Flow" (2026-12-01), the source of truth for the
  flow: the design target is a CMS branch (`DesignTarget` `{branch_id, node_id}`, cms-oss
  `f-gpu-2793`), with no preview node, temporary package, git merge or replay; the designer
  decomposes and GenAIx proposes, builds on save and checks in five groups; publishing merges the
  branch behind the gate `branch_unchanged`, with the problems `design_branch_changed` and
  `design_merge_conflict`; `DesignDecomposition` replaces `DesignMapping`; a `branch` argument and
  the tools `get_branch`, `merge_branch`, `resolve_branch_conflict` in `mcp/tools.json`; the URL
  source is optional. Design files live in the CMS's API-only storage (`10-design-studio.md` §5,
  Gentics TODO G1 to G11). The genaix-mock and
  the reference client follow. Revised 2026-11-25: `admin_user` proposes the group and the
  administrator picks it (a `choice` of groups with a group picker, `08-workflow-modules.md` §8.4),
  and the new user's password link is decided (GPU-2776): the Workspace UI fetches it from the CMS,
  never from GenAIx (`04-mcp-scope.md` §4.6).
- **`1.0.0-rc.6`** (draft) — **Forms, guidelines, user administration and reference fields.**
  `ContextReference.type` adds `form`, `user` and `group`, with `external` on a form;
  `PlannedObject.type` adds `form`, `guideline` and `user`; `PlanItem.kind` adds `delete`;
  `produces` adds `form` and `guideline`. A `form` question may hold a reference field, and a
  `choice` may carry `reference_types`, both answered with a `ContextReference`. `publish` covers a
  plan's forms. Discarding a plan deletes the guideline it created. `admin_user` asks one
  confirmation. `mcp/tools.json` adds the groups `forms_read`, `forms_write`, `guidelines_read` and
  `guidelines_write`, corrects the admin tools to what the CMS does, and `list_folder_items` no
  longer lists forms. S4 follows, and the genaix-mock and the reference client follow.
