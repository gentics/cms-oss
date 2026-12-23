# GenAIx Integration Kit

> Contracts, mocks and a reference client for integrating GenAIx into the Gentics CMP9 Agentic Workspace: one standardized GenAIx API, the CMS MCP tool specification, the Content RAG contract, construct and devtools requirements, and workflow modules with quality gates.

The machine-readable artifacts are normative: where a prose document and a contract file disagree, the contract file wins. Read the architecture document first, then the API narrative for a Workspace UI role or the MCP and integration documents for a CMS role. This package is a specification with runnable mocks, not the finished integration.

Contract version: 1.0.0-rc.10, shared by openapi.yaml and mcp/tools.json. It is the basis for development here; the documents still call it a draft and rc.5 the frozen basis, which does not apply here (`.claude/rules/genaix-contracts.md`).

<!-- Source: llm-index.txt of the hand-out (contract 1.0.0-rc.10), with links rewritten to local paths.
     The documents are llm-full.txt split at its "# File:" separators, content unchanged. -->

## Reading path for the Workspace UI

1. [01-architecture.md](01-architecture.md): read first, regardless of role (README, "Reading order")
2. [03-genaix-api.md](03-genaix-api.md): the narrative for `../openapi.yaml`
3. [08-workflow-modules.md](08-workflow-modules.md): plans (drafting, proposing, accepting, revising: §6.5; several modules in one plan: §6.7), quality gates; since rc.6 `form_manage` (§8.6) and the guideline modules (§8.7); since rc.7 `permission_fallbacks` (§3)
4. [examples-session-lifecycle.md](examples-session-lifecycle.md): the call sequence a client actually makes
5. [09-integration-guide.md](09-integration-guide.md): sections 3 to 6 only (its "Purpose and audience" section)

For the Design Studio (since rc.7, a draft for the pilot): after 01 and 03, read 10 to 14 (README, "Reading order"). 15 is for the CMS and portal teams.

What changed since `1.0.0-rc.8` (`1.0.0-rc.9` and `1.0.0-rc.10`, both 2026-12-22, installed together; Design Studio only). rc.9, the Design Studio imports and merges: `10-design-studio.md` §1 to §5, `11-design-studio-use-cases.md` §1, §6 and §8 (A10 to A12, A14 to A17), `12-design-studio-files.md` §4, §5, `14-design-studio-publishing.md` (rewritten), `15-design-studio-cms-and-si.md` §1, `03-genaix-api.md` §3.2 ("Since `1.0.0-rc.9`") and the table of `409` problems, `08-workflow-modules.md` (the passage on `design_create`). rc.10, what a save built: `11-design-studio-use-cases.md` §4, `12-design-studio-files.md` §3 (`built`, sample values), `14-design-studio-publishing.md` §5. Both: `README.md` "Contract versions" and the entries of the changelog of both contract files (authoritative). `09-integration-guide.md` is unchanged.

What changed from `1.0.0-rc.7` to `1.0.0-rc.8` (2026-12-17: the Design Studio's fixed triggers and shared sets): `README.md` "Contract versions", `03-genaix-api.md` §3.2 ("Since `1.0.0-rc.8`") and the user part table (`design_action`), `10-design-studio.md` §2.1 and §3.3, `11-design-studio-use-cases.md` §1, §3 to §5 and §8 (A14, A15), `12-design-studio-files.md` §4, and the `1.0.0-rc.8` entry of the changelog of both contract files (authoritative). `09-integration-guide.md` §10 has no rc.8 entry.

The rc.7 revision of 2026-12-07 to 2026-12-17 (the design target is a CMS branch, the user story's flow, publishing by branch merge) arrived here together with rc.8: documents 10 to 15 rewritten (`14-design-studio-promotion.md` is now `14-design-studio-publishing.md`), `08-workflow-modules.md` (the passage on `design_create`), `04-mcp-scope.md` (two text blocks in an error result, the right to create a tag type, `render_preview` of an unsaved page, `list_guidelines` with `packages`), `mocks-cms-mcp-mock-README.md` (branches, design files), and the revised `1.0.0-rc.7` entry of both changelogs.

What changed from `1.0.0-rc.6` to `1.0.0-rc.7` (2026-11-24, revised 2026-11-25: requesting what the user may not create, the Design Studio section): `README.md` "Contract versions", `03-genaix-api.md` §3.2 (Design Studio sessions), §9.2 ("When the user may not do what the plan needs"), `08-workflow-modules.md` §3 (`permission_fallbacks`), §8.4 (`admin_user` group choice), `04-mcp-scope.md` §4.6 (password link), `09-integration-guide.md` §10 ("rc.7 (draft …)"), documents 10 to 15, and the `1.0.0-rc.7` entry of the changelog of both contract files (authoritative).

What changed from `1.0.0-rc.5` to `1.0.0-rc.6` (2026-11-06: forms, guidelines, user administration, reference fields): `README.md` "Contract versions", `03-genaix-api.md` §4.2 ("Forms", discard of a created guideline), §8 ("A plan at a glance": `delete`), §9 ("Reference fields and answers"), `08-workflow-modules.md` §8.4 (`admin_user`), §8.6, §8.7, `09-integration-guide.md` §10 ("rc.6 (draft)"), and the `1.0.0-rc.6` entry of the changelog of both contract files (authoritative).

The `1.0.0-rc.5` addition of 2026-10-19 (one optional request header, `Accept-Language`, the Workspace UI's language on `createSession` and `postMessage`): `03-genaix-api.md` §4 ("Language"), `09-integration-guide.md` "Send a message" ("The UI language") and "What must be forwarded", the `AcceptLanguage` parameter and the `1.0.0-rc.5 addition (2026-10-19)` entry of the `openapi.yaml` changelog.

What changed from `1.0.0-rc.4` to `1.0.0-rc.5`: `03-genaix-api.md` §16.1, `09-integration-guide.md` §10, `README.md` "Contract versions", and the `changelog` of both contract files (authoritative).

The `1.0.0-rc.5` addition of 2026-10-15 ("plans at a glance": `PlanItem.creates`, `created`, `parent`; `Check.plan_version`, `item_ids`; a `choice` with `recommended`, option `reason`, `other_allowed`, answered with `other`): `03-genaix-api.md` §8, §9 and §16.1 ("Addition of 2026-10-15"), `09-integration-guide.md` "The plan card" ("The plan at a glance") and §10, and the `1.0.0-rc.5 addition` entry of the `openapi.yaml` changelog.

## Documents

- [GenAIx Phase One contracts](README.md): What this package contains, the reading order, the machine-readable artifacts and the contract versions.
- [Architecture](01-architecture.md): The architecture of the GenAIx/CMP9 integration: what GenAIx does, how it connects to the CMS, and the contracts the Workspace UI and the CMS team build against.
- [Auth and context flow](02-auth-and-context-flow.md): Identity, authentication and context propagation in full: actors, headers, sequence diagrams, failure modes, the external-agent path.
- [The GenAIx API](03-genaix-api.md): Narrative guide to `openapi.yaml`: resources, the session as a conversation and its plans, the plan lifecycle, revising and redirecting a plan, plans across several modules, the event model, the message-part registry, the plan view, errors, and scenario walkthroughs.
- [CMS MCP layer scope (cms-mcp)](04-mcp-scope.md): The CMS MCP server: tool groups, per-tool purpose/input/output/REST mapping/role, scenario coverage, what is explicitly excluded.
- [Content RAG contract](05-content-rag-contract.md): The `search_content` tool family, the search endpoint it wraps, and example questions through to answers.
- [Construct and devtools API requirements](06-construct-devtools-requirements.md): Construct (tag type) creation through the CMS REST API: the REST call sequence, validation and similarity checks, what remains filesystem-only.
- [Workflow modules and quality gates](08-workflow-modules.md): Workflows as versioned modules with quality gates: module layout, the manifest and verdict schemas, how several modules compose in one plan, the four gate kinds, the gate catalogue per scenario, security boundaries.
- [Integration guide](09-integration-guide.md): How the API contract and the MCP specification are wired together: the CMS custom proxy configuration and the two caller modes, credential provisioning, header forwarding, streaming, plan cards (propose, adjust, accept, revise, stop and change), several plans in one conversation, multi-page edits and per-page publishing from the Workspace.
- [Design Studio: architecture](10-design-studio.md): The Design Studio as a mode of the Workspace UI shell, the flow of the user story, the design target as a CMS branch, who builds what.
- [Design Studio: use cases](11-design-studio-use-cases.md): Import, briefing with variants, review, decompose, save, checks, publish and duplicate, as API call and event sequences; the pilot's acceptance scenarios.
- [Design Studio: where a design lives](12-design-studio-files.md): Where a design lives: the set, its variants, the decomposition, revisions and status in the CMS's API-only storage; two writers.
- [Design Studio: verification](13-design-studio-verification.md): The five checks before publishing: decomposition, tag types, integrations, render difference in the branch, accessibility.
- [Design Studio: publishing](14-design-studio-publishing.md): Publishing: the Design Studio's branch merge, and what GenAIx records.
- [Design Studio: CMS tools and System Integrator input](15-design-studio-cms-and-si.md): The CMS MCP tools the Design Studio needs, and what a System Integrator's integration must declare.
- [CMS MCP tool specification](mcp-README.md): How to read mcp/tools.json: the tool specification's structure, its groups, roles and REST mappings.
- [GenAIx API v1 mock](mocks-genaix-mock-README.md): The GenAIx API mock: how to run it, its headers, the scenario transcripts it replays, its configuration and its limits.
- [cms-mcp-mock](mocks-cms-mcp-mock-README.md): The CMS MCP server mock: how to run and connect to it, its fixture tokens and roles, and what is mocked rather than real.
- [GenAIx API v1 reference client](client-README.md): The reference client: what it proves about the contract, its module layout and its known limitations.
- [The hand-out as a docker compose stack](deploy-README.md): The docker compose stack: how to serve this whole package on one port, the URL map, the fixture credentials and how to rebuild it.
- [Session lifecycle](examples-session-lifecycle.md): The same ground as the API narrative, ordered as the call sequence a client actually makes.
- [The hand-out on OpenShift](deploy-openshift-README.md): The same stack as deploy/docker-compose.yml, on a cluster, as one pod with three containers behind one route.

## Contracts

- [GenAIx API](../openapi.yaml): OpenAPI 3.1 description of every route, schema, example and SSE event of the GenAIx API. Normative.
- [CMS MCP tool specification](../mcp-tools.json): Every CMS MCP tool with its input and output schema, required roles and REST mapping. Normative.

## Paths used inside the documents

The documents cite files by their hand-out path. In this folder they map as follows.

| Cited as | Here |
|---|---|
| `openapi.yaml` | `../openapi.yaml` |
| `mcp/tools.json` | `../mcp-tools.json` |
| `NN-*.md`, `mcp/README.md`, `examples/session-lifecycle.md`, … | the same name with `/` replaced by `-`, in this folder |
| `schemas/events.schema.json` | not included; the corresponding schemas are `Event` and `*Event` under `components.schemas` in `../openapi.yaml` |
| `schemas/parts.schema.json` | not included; see `MessagePart` and `*Part` in `../openapi.yaml` |
| `schemas/user-parts.schema.json` | not included; see `UserMessagePart` and `User*Part` in `../openapi.yaml` |
| `schemas/problem.schema.json` | not included; see `Problem` in `../openapi.yaml` |
| `schemas/workflow-manifest.schema.json`, `schemas/gate-verdict.schema.json` | not included (for workflow-module authors); the API-side shapes are `Workflow`, `QualityGate`, `GateResult`, `PlanState` (`WorkflowState` is deprecated) in `../openapi.yaml` |
| `examples/requests.http`, `examples/s1…s10-*.sse` | not included; served by the docker stack at `/examples/` (see `deploy-README.md`), and in the `api-contract` checkout (`.claude/rules/genaix-contracts.md`, "Local mock") |
| mock and client source (`mocks/`, `client/`) | not included |
