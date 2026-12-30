# Design Studio: CMS tools and System Integrator input

## 1. CMS MCP tools

GenAIx reaches the CMS only through the CMS MCP server, on the session user's credential
(`04-mcp-scope.md`). The Design Studio needs the tools below, in the `design` group of
`mcp/tools.json` (`phase: two` since `1.0.0-rc.7`). The group is listed only for users with
template rights (`04-mcp-scope.md` §2.4). ioflair maintains the CMS MCP tools and builds these on a
cms-oss branch stacked on the branch work (`f-gpu-2793`); Gentics reviews and merges them. None uses
devtools package synchronisation: each object is read or written by its own REST call.

**The branch argument.** The CMS's branched resources take a `branch` query parameter
(`10-design-studio.md` §3.1). The tools that reach them take a `branch` argument (`BranchArg` in
`mcp/tools.json`): the construct tools (`create_construct`, `update_construct`, `get_construct`,
`list_constructs`), the datasource tools (`list_datasources`, `get_datasource`), the template tools
below and `get_template`, `list_templates`, the portal implementation tools and `render_preview`. In a Design Studio session GenAIx sets it to the design
target's branch and refuses another; the model never chooses it. A Workspace session's calls carry
none, and work in the default branch as before.

`render_preview` with a branch answers the `branch` it rendered in and the `template` (`id`,
`edited`) it used, so the render check proves that a render shows the branch and the saved
template (`13-design-studio-verification.md` §2); a render without them is never a pass. `render_preview`
also renders an unsaved `page` with sample values for a template's editable tags (`POST
/page/preview?branch=`), so a changed template shows the set's own content. A template created in
the branch cannot be rendered before the merge: the CMS lets pages, unsaved ones too, use only
templates of the default branch (D-250 in GenAIx's drift log).

| Tool | Access | Purpose | CMS REST |
|---|---|---|---|
| `create_template` | write | Create a master template in the branch and link it to folders (the links take effect with the merge) | `POST /template?branch=`, `POST /template/link?branch=` |
| `update_template` | write | Change a template's source or template tags in the branch (the CMS copies a default-branch template on its first change) | `POST /template/{id}?branch=` |
| `link_template_to_folders` | write | Link a template created in the branch to folders | `POST /template/link?branch=` |
| `get_template_usage` | read | The pages that use a template, and per template tag how many of them a change would put out of sync | `GET /template/{id}/tagstatus` (counts per tag; not branched); the page list endpoint is Gentics TODO G8 |
| `list_design_files` | read | List a directory of the design target's design files | API-only file storage (G1) |
| `read_design_file` | read | Read one design file | API-only file storage (G1) |
| `write_design_files` | write | Write files into one directory of the design files; `design.json` only with the conditional write (G3) | API-only file storage (G1) |
| `list_portal_implementations` | read | The portal implementations of a node, with their file names | `GET /portalimplementations?branch=`, `GET /portalimplementations/{id}/files?branch=` |
| `read_portal_implementation_file` | read | Read one file of a portal implementation | `GET /portalimplementations/{id}/content/{path}?branch=` |
| `write_portal_implementation_file` | write | Write one file of a portal implementation in the branch | `PUT /portalimplementations/{id}/content/{path}?branch=` |
| `delete_portal_implementation_file` | write | Delete one file of a portal implementation in the branch, for a block a later save no longer has | `DELETE /portalimplementations/{id}/content/{path}?branch=` |
| `assign_portal_implementation` | write | Assign a portal implementation to a node; not branched, so only after the merge. Not called by GenAIx since `1.0.0-rc.9`: the Design Studio assigns | `PUT /node/{id}/portalimplementations/{id}` |
| `get_branch` | read | The branch, the objects it creates, changes or deletes, and a fingerprint of their contents (recorded by `release`; read by `publish` to see that the branch is merged) | `GET /branch/{id}`, and the branched resources |
| `merge_branch` | write | Merge the branch; the conflict list when refused. Not called by GenAIx since `1.0.0-rc.9`: the Design Studio merges through the CMS API | `POST /branch/{id}/merge` |
| `keep_branch_object` | write | Resolve a `modified` or `deleted` conflict in favour of the branch | `POST /{resource}/{id}/keep?branch=` |
| `reset_branch_object` | write | Reset one object in the branch: remove what an earlier save built, or resolve a conflict in favour of the default branch | `POST /{resource}/{id}/reset?branch=` |

Notes for the CMS team:

- **No branch lifecycle for GenAIx.** Creating, renaming and deleting branches is the Design
  Studio's; GenAIx gets no tool for it.
- **Branch limits** are stated in the template tools: only master templates; folder links only for
  templates created in the branch; a portal implementation created in the branch is assigned only
  after the merge. GenAIx refuses a decomposition that needs anything else before it writes.
- **`get_branch`'s list of changed objects and its content fingerprint** are not REST responses of
  `f-gpu-2793` yet. The tool can compose them from the branched resources, or the CMS can add them to
  `GET /branch/{id}`. The fingerprint must change with any content change, not only with an edit
  timestamp.
- **Design file tools** read and write the `files-private` storage of the package `design-studio`
  (GPU-2795) under `branches/<branch>/` (`12-design-studio-files.md` §1). They accept only
  normalised paths under `design/`, no `.` or `..` segment, and the CMS checks the normalised path.
  The conditional write (G3) is checked by the tool until the REST API has one; a stale
  `expectCurrentRevision` is the problem `conflict` (409). GenAIx's own gate also refuses the model's calls on `evidence/` paths
  (`12-design-studio-files.md` §6).
- **Portal implementations** are on the unreleased branch `f-gpu-2770`; their tools follow its REST
  API and the branch parameter of `f-gpu-2793`.
- **Removed with the preview node:** `list_package_objects`, `add_template_to_package`,
  `get_node_publish_status`.
- `render_diff` stays `future`: the render check (`13-design-studio-verification.md`) replaces it.
  `decompose_design` is removed: decomposition is the designer's and GenAIx's own work, and its
  result is the decomposition in the design files (`12-design-studio-files.md` §3).
- **Integrations** have no tools yet: they follow from the integration object Gentics defines
  (G10, §2).

## 2. What an integration must declare

A region whose data comes from an external system (events, products, a contact card) is an
**integration block**. The System Integrator builds the integration in code, in the project
repository, against the Integration Kit of the CMP version; the Design Studio and GenAIx never
implement one (19 Nov meeting). For GenAIx to map a region to an integration and render it in a
preview, the integration must be registered in the CMS as an object GenAIx can read, and declare:

| Part | Content | Why GenAIx needs it |
|---|---|---|
| Identity and version | Name, major version, status (released or not) | The mapping names `integration` and its version; a new major version is a new mapping |
| Data types | Each object type as JSON Schema; each field with a description and a **semantic type** from the kit's fixed vocabulary (`title`, `text`, `datetime`, `image`, `link`, `money`, `status`, …) | GenAIx matches a region's content to fields by meaning, not by name |
| Operations | `list`, `get`, `search` as needed, with parameters, paging, sorting and filters (an OpenAPI fragment of the kit) | GenAIx knows which operation a region needs and what a template may configure |
| States | Per operation: success, empty, no results, error | Every state needs a design; GenAIx renders each one |
| Example data | At least three objects per type, and one response per operation and state | The preview and the render check need data without the external system |
| Preview provider | Serves the operations from the example data | The preview portal renders integration blocks without production access |
| Runtime flags | Cacheable, personalised, indexable; what a template may configure | GenAIx does not propose a design the integration cannot serve (for example a personalised block on a cached page) |

An integration declares **no** markup, CSS, presentation parameters or assumptions about where it is
placed, and no secrets: presentation is the Design Studio's work. When no registered integration
provides the data a region needs, GenAIx maps the region as an integration block with a placeholder,
writes no code for it, and the UI can hand the System Integrator a task with the wanted fields
(`03-genaix-api.md` §9.2 shows the same task handover for constructs). A placeholder is a non-blocking finding of the integration check (`13-design-studio-verification.md` §1).

Gentics defines where this object lives in the CMS and how it is read (Gentics TODO G10,
`10-design-studio.md` §5); the tools to list and read integrations follow from it.
