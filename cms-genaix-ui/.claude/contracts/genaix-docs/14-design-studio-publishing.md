# Design Studio: publishing

Publishing makes a checked set live: the CMS merges the design target's branch into the default
branch (`10-design-studio.md` §3). Nothing reaches the live site before the designer deliberately
publishes, and green checks do not publish by themselves.

Since `1.0.0-rc.9` the **Design Studio** publishes: it merges the branch and runs the structure
repair itself, through the CMS API. GenAIx's `publish` transition of the design plan then only
records the merge (§3). Until `1.0.0-rc.8` GenAIx's publish run merged the branch behind a gate and
proposed conflict resolutions; that is removed.

```mermaid
flowchart LR
    R["release<br/>GenAIx: checks pass, what was checked recorded"] --> M["Merge the branch<br/>Design Studio, CMS API"]
    M -->|"merged"| S["Structure repair<br/>Design Studio, CMS API"]
    S --> P["publish<br/>GenAIx records the merge"]
    M -->|"conflicts"| C["The Design Studio lists the conflicts<br/>nothing changed"]
```

## 1. What the merge does

The CMS applies every change of the branch to the default branch in one transaction (branch guide
`admin_branches.textile`, "Merging"):

- tag types (constructs), portal implementations, datasources, CR fragments and object property
  definitions created in the branch move to the default branch with their IDs; changed ones are
  applied to the originals, whose IDs are kept, so existing tags stay valid; deleted ones are
  deleted;
- templates are merged last: changes are applied to the originals, template tags are matched by
  name, and the pages using a changed template are synchronized; templates created in the branch
  get their folder links;
- afterwards the branch is empty but still exists.

## 2. What the Design Studio does

1. **After the checks passed** (`release`, `11-design-studio-use-cases.md` §5), and after the
   designer confirmed, it merges the branch: `POST /rest/branch/{id}/merge`.
2. **Conflicts:** the CMS refuses the merge as a whole, with a list of conflicts, when the default
   branch changed in a way the branch would override. Nothing is changed. The Design Studio lists
   the conflicts; resolving them is the Design Studio's and the designer's. After a resolution the
   branch changed, so the checks run again.
3. **Merged:** it runs the structure repair of the node's content repository
   (`PUT /rest/contentrepositories/{id}/structure/repair`), so that the portal receives the new
   files, and a regular publish makes portal implementations live.
4. Right after a successful merge it calls the design plan's `publish` transition (§3).

**What was checked.** Since `1.0.0-rc.9` a released design plan carries `design_release`
(`openapi.yaml`, `Plan`): the branch's fingerprint, the decomposition revision and the time of the
last passed checks. The fingerprint is a hash over the contents of every object the branch creates,
changes or deletes (`get_branch`, `15-design-studio-cms-and-si.md` §1). A Design Studio that can call
the MCP tool `get_branch` compares it before the merge; the CMS REST API has no fingerprint (§5).

## 3. The `publish` transition

`POST /sessions/{id}/plans/{plan_id}/transitions` with `publish`, allowed from `released`. The run
is GenAIx's own, without a model. It reads the branch with `get_branch`:

- **The branch still holds changes:** no merge happened. The run ends `run.failed` with
  `409 design_branch_not_merged`, changes nothing, and the plan stays `released`.
- **The branch is empty:** the plan becomes `published` (`plan.updated`), the `design_revision`
  part ends with `status: published`, the set's `design.json` says `published`, and each published
  template keeps its design metadata (`12-design-studio-files.md` §5).

GenAIx never merges, assigns a portal implementation or resolves a conflict. `merge_branch`,
`reset_branch_object` for conflicts and `assign_portal_implementation` are not offered to the model,
and since `1.0.0-rc.9` GenAIx's harness no longer calls `merge_branch` or
`assign_portal_implementation` either. `409 design_merge_conflict` and the `before_publish` gate
`branch_unchanged` are no longer used.

A published set takes no further change: GenAIx refuses a `revise` of its plan. The designer
duplicates it as a draft on a new branch (`11-design-studio-use-cases.md` §7).

## 4. Portal implementations

A portal implementation created in the branch can be assigned to nodes only after the merge, and
reaches a portal only through a regular publish. Both are the Design Studio's, after its merge.

## 5. Open

- **Proof before the merge.** Between the checks and the Design Studio's merge, nothing in GenAIx
  proves the branch is unchanged: the fingerprint exists only in the MCP tool `get_branch`, not in
  the CMS REST API. This is weaker than `1.0.0-rc.8`, where GenAIx's gate compared it right before
  its own merge. Either the Design Studio compares `design_release.fingerprint` through the MCP
  tool, or the CMS offers the fingerprint (or a conditional merge, G11) in REST.
- **Integration blocks on Portal PHP.** Portal Java gets them through an evaluating view
  (`11-design-studio-use-cases.md` §4, since `1.0.0-rc.10`). Portal PHP is not part of the pilot:
  evaluating the page with `@eval` would also run Blade in imported text and in editors' input.
- **Rich text on a page with an integration.** The evaluating view would compile an `<eval>` an
  editor types into a part that outputs raw HTML, so such pages get text parts only. Rich text there
  needs the CMS to escape `<eval>` in rendered content.
- **Rollback.** The CMS keeps no history of templates and tag types, and the merge empties the
  branch, so the user story's "rollback point" has no counterpart yet. Whether it is in scope, and as
  a CMS restore point, is not decided.
