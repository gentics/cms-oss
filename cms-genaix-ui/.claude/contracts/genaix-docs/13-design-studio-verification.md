# Design Studio: verification

Before a set can be published, GenAIx checks its **saved state**: the decomposition revision and
the tag types and templates the last save built in the branch. The checks are the `before_release`
gates of `design_create` (`08-workflow-modules.md` §7), run by the harness, never by the model, when
the designer runs them with the plan's `release` (`11-design-studio-use-cases.md` §5). Any later
change (a new save, a revision of the plan, an edit in the branch) means they run again. Green
checks only make publishing possible.

## 1. The five groups

| Group | Gate | What it checks | Blocking |
|---|---|---|---|
| Decomposition | `decomposition` (`script`) | Every tag type is confirmed; every area of a page is covered by a tag type or marked as static; region ids are unique and stable; locked files unchanged | yes |
| Tag types | `tag_types` (`script`) | What the save built matches the decomposition: each tag type and template exists in the branch with the decided parts and settings; bindings to existing tag types are complete; no object of an earlier save is left over | yes |
| Integrations | `integrations` (`script`) | Each integration block names a registered integration, version and operation the CMS knows, binds only fields the integration declares, and has a design for each state | yes, except a placeholder for a missing integration, which is a `warn` naming it |
| Render difference | `render_check` (`script`) | §2 to §5 | yes |
| Accessibility | `accessibility` (`script`) | Text contrast per WCAG 2.1 AA (4.5:1, 3:1 for large text), measured in the rendered pages with axe-core's `color-contrast` rule | a `fail` blocks; a contrast the rule cannot decide is a `warn` |

A vision reviewer (`subagent`) adds advisory findings to the render group; it can never turn a
script `fail` into a pass.

Each group is one gate, and every gate execution yields exactly one check
(`design_create/chk-<gate id>`, `03-genaix-api.md` §4.2) with the group's verdict and its findings
folded into `message`. The single findings are records in the group's evidence, `report.json`, each
with its severity, message and the tag type or page it concerns as `target`; the Design Studio counts
Passed, Warnings and Blocking from them and offers "Go to tag type" or "Show page". An unconfirmed
tag type is the finding "‹name› is not confirmed yet"; a confirmed one made by hand is reported as
"‹name› decomposed by hand · n parts".

## 2. What is rendered

GenAIx renders every page type of the set through the CMS in the design target's branch
(`render_preview` with the branch, `15-design-studio-cms-and-si.md` §1), so the pages use the
branch's tag types and templates. A page type whose template is new in the branch cannot be rendered before
the merge (the CMS refuses pages, unsaved ones too, on a template created in a branch); the render
check reports it as not rendered. A pinned Chromium on Linux loads the rendered page, with fixed
fonts and font-hinting settings, after the page's web fonts have loaded:

| Viewport (CSS px) | Device scale | States |
|---|---|---|
| 390 × 844 | 2 | Page as loaded; main menu opened |
| 768 × 1024 | 1 | Page as loaded |
| 1440 × 900 | 1 | Page as loaded |

Each viewport is rendered in **every language of the node**.

**What cannot be rendered yet.** Pages are not branched, so a template the save created in the
branch has no page to render until the branch is merged. Portals do not evaluate the branch, so
blocks a portal renders (integration blocks, portal templates) show the default branch
(`10-design-studio.md` §3.1, Gentics TODO G9). A page that could not be rendered in the branch, or a
render that cannot be shown to come from the branch and the saved revision, is a **blocking**
finding naming the page: an unrendered page is never a pass, and never an acknowledgeable warning.

## 3. What is compared

The rendered page against the frozen set's page of the same page type and language:

- **Structure:** the normalised content DOM (headings, landmarks, links, the areas of the
  decomposition and their order).
- **Layout:** the bounding boxes of the decomposition's areas, within a few pixels.
- **Navigation:** every navigation link resolves to a page of the node; the opened mobile menu
  shows the same entries.
- **Pixels:** a screenshot difference outside agreed masks (dates, rotating content).
- **Locked imports:** the hashes of the imported files (`12-design-studio-files.md` §2).

## 4. Verdicts of the render group

| Verdict | When |
|---|---|
| `pass` | Structure, layout and navigation match; locked files unchanged; no differing pixel outside the masks |
| `warn` | An approved font substitute, or a visual-only difference of at most 0.1 % of a screenshot's pixels on work that is not locked. The designer can acknowledge it (`03-genaix-api.md` §4.2) |
| `fail` | A page that could not be rendered in the branch (§2); a font or asset missing; a locked file changed; a structural or navigation regression; a visual difference above the threshold |

The verdicts arrive as `check.updated` (`design_create/chk-render-check` and the other groups'
checks). The evidence, `report.json` and `screenshots/`, is written by the GenAIx harness into the
revision's `evidence/` directory; the UI reads it there, and GenAIx's tool gate refuses the model's
calls on any `evidence/` path (`12-design-studio-files.md` §6).

**Until the CMS stores design files** (G1), GenAIx also serves the screenshots as **gate evidence
files** of the session, and the UI reads them there. The render check's `Check.evidence` (and its
evidence file, `evidence_file_id`) lists them as `screenshots`, one entry per page type, language
and viewport: `{file, page_type, language, viewport, file_id}`, `file` named as above
(`home.de.390x844.png`). The UI downloads one with `GET /sessions/{id}/files/{file_id}/content`.
They are gate evidence like every other: never listed for the model, gone with the session. Once
the storage exists GenAIx writes them to the revision's `evidence/` as well.

## 5. Linux to Linux, and the designer's Windows screenshots

Text rendering differs between Windows and Linux (hinting, gamma, stem weight), so pixel equality
across operating systems is not possible. Pixel comparison therefore only compares renders made by
the same pinned browser and fonts. A designer's screenshots, mostly taken on Windows, go to the
advisory vision reviewer, which reports hierarchy, clipping and spacing problems as `warn` findings.
No Windows browser service is used.

## 6. Fonts

- The web fonts a source uses are kept in the revision's `fonts/` and served with it.
- For common Windows fonts the renderer has metric-compatible substitutes that keep line breaks and
  layout: Liberation Sans, Serif and Mono for Arial, Times New Roman and Courier New, Carlito for
  Calibri, Caladea for Cambria, Selawik for Segoe UI.
- **No Windows font file is ever shipped** in a GenAIx image; Microsoft's font licence forbids
  copying them to servers.
- For each key region the report names the requested font family and the font actually drawn
  (Chrome DevTools Protocol `CSS.getPlatformFontsForNode`), with the glyph count. A substitute is a
  `warn` that asks for a licensed web font; a font that is neither loaded nor substituted is a
  `fail`. A font is never replaced silently.

`report.json`, per page, viewport and language:

```json
{
  "revision_id": "r0004-7f3a", "page_type": "home", "language": "de", "viewport": "390x844@2",
  "branch_id": 7, "rendered_in_branch": true, "verdict": "warn",
  "fonts": [
    { "region_id": "rg-header", "requested": "Segoe UI", "drawn": "Selawik", "glyphs": 214, "status": "substituted" },
    { "region_id": "rg-teaser-1", "requested": "Inter", "drawn": "Inter", "glyphs": 388, "status": "loaded" }
  ],
  "contrast": [
    { "region_id": "rg-hero", "ratio": 3.9, "required": 4.5, "status": "fail" }
  ],
  "findings": [
    { "severity": "warning", "region_id": "rg-header", "message": "Segoe UI is drawn as Selawik; provide a licensed web font." }
  ],
  "screenshot": "evidence/screenshots/home.de.390x844.png"
}
```

## 7. Safety of rendering

Rendering an imported page runs its JavaScript. The renderer runs inside the run sandbox, with no
CMS credential and no access to GenAIx's services, and reaches only the CMS rendering of the branch
and the asset hosts the page names. The runner image ships the pinned browser and the fonts above.
