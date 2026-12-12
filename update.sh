#!/usr/bin/env bash
# Safe upgrade to a release tag: fetch -> verify signed images -> backup -> pre-flight on a copy ->
# migrate -> restart -> health check -> rollback on failure.
#   ./update.sh [--pull|--build] [--no-git] [--version X.Y.Z] [--skip-preflight] [--rollback-rev REV]
#   ./update.sh --rollback [--yes]
# Default: pull the signed release images (signature and revision checked before anything changes) and
# fall back to a local build with a warning. --pull refuses to build; --build skips the registry.
# GLASSHAUS_VERIFY=0 skips signature checks (local builds, forks). Log: .state/update.log.
# --rollback: return to the previously deployed release and restore the database from the pre-update backup.
# Pre-flight: the new release migrates a copy of the database and its API must become ready, all
# before the running release is touched; if it fails, nothing changes.
set -euo pipefail

main() {
  # shellcheck source=scripts/lib.sh
  source "$(dirname "$0")/scripts/lib.sh"
  cd "$ROOT_DIR"

  local args=("$@") mode=auto use_git=1 target="" rollback_rev="" preflight=1 do_rollback=0 yes=0
  while (( $# )); do
    case "$1" in
      --pull) mode=pull ;;
      --build) mode=build ;;
      --no-git) use_git=0 ;;
      --version) target="${2:?--version needs a value}"; shift ;;
      --rollback-rev) rollback_rev="${2:?--rollback-rev needs a value}"; shift ;;
      --skip-preflight) preflight=0 ;;
      --rollback) do_rollback=1 ;;
      --yes|-y) yes=1 ;;
      -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
      *) die "unknown option: $1" ;;
    esac
    shift
  done
  [[ -f "$ENV_FILE" ]] || die ".env not found; run ./setup.sh first"
  [[ -z "$target" || "$target" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "--version must look like 1.2.3"

  start_log ${args[@]+"${args[@]}"}
  if [[ "$do_rollback" == 1 ]]; then rollback_release "$yes"; return; fi

  # 1. Remember the running release's compose file: a rollback must use the previous definition.
  if [[ -z "${GLASSHAUS_ROLLBACK_COMPOSE:-}" ]]; then
    GLASSHAUS_ROLLBACK_COMPOSE="$(mktemp -t glasshaus-rollback.XXXXXX.yml)"
    if [[ -n "$rollback_rev" ]]; then
      git show "${rollback_rev}:docker-compose.yml" > "$GLASSHAUS_ROLLBACK_COMPOSE" \
        || die "cannot read docker-compose.yml at $rollback_rev"
    else
      cp docker-compose.yml "$GLASSHAUS_ROLLBACK_COMPOSE"
    fi
    export GLASSHAUS_ROLLBACK_COMPOSE
  fi
  local have_git=0
  if [[ "$use_git" == 1 && -d .git ]]; then have_git=1; fi
  if [[ -z "${GLASSHAUS_PREV_REV:-}" ]]; then
    GLASSHAUS_PREV_REV="$(git rev-parse HEAD 2>/dev/null || true)"
    export GLASSHAUS_PREV_REV
  fi
  local prev_rev="$GLASSHAUS_PREV_REV" commit=""

  # 2. Resolve the release tag, verify its images, then (and only then) move the checkout.
  progress download
  if [[ "$have_git" == 1 ]]; then
    info "Fetching releases"
    if ! git diff --quiet || ! git diff --cached --quiet; then
      die "uncommitted changes in the checkout; commit/stash or use --no-git"
    fi
    git fetch --tags --quiet origin || die "cannot reach the git remote"
    if [[ -z "$target" ]]; then
      target="$(git tag --list 'v[0-9]*.[0-9]*.[0-9]*' --sort=-v:refname | sed -n '1s/^v//p')"
      [[ -n "$target" ]] || die "no release tags found"
    fi
    commit="$(git rev-parse --verify --quiet "v${target}^{commit}")" || die "no release tag v${target}"
  else
    target="${target:-$(tr -d '[:space:]' < VERSION)}"
  fi
  local prev_version prev_sha prev_mode used_mode=build
  prev_version="$(get_env GLASSHAUS_VERSION)"
  prev_sha="$(get_env GLASSHAUS_BUILD_SHA)"
  prev_mode="$(state_get current_mode)"

  if [[ "$mode" != build ]]; then
    if [[ "${GLASSHAUS_VERIFY:-1}" == 0 ]]; then
      warn "GLASSHAUS_VERIFY=0: image signatures are NOT being checked"
      if docker pull -q "$(get_env GLASSHAUS_REGISTRY)/glasshaus:${target}" >/dev/null 2>&1; then used_mode=pull; fi
    elif verify_release_images "$target" "$commit"; then
      used_mode=pull
    elif [[ "$mode" == pull ]]; then
      die "could not verify the ${target} images; nothing was changed (use --build to build from source)"
    else
      warn "no verified ${target} images available; building from source instead"
    fi
  fi

  if [[ "$have_git" == 1 ]]; then
    local before
    before="$(git rev-parse HEAD)"
    git merge --ff-only --quiet "v${target}" || die "cannot fast-forward to v${target}; resolve the checkout by hand"
    if ! git diff --quiet "$before" HEAD -- update.sh scripts/lib.sh; then
      info "update.sh changed; continuing with the new version"
      exec "$ROOT_DIR/update.sh" ${args[@]+"${args[@]}"} --no-git --version "$target"
    fi
  fi

  ensure_secrets  # new releases may require new secrets (e.g. POSTGRES_APP_PASSWORD in 0.2.0)

  # 3. Back up before touching anything that matters.
  local backup
  progress backup
  info "Backing up database"
  compose up -d postgres >/dev/null
  wait_healthy 60 postgres || die "postgres is not healthy; aborting before any change"
  backup="$(backup_now "pre-update-${prev_version}")" || die "backup failed; aborting before any change"
  ok "backup: $backup"

  db_touched=0  # set once the new release may have migrated the database
  rollback() {
    progress rollback
    warn "update failed; rolling back to ${prev_version}"
    set_env GLASSHAUS_VERSION "$prev_version"
    set_env GLASSHAUS_BUILD_SHA "$prev_sha"
    export GLASSHAUS_COMPOSE_FILE="$GLASSHAUS_ROLLBACK_COMPOSE"
    if [[ "$db_touched" == 1 ]]; then
      restore_dump "$backup" && ok "database restored from $backup"
    else
      info "the database was not changed; no restore needed"
    fi
    compose up -d --remove-orphans
    if wait_healthy 180 api worker mcp web; then
      warn "rolled back to ${prev_version}. The source checkout is at the new revision; see the logs above."
    else
      die "rollback did not become healthy; restore manually with scripts/restore.sh $backup"
    fi
    exit 1
  }

  # 4. Build (or use the verified images), migrate (the migrate service runs first), restart, verify.
  info "Upgrading ${prev_version} -> ${target} (${used_mode})"
  set_env GLASSHAUS_VERSION "$target"
  set_env GLASSHAUS_BUILD_SHA "$(git rev-parse --short HEAD 2>/dev/null || echo dev)"
  if [[ "$used_mode" == build ]]; then compose build || rollback; fi
  ensure_backup_key  # 0.22: backups are encrypted from now on
  ensure_upgrade_dir  # 0.26: upgrades from Admin > Updates; 0.32: separate status and state folders

  if [[ "$preflight" == 1 ]]; then
    progress test
    if ! preflight_check "$backup"; then
      set_env GLASSHAUS_VERSION "$prev_version"
      set_env GLASSHAUS_BUILD_SHA "$prev_sha"
      die "pre-flight failed: ${target} did not start on a copy of your data. Nothing was changed; ${prev_version} is still running. See the output above."
    fi
    ok "pre-flight: ${target} migrated a copy of the database and started cleanly"
  fi

  progress upgrade
  info "Applying migrations and restarting"
  db_touched=1
  compose up -d --remove-orphans || { compose logs --tail 50 migrate; rollback; }
  progress health
  wait_healthy 180 api worker mcp web || { compose logs --tail 50 migrate api; rollback; }
  rm -f "$GLASSHAUS_ROLLBACK_COMPOSE"

  state_set previous_version "$prev_version" previous_revision "$prev_rev" previous_backup "$backup" \
    previous_mode "${prev_mode:-build}" current_version "$target" \
    current_revision "$(git rev-parse HEAD 2>/dev/null || true)" current_mode "$used_mode" \
    updated_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  ok "LANTIX Projex ${target} is healthy (pre-update backup: $backup)"
  info "To undo this update (data changed since the backup is lost): sudo ./update.sh --rollback"
}

# Tee everything to .state/update.log (rotated above 1 MiB); the re-exec keeps the same log.
start_log() {
  [[ "${GLASSHAUS_UPDATE_LOGGING:-0}" == 1 ]] && return 0
  local dir log size
  dir="$(state_dir)"
  mkdir -p "$dir"; chmod 0700 "$dir" 2>/dev/null || true
  log="${GLASSHAUS_UPDATE_LOG:-$dir/update.log}"
  size="$(stat -c %s "$log" 2>/dev/null || echo 0)"
  if (( size > 1048576 )); then mv -f "$log" "$log.1"; fi
  export GLASSHAUS_UPDATE_LOGGING=1
  exec > >(tee -a "$log") 2>&1
  printf '\n=== %s update.sh %s ===\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

rollback_release() {
  local yes="$1" pv prev_rev backup pm cur
  pv="$(state_get previous_version)"; prev_rev="$(state_get previous_revision)"
  backup="$(state_get previous_backup)"; pm="$(state_get previous_mode)"; cur="$(get_env GLASSHAUS_VERSION)"
  [[ -n "$pv" ]] || die "nothing to roll back to: no previous release is recorded (.state/deployed.env)"
  [[ "$pv" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$prev_rev" =~ ^[0-9a-f]{40}$ ]] || die "the recorded rollback target is invalid"
  [[ -s "$backup" ]] || die "the pre-update backup is missing or empty: ${backup:-none}"
  git rev-parse --verify --quiet "${prev_rev}^{commit}" >/dev/null || die "revision ${prev_rev:0:12} is not in this checkout"
  if ! git diff --quiet || ! git diff --cached --quiet; then die "uncommitted changes in the checkout; commit or stash first"; fi
  git merge-base --is-ancestor "$prev_rev" HEAD || die "revision ${prev_rev:0:12} is not an ancestor of the current checkout"

  info "Rollback: ${cur} -> ${pv} (${pm:-build}); database restored from $backup"
  warn "everything saved since that backup is lost"
  if [[ "$yes" != 1 ]]; then
    [[ -t 0 ]] || die "not a terminal: re-run with --yes to confirm"
    local reply
    read -r -p "Roll back to ${pv}? [y/N] " reply
    [[ "$reply" =~ ^[Yy]$ ]] || die "cancelled; nothing was changed"
  fi

  compose up -d postgres >/dev/null
  wait_healthy 60 postgres || die "postgres is not healthy; nothing was changed"
  restore_dump "$backup"
  ok "database restored"
  git reset --hard --quiet "$prev_rev"
  set_env GLASSHAUS_VERSION "$pv"
  set_env GLASSHAUS_BUILD_SHA "$(git rev-parse --short HEAD)"
  if [[ "${pm:-build}" == pull ]] && verify_release_images "$pv" "$prev_rev"; then :
  else compose build; fi
  compose up -d --remove-orphans
  wait_healthy 180 api worker mcp web || die "the rolled-back release did not become healthy; see: docker compose logs"
  state_set previous_version "" previous_revision "" previous_backup "" previous_mode "" \
    current_version "$pv" current_revision "$prev_rev" current_mode "${pm:-build}" \
    updated_at "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  ok "rolled back to ${pv}"
}

main "$@"
exit
