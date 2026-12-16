# CLAUDE.md

Guidance for Claude Code (claude.ai/code) in this repository. The first part is specific to
ownroot; the second part is the shared working conventions (same as `~/code/CLAUDE.md`).
Where they conflict, the project-specific part wins.

## Project

ownroot is a self-hosted recursive DNS resolver with a web dashboard.

- **Unbound** (`docker/unbound`) does the DNS resolution: recursive, DNSSEC-validating, no forwarding.
- **The Nuxt app** (this repo root) is the dashboard, the admin API and the DNS over HTTPS endpoint.
- **Caddy** (`docker/caddy`) terminates TLS in public mode.

Two deployment modes: `public` (VPS, HTTPS, per-device DoH addresses) and `lan` (home network, port 53).
Read `README.md` for the user-facing description, and `.ignore/tasks/roadmap/` for what is next.

## Stack

- Nuxt 4 (`ssr: false`, the dashboard is an authenticated SPA) with Nitro server routes
- Tailwind CSS v4 through `@tailwindcss/vite`; design tokens live in `app/assets/css/main.css` (`@theme`)
- TypeScript, ESLint (`@nuxt/eslint`), Vitest
- Package manager: **npm** (`package-lock.json`)
- Docker Compose: `compose.yaml` plus one overlay (`compose.public.yaml`, `compose.lan.yaml` or `compose.dev.yaml`)

## Commands

```sh
npm run lint        # eslint
npm run typecheck   # nuxt typecheck
npm run test        # vitest
npm run check       # lint + typecheck + test, run before considering work done
npm run build       # production build

scripts/init.sh dev && docker compose up --build   # dev server + real Unbound, http://localhost:3000

npm run test:e2e    # Playwright user journeys, one video each (scripts/e2e.sh)
```

E2E tests (`e2e/`, `playwright.config.ts`) run against a throwaway stack: project `ownroot-e2e`,
`compose.yaml` + `compose.e2e.yaml`, production image, fresh volumes, http://127.0.0.1:3100. It never
reads `.env` and never touches the dev stack. `setup.spec.ts` runs the wizard first and saves the
signed-in session for the other tests, which run one at a time. Videos, traces and `report.json` go to
`e2e-results/` (gitignored). `E2E_KEEP=1 npm run test:e2e` leaves the stack up. Needs Docker, Chromium
(`npx playwright install chromium`) and internet access (Unbound recursion, the blocklist test).

On each pull request, GitHub runs `ci.yml` (lint, types, unit tests, build, Docker images, E2E),
`codeql.yml` (security analysis) and `claude-review.yml` (Claude review against the invariants below).
Mention `@claude` in a comment to ask Claude for more (`claude.yml`). Dependabot opens update PRs weekly.

The dev server runs in a container because the app reaches Unbound through a unix socket stored
in a Docker volume. `npm run dev` on the host works for UI work, but the resolver shows as unreachable.

## Layout

| Path | Content |
| --- | --- |
| `app/` | Pages, layouts, components, composables (client) |
| `server/lib/` | Pure logic with explicit imports, no Nitro auto-imports: **unit-tested** |
| `server/utils/` | Nitro glue (runtime config, session, store singleton) |
| `server/workers/blocks.ts` | Worker thread for all blocklist work (`server/lib/block-engine.ts`), so big lists never hold up DNS answers. Bundled by `scripts/blocks-worker-plugin.ts` |
| `server/api/` | Admin API, all behind `server/middleware/auth.ts`; `body-limit.ts` caps every request body |
| `server/routes/[token]/dns-query.ts` | DNS over HTTPS endpoint |
| `server/plugins/resolver-sync.ts` | Replays rules after an Unbound restart |
| `shared/types/api.ts` | Types shared by client and server |
| `tests/` | Vitest unit tests |
| `e2e/` | Playwright end-to-end tests of the user journeys |
| `docker/` | Unbound image and config, Caddyfile |

## Invariants (do not break)

These are the product. A change that weakens one needs an explicit decision from Florian.

1. **No query logging.** Never log, store or expose which names were resolved or by which device:
   not in the app, not in Unbound (`log-queries: no`), not in Caddy (no `log` directive).
   Aggregate counters only.
2. **Every value sent to Unbound goes through `server/lib/validation.ts`.** Commands are text lines on a
   control socket: unvalidated input is command injection. Add a test for each new input.
3. **Port 53 is never published in public mode**, and Unbound only answers private address ranges.
   The optional open resolver (`server/routes/dns-query.ts`, off by default) is DoH only, rate limited
   per client address in memory, and never answers local record names.
4. **The dashboard makes no third-party request.** Fonts and assets are bundled; no CDN, no analytics.
   Exceptions: GitHub sign-in (the browser goes to github.com when the admin clicks, the server calls GitHub
   to finish that sign-in) and the new-release check (the server, never the browser, reads the latest GitHub
   release twice a day; `NUXT_UPDATE_CHECK=false` turns it off), and DNS over TLS when `NUXT_DOT_CLOUDFLARE_TOKEN`
   is set (the server talks to Let's Encrypt and the Cloudflare DNS API for its wildcard certificate).
   Nothing else, and never from the browser on page load.
   The browser enforces it too: `server/lib/page-policy.ts` builds the Content-Security-Policy.
5. **Unbound stays the resolver.** Do not implement DNS recursion or DNSSEC validation in app code.
6. **Device tokens are secrets.** Compare with `findBySecret` / `safeEqual` (constant time); never log them.
   The open resolver is the only DNS endpoint without a token; it must stay off until the admin turns it on.
   DoT labels (`Device.dotLabel`) are secrets too, separate from DoH tokens, checked with `findBySecret` on every query.
7. **Unbound and the app share uid/gid 1000** so the app can use the control socket. Keep both Dockerfiles in sync.
8. **Containers stay hardened**: `read_only`, `cap_drop: [ALL]`, `no-new-privileges` (`compose.yaml`,
   `compose.public.yaml`). Unbound keeps only CHOWN, DAC_OVERRIDE, SETUID, SETGID and NET_BIND_SERVICE to
   start as root and drop to uid 1000. A new write path needs a volume or a tmpfs, not a writable root.

## Conventions

- Code, comments, UI copy and docs are in **English**.
- UI copy: plain words, sentence case, say what happens ("Block domain", not "Submit").
  Explain DNS terms the first time they appear.
- New business logic goes in `server/lib/` (or `app/utils/`) as pure functions with tests in `tests/`.
- API errors use `createError({ statusCode, message })` with a message the UI can show as is.

---

## How to work

- **Read before writing.** Understand existing structure, conventions, and naming before adding code. Match the surrounding style (indentation, naming, comment density, idioms).
- **Smallest correct change.** Prefer minimal, focused diffs over broad rewrites. Don't refactor unrelated code in the same change.
- **No guessing.** When a fact is verifiable in the repo (file, symbol, config value), verify it instead of assuming.
- **Use the right tool.** Prefer dedicated file/search tools over shell `cat`/`sed`/`grep` when one fits.
- **Confirm risky/outward-facing actions** (deletions, force-push, publishing, anything hard to reverse) unless explicitly authorized to proceed.
- Report outcomes honestly: if tests fail, say so with output; if a step was skipped, say it.

## Package manager

Each project pins one package manager — detect it and use it exclusively:

- `pnpm-lock.yaml` → **pnpm**
- `yarn.lock` → **yarn**
- `package-lock.json` → **npm**
- `bun.lockb` → **bun**

Never mix managers or commit a second lockfile. If the project enforces one (e.g. `packageManager` field, `only-allow` preinstall), respect it.

## Language / typing discipline

- In typed languages, **avoid escape hatches** (`any`, `@ts-ignore`, `// nolint`, `unwrap()` on untrusted input, etc.). Use proper types, generics, or `unknown` and narrow.
- If a linter rule forbids something (e.g. `no-explicit-any`), treat it as non-negotiable, not a suggestion.
- Run the project's linter/formatter before considering work done.

## Commit Convention (Conventional Commits)

All commit messages MUST follow [Conventional Commits](https://www.conventionalcommits.org/).

**Format**: `type(scope): description`

**Allowed types**: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`

**Rules**:

- Type must be lowercase
- Scope is optional but recommended
- Description in lowercase, no period at the end
- Body (if any) separated by a blank line from the description
- Breaking changes: `!` after type/scope, or `BREAKING CHANGE:` in footer

**Examples**:

```
feat(auth): add token refresh on 401
fix(parser): handle empty input without crash
docs(readme): document env variables
ci: cache dependencies between jobs
```

Commit or push **only when asked**. If on the default branch, create a branch first.

## CI discipline

When the project has CI (GitHub Actions or similar), it MUST pass before merging. Typical gate, run in order:

1. **Lint** — static analysis / formatting
2. **Tests** — unit (and integration where present)
3. **Build** — only after lint + tests pass

Don't merge red. Reproduce CI failures locally before pushing fixes.

## Pre-commit hooks

When hooks exist (Husky, pre-commit, lefthook, etc.), don't bypass them (`--no-verify`) unless explicitly told to. They usually run lint + tests + commit-message validation.

## Testing

Unit tests are **expected for any new business logic**.

### What to test

- Utility/helper functions (sanitization, validation, transformations)
- State/store logic (actions, getters, mutations)
- Access control / permission logic
- Composables / hooks with non-trivial logic

### What to skip

- Template-only / purely presentational UI

### Practices

- Extract pure logic into testable functions outside framework context when possible
- Mock external dependencies (DB, network, time)
- Run the test suite before each commit to catch regressions

## Task management (`.ignore/tasks/`)

**Before coding a non-trivial feature**, follow this workflow. (`.ignore/` is gitignored — these are internal working notes, not versioned code.)

### 1. Check for existing tasks

Look in `.ignore/tasks/` for an existing plan. If a folder/file has unfinished tasks (`⬜ TODO` or `🔧 IN PROGRESS`), **resume** instead of starting over.

### 2. Create a plan if none exists

For a multi-file / multi-step feature, create `.ignore/tasks/<feature>/` with:

- **`README.md`** — objective, context, and a status table of tasks
- **`01-<task>.md`, `02-<task>.md`, …** — one task per file, numbered in execution order

For a simple one-step feature, a single `.ignore/tasks/<feature>.md` is enough.

### 3. Execute and update

- Set a task to `🔧 IN PROGRESS` before starting it
- Set it to `✅ DONE` when finished (in the task file **and** the README table)
- When **all** tasks in a folder are done, add `[DONE]` to the README title

### Task file format

```markdown
# Task N — Short title

## Status: ⬜ TODO | 🔧 IN PROGRESS | ✅ DONE

## Goal

Concise description of what must be done.

## Details

Technical spec, schema, components to create, etc.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2
```

### README table format

```markdown
| #   | File                     | Status  |
| --- | ------------------------ | ------- |
| 1   | [01-xxx.md](./01-xxx.md) | ⬜ TODO |
| 2   | [02-xxx.md](./02-xxx.md) | ✅ DONE |
```

## E2E user-flow tests with video

On request ("e2e tests with video", "test the user functions", "report in an artifact"): follow the global procedure in `~/.claude/CLAUDE.md` (section *Tests E2E vidéo des fonctions utilisateur*): inventory user journeys, one test per journey, one video per test, local/staging only, outputs in gitignored `e2e-results/`, final report published as a private artifact with each video. Project `CLAUDE.md` files define the tool and launch command.
