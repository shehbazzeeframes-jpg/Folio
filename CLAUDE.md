# Folio: AI Book Writing Studio

"Folio" is a working name. Once there is code, keep it in one config file.

**At the start of every session, read `docs/PRODUCT_BRIEF.md`.** It is the full brief. This file only repeats the working rules.

## How to work (brief section 0)

- Work through the phases in brief section 10 one at a time. At the end of each, stop, show the result and wait for approval.
- Before each phase, give a short plan: files, components, data and risks. Then build.
- Happy flow first. Loading, empty, error and edge states are a separate pass after the happy flow is approved.
- Test everything yourself: run the build, open the pages in a browser, take screenshots at 1440, 768 and 375 px, and fix what is wrong. Do not hand testing back to the user.
- Commit after each working feature. Never commit API keys. Keep `.env.example` current and say which values go in `.env.local`.
- If something is unclear, choose a sensible default, record it in `docs/DECISIONS.md` and continue. Ask only when a wrong guess would be expensive to undo.
- Report honestly. If something is not working or not tested, say so.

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

- [ ] `npm run build`, type check and tests pass
- [ ] `npx astryx doctor` has no failures
- [ ] No hex colours, raw px values, `stylex.create`, heroicons or second UI library in the source
- [ ] Every UI element that Astryx covers uses the Astryx component
- [ ] Screenshots checked at 1440, 768 and 375 px in light and dark mode
- [ ] The full flow works by keyboard only
- [ ] The main flow is covered by a Playwright test
- [ ] No API key or secret reaches the browser

## Commands

- `npm test`, `npm run typecheck`
- `npm run phase0` writes the test books into `runs/` (billed; resumes, never pays twice)
- `npm run score` scores a run (billed)
- All billed calls are logged in `runs/usage.jsonl` and capped at $25 in total. Do not delete it.

## Agent notes from tools

Next.js and Astryx write their own agent notes (`AGENTS.md`, blocks in this file) when set up. Keep them. When scaffolding, do not let a generator overwrite this file: merge its notes in.
