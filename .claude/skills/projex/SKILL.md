---
name: projex
description: LANTIX Projex (repo parabyte-ca/project-glasshaus until renamed) project context: stack, ports, layout, how it deploys and upgrades, UI structure, and the rules to follow. Use when working in this repo on code, docs, upgrades, CI or releases.
---

# LANTIX Projex

Self-hosted project management with AI and MCP. Formerly Project Glasshaus: identifiers (`glasshaus` command, `GLASSHAUS_*` settings, image names, DB, `X-Glasshaus-*` headers) are unchanged until a later release with a compatibility fallback. Follow `dev-sop` for versioning, README and release conventions; use the `release` skill to cut a release.

## Where things are

| Item | Value |
| --- | --- |
| Repo | `parabyte-ca/project-glasshaus` (PRs to `main`) |
| Images | `ghcr.io/parabyte-ca/glasshaus`, `glasshaus-web`, `glasshaus-backup`, signed with cosign (keyless) |
| Ports | web **8470**, API **8471** (host only by default), MCP **8472** |
| Stack | FastAPI + SQLAlchemy async, Postgres 16 with RLS, Redis 7, arq worker; React + Vite + TanStack Query + Tailwind v4; MCP server; Docker Compose; Playwright e2e |
| Host | TrueNAS (home) and a Linux host at the company (no Cloudflare: internal CA, Caddy CA or Let's Encrypt DNS challenge) |

## Deploy and upgrade

- `sudo ./setup.sh` (first run), `sudo ./update.sh [--version X.Y.Z] [--pull|--build]`, `sudo ./update.sh --rollback`.
- `update.sh` verifies the Sigstore signature and revision of the release images before checking out the tag; log in `.state/update.log`, rollback record in `.state/deployed.env`.
- In-app upgrades use `scripts/upgrade-agent.sh` (`--install`, `--status`): a TrueNAS cron job via `midclt`, else cron.d, else a systemd timer. Three folders: `upgrade/` (the app writes requests), `upgrade-status/` (agent writes, app reads), `.state/` (root only). The agent treats the inbox as hostile.
- App-started upgrades default to `--pull` (GitHub's signed images; stop with nothing changed if unverifiable). Building on the server is opt-in (`GLASSHAUS_UPGRADE_ARGS=--build`) and shows a "Built on this server" badge. `setup.sh` and a manual `update.sh` still fall back to a local build with a warning.
- The update screen (Admin, Updates, plus a slim strip on every page for owners and admins) shows phases, a timer and an estimate from `progress.json`, `status.json` and `history.jsonl` in `upgrade-status/`. After upgrading across a helper change, re-run `sudo ./scripts/upgrade-agent.sh --install`.
- Cosign verification pins the signer identity to this repository's slug (`scripts/lib.sh`, `GLASSHAUS_SIGNER_REPO`). Renaming the GitHub repo changes the identity of every later release; see the rename plan before doing it.
- Merging to `main` with a new `VERSION` is the release (CI tags, publishes, signs, creates the GitHub Release).

## Frontend layout

- Phones: a bottom tab bar (`BottomNav.tsx`: Home, My tasks, Time, Dashboards, More); More opens the left drawer (the `<nav id="main-nav">` in `Layout.tsx`). Tailwind v4 slides with `translate`, so transitions use `transition-[translate,visibility]`, not `transform`.
- Header: the Appearance menu (`AppearanceMenu.tsx`, shared controls in `AppearanceControls.tsx`) holds mode (light, dark, system) and seven palettes; Account, Appearance has the same controls. Saved in the browser (`glasshaus.theme`, `glasshaus.palette`). Palettes live in `index.css` (`:root[data-palette='x']`), `lib/theme.ts` and `public/theme-init.js`; keep the three in step.
- Accessible names must contain the visible text (axe `label-content-name-mismatch`): write `aria-label="See tasks: Name"`, not "Name tasks".

## Rules

- Canadian English; no em dashes in copy (an empty-cell placeholder "—" in the UI is fine).
- Run `npm run format:check` (prettier), eslint, tsc, vitest, ruff, ruff format, mypy and `scripts/check-version.sh` before pushing; shellcheck for scripts.
- Check UI changes at desktop and 390 px.
- Never write credentials into answers, files or commits. The admin password lives in `.env` only.
- Do not weaken CI security gates (the orjson `--ignore-vuln` entries in `ci.yml` are temporary; drop them when a fixed release exists).
- GitHub access is `gh api` REST only.

## Open items

Per-account theme saving, per-element colours, repository rename to `projex` and identifier rename (phase 2), dashboard templates, `docs/project-types-and-lob.md` questions, HTTPS for internal installs (roadmap 35).
