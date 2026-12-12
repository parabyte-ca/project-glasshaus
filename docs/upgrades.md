# Upgrades

## New releases

Once a day the worker asks GitHub for the latest release of this project (the repository in
`GLASSHAUS_SOURCE_URL`). Only the version number and release notes come back; nothing about your server
is sent. When a release is newer than the one running, owners and admins get one notification, and
**Admin → Updates** shows what's new. **Check now** asks again (at most once a minute). Turn the daily
check off with `GLASSHAUS_UPDATE_CHECK=false`.

Updates are server-wide, so the page is only shown when the server hosts a single organization.

## Upgrading from the terminal

```bash
sudo ./update.sh                    # the latest release
sudo ./update.sh --version 0.32.0   # a specific release
sudo ./update.sh --rollback         # undo the last update
```

`update.sh` upgrades to a **release tag**, not whatever is on `main`:

1. It fetches the tags and finds the tag's commit.
2. It pulls the release images and checks their **Sigstore signature** (they must have been signed by this
   repository's release workflow for a tag) and that each image was built from the tag's commit. Nothing on
   your server changes until this passes. If it fails, it builds from source instead with a warning; `--pull`
   stops instead, and `--build` skips the registry. `GLASSHAUS_VERIFY=0` skips the check.
3. It checks out the tag, backs up the database, tries the release on a copy of the data, then upgrades and
   waits for every service to be healthy. If anything fails it goes back to the running version.

Signature checks use `cosign` when it is installed, otherwise a pinned cosign container image, so a host
needs nothing extra. Output is kept in `.state/update.log`.

### Rolling back

`sudo ./update.sh --rollback` returns to the release before the last update: it checks out that revision,
restores the **pre-update database backup** and restarts. Anything saved since the update is lost, so it asks
you to confirm (`--yes` skips the question). It works once per update; the record is in `.state/deployed.env`.

See [Update](../README.md#update).

## Upgrading from the app

The app runs in containers and can't run `update.sh` itself. A small helper on the server does it for
you:

1. Set it up once, in the LANTIX Projex folder on the server:

   ```bash
   sudo ./scripts/upgrade-agent.sh --install
   ```

   It runs the helper every 15 minutes as root (`--install --every 5` for a shorter wait). On **TrueNAS** it
   creates a cron job named "LANTIX Projex upgrade helper" with `midclt` (visible under System → Advanced →
   Cron Jobs, and it survives OS updates); an older `/etc/cron.d/glasshaus-upgrade` entry is moved there
   automatically the next time the helper runs. Elsewhere, with cron installed it adds
   `/etc/cron.d/glasshaus-upgrade`; otherwise, on systemd, it adds a `glasshaus-upgrade.timer`. With none of
   these it prints the command to schedule (`--print` does that on request).
   To remove it: `sudo ./scripts/upgrade-agent.sh --uninstall`. To see what it is doing: `--status`.
2. **Admin → Updates** shows "helper connected" after its first check-in (the install runs one straight away).
3. When a new release is out, an owner presses **Upgrade to x.y.z** and confirms. At its next check (up to 15 minutes) the
   helper runs `update.sh --version x.y.z` (verify, backup, check on a copy, upgrade, health check, roll back on
   failure). The page shows a progress bar and the step it is on (download and verify, back up, try on a copy,
   upgrade, health check) with a timer and how long upgrades usually take here, plus the log. Owners and admins
   also see a slim progress strip on every page. LANTIX Projex is unavailable for about a minute while it
   restarts. Reload the page when it says the upgrade is done.

   `update.sh` reports each step through `GLASSHAUS_PROGRESS_FILE`, which only the helper sets, so running it
   by hand is unchanged. Past upgrades and their durations are kept in `upgrade-status/history.jsonl`.

### How it is kept safe

The helper runs as root, so it treats everything the app can write as hostile.

- Only **owners**, signed in to the web app, can start an upgrade (not API tokens), and only to the latest
  release. Each request is recorded in the audit log (`system.upgrade_requested`).
- There are three folders. The app writes only to the **inbox** (`GLASSHAUS_UPGRADE_FOLDER`, `./upgrade`;
  uid 10001, mode 770). The helper writes status and logs to **`upgrade-status/`**
  (`GLASSHAUS_UPGRADE_STATUS_FOLDER`), which the app mounts read-only. Locks and rollback records live in
  **`.state/`** (root only, mode 700), which is never mounted. The app never gets Docker or root access.
- The helper accepts one request file, at most 2 KiB, that matches exactly the line the app writes. A link,
  an oversized or malformed file is deleted and logged, never followed or interpreted.
- It refuses a version that is not newer than the one running, and runs `update.sh --version x.y.z`, which
  verifies the release before checking it out.
- One upgrade runs at a time. The helper checks in every 15 minutes (it is shown as connected for a little over two intervals); if it stops, the page says so and the
  button is hidden.
- Upgrades started in the app use the signed images GitHub built (`--pull`). If they can't be verified
  (registry down, release still publishing), the upgrade stops with nothing changed and says so; try again later.
  Nothing is built on the server unless you ask: put `--build` in `GLASSHAUS_UPGRADE_ARGS`, or run
  `./update.sh --build` by hand. A release installed that way is marked "Built on this server" on the page.
- Extra `update.sh` options for app-started upgrades go in `.env` as `GLASSHAUS_UPGRADE_ARGS` (only
  `--pull`, `--build` and `--skip-preflight` are accepted).

### Files

| File | Folder | Written by | Content |
| --- | --- | --- | --- |
| `request.json` | `upgrade/` | the app | An owner's request (id, version, who, when); removed when the helper reads it. |
| `agent.json` | `upgrade-status/` | the helper | When it last checked in. |
| `status.json` | `upgrade-status/` | the helper | The running or last upgrade: state, versions, times, message. |
| `upgrade.log` | `upgrade-status/` | the helper | `update.sh` output (owners see the end of it on the page). |
| `history.jsonl` | `upgrade-status/` | the helper | The last 50 app-started upgrades. |
| `agent.log` | `upgrade-status/` | the helper | What the helper did, including ignored requests. |
| `deployed.env`, `update.log` | `.state/` | `update.sh` | The previous release and its backup (for `--rollback`), and the update log. |

An install from before 0.32 keeps working: until the helper has written to `upgrade-status/`, the app reads
the old single folder. The first upgrade to 0.32 runs the old `update.sh`, so it isn't signature-checked;
every upgrade after it is.

To stop app-started upgrades, run `sudo ./scripts/upgrade-agent.sh --uninstall`.
