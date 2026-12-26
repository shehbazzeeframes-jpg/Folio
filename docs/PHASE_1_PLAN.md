# Phase 1 plan: design foundation

Stories: US-04 (sign in), US-05 (library), US-25 (safe releases), plus the "Demo mode" label from DM-3.
Database: Supabase running on this PC (owner, 2026-12-26). Everything stays free and local.

## Before any code: two installs (owner)

Supabase on Windows needs a container runtime. Its Docker-free mode does not support Windows.

1. In PowerShell opened as administrator, then restart the PC: `wsl --install --no-distribution`
2. After the restart: `winget install -e --id Docker.DockerDesktop`, then open Docker Desktop once and accept its terms.

Docker Desktop is free for personal use, education and businesses with fewer than 250 employees and under $10 million revenue. Otherwise use Podman, which is free for everyone.

## Downloads that approving this plan covers

npm packages (Next.js 16, React 19, Astryx 0.7.36 with the Chocolate theme, lucide-react, Supabase client and CLI, Playwright), Playwright's test browser, and Supabase's container images (several GB, on first start). This PC has 229 GB free.

## Order of work (a demo and your approval after each)

### 1. Setup: US-25.1 and the Demo mode label
- **Build:** Next.js app without Tailwind, Astryx and theme, app shell with light and dark mode and the "Demo mode" label, local Supabase, README, Playwright.
- **Files:** `src/app/` (layout, providers, globals), `src/components/shell/`, `supabase/config.toml`, `scripts/`, `README.md`, `.env.example`, `package.json`.
- **Proof:** a fresh copy runs by following the README; `npx astryx doctor` has no failures; build, type check and tests pass.

### 2. US-04: sign up and sign in
- **Screens:** sign up, sign in, forgotten password, new password (`login-split` template; `TextInput`, `Button`).
- **Data:** `profiles`. Confirmation and reset emails land in Supabase's local inbox on this PC; nothing is sent out.
- **Rules:** messages never say whether an email exists. Sessions are checked on the server.
- **Proof:** Playwright signs up, confirms, signs in and resets a password; a second account is refused the first one's book by URL and by API.

### 3. US-05: the library and the 3D book
- **Screens:** library (`library` template; `ClickableCard`, `TextInput`, `ProgressBar`, `EmptyState`), delete `Dialog`, a plain book page to open into.
- **Data:** `books` (title, genre, planned chapters, last place, last edited) and `chapters` (number, title, approved). Row level security on both: owners only. Deleting a book deletes its chapters.
- **3D book:** our own CSS piece (CSS Modules, theme tokens). Thickness follows approved chapters out of planned. Reduced motion respected.
- **Test data:** a seed command creates two test accounts holding the three sample books at different progress. Books cannot be created in the app until Phase 2.
- **Proof:** thickness compared in a test; search over 50 books; delete and reopen tests; screenshots at 1440, 768 and 375 px.

### 4. US-25.2 and US-25.3: automatic checks
- **Build:** checks for build, type check, tests and secrets on every push (`.github/`), and the same secret check before a commit on this PC.
- **Needs your decision first:** there is no GitHub repository yet, and GitHub's free plan cannot block merges on a private one. The choices: a public repository (free, meets both criteria, publishes the code, documents and sample books), a paid plan (needs a card), or stay private and leave US-25.2 and .3 not passed.

## What cannot be fully met in Phase 1

- **US-05.5** (open a book where you left off): the interview, blueprint and studio screens to return to arrive in Phases 2 and 3. Phase 1 saves the place and opens a plain page there. It stays not passed until Phase 3.
- **DM-3** as a whole: Phase 1 adds the label; the message about your own idea comes in Phase 2.
- **US-25.2** and **US-25.3** ("merging is blocked"): depend on the GitHub decision.

## How the open wording will be tested

- **US-04.1:** email confirmation is on; a password has at least 8 characters.
- **US-04.2:** an unknown email, a wrong password and an unconfirmed account all get the same message.
- **US-04.3:** asking for someone else's book answers exactly like a book that does not exist, through the app, its API and the database's own API.
- **US-05.2:** at the same planned length, each approved chapter adds visible thickness, measured in the browser and shown in screenshots.
- **US-05.3:** search ignores capitals and matches any part of the title; "no match" repeats what you typed and offers to clear it.
- **US-25.1:** a copy in an empty folder is run from the README alone. On this PC that does not prove a clean computer.
- **DM-3 label:** on every screen in demo mode, sign-in included, and absent in claude mode.

## Risks

- Astryx is in beta. Versions are pinned, and each template is checked for `stylex.create` and heroicons before use.
- Docker, Supabase and Next.js together are heavy for 16 GB of memory. Unused Supabase services (analytics, realtime, edge functions) are switched off; this also avoids opening Docker to the network.
- The Phase 0 engine was written for Node, not Next.js. Phase 1 barely touches it; joining them is checked at the start of Phase 2.
- The database's secret key stays on the server. Local keys work only on this PC; the README says which values to put in `.env.local`.
