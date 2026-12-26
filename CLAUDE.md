# Folio: AI Book Writing Studio

"Folio" is a working name, kept in `src/config.ts`.

**At the start of every session, read `docs/PRODUCT_BRIEF.md`, the current phase's stories in `docs/USER_STORIES.md`, and `docs/STATUS.md`.** The `MASTER_PROMPT.md` and `USER_STORIES.md` at the root are the owner's originals; when they change, copy them into `docs/`. The brief says how to build, the stories say what done means. If the two disagree, stop and ask.

## How to work (brief section 0)

- Work through the phases in brief section 10 one at a time. After each story, give a short demo and wait for approval. At the end of each phase, stop for a full review.
- Before each phase, give a short plan by story ID: files, components, data and risks. Then build.
- Happy flow first. Loading, empty, error and edge states are a separate pass after the happy flow is approved.
- Test everything yourself: run the build, open the pages in a browser, take screenshots at 1440, 768 and 375 px, and fix what is wrong. Do not hand testing back to the owner.
- Commit after each accepted story, with the story ID in the message. Never commit API keys. Keep `.env.example` current and say which values go in `.env.local`.
- If something is unclear, choose a sensible default, record it in `docs/DECISIONS.md` and continue. Ask only when a wrong guess would be expensive to undo.
- Report honestly. If something is not working or not tested, say so.
- Never change, weaken or delete a criterion to make it pass. Ask first.

## Astryx workflow for every screen (brief section 3.3)

1. `npx astryx build "<screen idea>"` to find the best starting template
2. `npx astryx template <name> --skeleton` to understand the layout
3. `npx astryx template <name> <path>` to scaffold it
4. `npx astryx component <Name>` to read the real props before using any component
5. `npx astryx search "<need>"` before building anything custom
6. `npx astryx docs layout`, `docs principles` and `docs tokens` for layout decisions

**Never guess a component name or prop.** For example, Button takes its text through `label`.

## Hard rules (brief section 3.4)

- Use an Astryx component for everything it covers. Never recreate one by hand.
- Only semantic tokens for colour, spacing, radius, shadow and type. No hex values, no raw px.
- All interface text uses Astryx `Text` and `Heading`. Never set font size, weight or line height by hand.
- Use layout components (`Layout`, `VStack`, `HStack`, `Grid`, `Section`) with `gap` and padding. No empty elements as spacers.
- Page sections own their padding. No padding on the page wrapper.
- Custom pieces use CSS Modules with Astryx CSS variables. No `stylex.create()`; there is no StyleX compiler.
- Do not scaffold the `editor` or `kanban-board` templates. Check any other template for `stylex.create` first.
- Replace every `@heroicons/react` import with the matching lucide-react icon passed through Astryx `Icon`. Do not keep heroicons installed.
- No Tailwind, shadcn/ui, MUI, Radix or other UI library. TipTap is the one exception, for the manuscript editor, styled only with Astryx tokens.
- Lists of data use `List` or `Table`. `Card` is only for separate objects such as books.
- Create and edit forms use a centred `Dialog`, not a drawer or side sheet.
- No icons on action buttons inside dialogs.
- Any option set that can grow (genres, styles) must be searchable. No long fixed row of chips.
- WCAG 2.2 AA, full keyboard use, visible focus, reduced motion support.

## Quality gates: a phase is done only when all pass (brief section 9)

Gates that need a user interface do not apply to Phase 0.

- [ ] Every Must criterion for the phase passes, with evidence listed in `docs/STATUS.md`
- [ ] `npm run build`, type check and tests pass
- [ ] `npx astryx doctor` has no failures
- [ ] No hex colours, raw px values, `stylex.create`, heroicons or second UI library in the source
- [ ] Every UI element that Astryx covers uses the Astryx component
- [ ] Screenshots checked at 1440, 768 and 375 px in light and dark mode
- [ ] The full flow works by keyboard only
- [ ] The main flow so far is covered by a Playwright test
- [ ] No API key or secret reaches the browser

## Development team (brief section 12)

The main session is the **tech lead**: it plans, assigns work, connects the parts and talks to the owner. Agents are in `.claude/agents/`.

| Agent | May change |
|---|---|
| `product-analyst` | `docs/USER_STORIES.md`, only with the owner's approval |
| `ux-designer` | `docs/design/` |
| `ai-engineer` | `ai/`, `src/server/ai/` |
| `backend-engineer` | `supabase/`, API routes, `src/server/` except `ai/`, `integrations/`, `exports/` |
| `frontend-engineer` | `src/app/` except API routes, `src/components/` |
| `integrations-engineer` | `src/server/integrations/`, `src/server/exports/` |
| `devops-engineer` | `.github/`, `scripts/`, deployment config, `.env.example` |
| `qa-engineer` | `tests/` |
| `code-reviewer` | Nothing (read-only tools) |

Only the tech lead changes other shared files, such as `package.json`, shared types and the root layout.

### Each story

**Story → screen design and data rules (in parallel) → API and AI → UI → testing → review → demo**

1. `product-analyst` checks the criteria are clear and testable. Ask the owner only if a real product decision is missing.
2. `ux-designer` writes the screen spec while `backend-engineer` drafts data model, access rules and API shape. The tech lead fixes the contract before building.
3. `backend-engineer`, `ai-engineer`, `integrations-engineer` build only what the story needs.
4. `frontend-engineer` builds the screen against the working API.
5. `qa-engineer` checks every criterion: pass or fail with evidence.
6. `code-reviewer` checks the change, then `product-analyst` confirms the story. Merge only after both pass.
7. The tech lead verifies the evidence, updates `docs/STATUS.md`, and demos: how to open the feature, 3 things to try, screenshots, anything unfinished. Wait for approval before the next story.

Work on a branch per story. Skip steps a story does not need. `devops-engineer` works in Phase 1 and Phase 6, and when a story changes deployment. Never deploy to production without approval.

### Team rules

- An agent never approves its own work. `qa-engineer` and `code-reviewer` report; the owner of the file fixes.
- Agents do not see the conversation. Each task includes the story ID, criteria, contract, allowed files and expected output.
- Parallel builders only when the contract is fixed and files do not overlap. At most 2 at once.
- Use only the agents a story needs. Do small fixes in the main session.
- After 2 failed fix rounds on the same problem, stop and tell the owner what was tried, the likely cause and the options.
- Never mark a criterion passed because an agent says so. Check the evidence.
- Tool settings do not enforce file ownership (except that the reviewer cannot write). Check `git diff` after each agent.

### Agent report format

```
Story: US-00
Result: done / blocked / failed
Files changed:
Criteria: US-00.1 pass (evidence), US-00.2 fail (reason)
Risks or open questions:
```

`docs/STATUS.md` has one row per criterion: ID, status (not started, building, testing, passed, demo approved, failed, blocked), evidence and date. At the end of each phase, show totals and every criterion not passed. Every test names the criterion it proves.

## Commands

- `npm test`, `npm run typecheck`
- `npm run demo -- --book thriller` plays a sample book in demo mode (free; `--approve`, `--styles`, `--rewrites`, `--bible`, `--fail`, `--restart`)
- `npm run phase0` writes the test books into `runs/` (billed; resumes from the last saved step) and ends with the cost report
- `npm run approve -- --book <id>` approves the chapter `phase0 --review` left waiting (billed); `--choose "1=bible,2=chapter"` settles its conflicts
- `npm run score` scores a run (billed)
- `npm run samples` writes a sample for every genre and style (billed; `--list` is free; `--check <genre>` runs the blind style test)
- `npm run cost -- --run <name>` shows what a run cost (free)
- AI calls go through `createLlm` (`src/server/ai/provider.ts`). Billed commands run only with `AI_MODE=claude`; demo is the default.
- All billed calls go through `runs/usage.jsonl`, capped at $25 in total. Do not delete it. Run one billed script at a time.

## Agent notes from tools

Next.js and Astryx write their own agent notes (`AGENTS.md`, blocks in this file) when set up. Keep them. When scaffolding, do not let a generator overwrite this file: merge its notes in.

<!-- ASTRYX:START -->
Astryx v0.7.36 · 180 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";
  reset.css makes the page follow the OS light/dark setting. Existing app whose own colors don't follow it (no light-dark() or prefers-color-scheme): add :where(html:not([data-theme])) { color-scheme: light } after the imports, plus .dark { color-scheme: dark } if it puts .dark on <html>. A <Theme> doesn't change the app's own colors.

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.
When asked to share a page as one file, run `astryx experimental export <page.tsx>`: the file opens anywhere and its controls work; `--reverse` gets the source back.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then tokens (var(--color-*|--spacing-*|--radius-*)). No raw hex/px. No StyleX/Tailwind compiler here — don't use xstyle/utility classes directly. Some templates use StyleX and need a compiler plugin; see `astryx docs styling-overview`.
- Palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app, never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page. Run `astryx theme add <slug>` to import; in code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or a token.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->
