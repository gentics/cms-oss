# Design Studio: publishing

Publishing makes a checked set live: the CMS merges the design target's branch into the default
branch (`10-design-studio.md` §3). Nothing reaches the live site before the designer deliberately
publishes, and green checks do not publish by themselves. The designer publishes with the plan's
`publish` transition (`11-design-studio-use-cases.md` §6); its run is GenAIx's own, without a model,
like a Workspace plan's publish run.

```mermaid
flowchart LR
    R["release<br/>checks pass, hash recorded"] --> P["publish"]
    P --> G{"Gate branch_unchanged<br/>hash still the same?"}
    G -->|"no"| X["design_branch_changed<br/>run the checks again"]
    G -->|"yes"| M["Merge the branch<br/>one CMS transaction"]
    M -->|"merged"| L["published<br/>report what the CMS answered"]
    M -->|"conflicts"| C["design_merge_conflict<br/>revision: one item per conflict"]
    C --> R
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

## 2. The gate before the merge

When the checks pass, `release` records the branch's **fingerprint**, a hash over the contents of
every object the branch creates, changes or deletes (`get_branch`, `15-design-studio-cms-and-si.md`
§1), together with the current **decomposition revision**. The publish run's last step before the
merge is the blocking `before_publish` gate `branch_unchanged`. It reads both again and compares:

- **The same:** the run merges directly after the gate.
- **Different** (the Design Studio, another editor or a client changed the branch or the
  decomposition after the checks): nothing is merged; the run ends `run.failed` with
  `409 design_branch_changed`. The plan stays `released`, and the designer runs the checks again
  with `release`, which a design plan allows from `released` and which replaces the recorded
  fingerprint.

The gate and the merge are two calls, so only a change in that instant could slip through. A
conditional merge in the CMS would make them atomic (Gentics TODO G11, optional).

## 3. Merge conflicts

The CMS refuses the merge as a whole, with a list of conflicts, when the default branch changed in
a way the branch would override. Each conflict names the object's type, ID, keyword or name, and a
reason:

| Reason | Meaning | Resolution GenAIx proposes |
|---|---|---|
| `modified` | The object was changed in the default branch after the branch copied it | `keep_branch_object` (the branch's version wins; parts added in the default branch are kept) or `reset_branch_object` (the default branch's version wins) |
| `deleted` | The object was deleted in the default branch after the branch copied it | `keep_branch_object` (the branch creates it again) or `reset_branch_object` |
| `duplicate` | The keyword or name is used by another object in the default branch | Rename in the branch, or `reset_branch_object` |
| `inuse` | The branch deletes an object the default branch still uses | Always the designer's choice |

On conflicts the publish run ends `run.failed` with `409 design_merge_conflict` and the conflict
list; the plan stays `released`. The designer revises the plan (`options.mode: revise`):

1. `design_create`'s proposing run proposes one plan item per conflict, with the resolution and its
   reason.
2. A resolution that changes live pages, such as keeping a changed template that pages use, and
   every `inuse` conflict are asked as a `choice`.
3. After the designer accepts, the run resolves each conflict with `keep_branch_object` or
   `reset_branch_object`, or renames in the branch. GenAIx refuses a keep or reset that no accepted
   item names.
4. The revision changes the branch, so the designer runs the checks again (`release` from
   `released`) and publishes again.

## 4. After the merge

- The run reports what the CMS answered: the tag types and templates now live, and the live pages
  that use a changed template.
- A **portal implementation** created in the branch can be assigned to nodes only after the merge,
  and reaches a portal only through a regular publish. When the CMS answers that this is needed, the
  publish run assigns it to the target's node with `assign_portal_implementation`: the one write
  outside the branch besides the merge, allowed only to this run, after a successful merge, and only
  for a portal implementation the merge created (`10-design-studio.md` §3.2). It reports what the
  CMS answers, and never reports the set as live beyond that answer.
- The plan becomes `published` (`plan.updated`), the `design_revision` part ends with
  `status: published`, and each published template keeps its design metadata
  (`12-design-studio-files.md` §5).
- A published set takes no further change: GenAIx refuses a `revise` of its plan. The designer
  duplicates it as a draft on a new branch (`11-design-studio-use-cases.md` §7).

## 5. Open

- **Rollback.** The CMS keeps no history of templates and tag types, and the merge empties the
  branch, so the user story's "rollback point" has no counterpart yet. Whether it is in scope, and as
  a CMS restore point, is not decided.
