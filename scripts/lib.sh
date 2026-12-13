#!/usr/bin/env bash
# Shared helpers for setup.sh, update.sh and scripts/*. Source, don't execute.
# shellcheck disable=SC2034

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ROOT_DIR}/.env"
APP_SERVICES=(api worker mcp web)

if [[ -t 1 ]]; then C_INFO=$'\e[36m'; C_OK=$'\e[32m'; C_WARN=$'\e[33m'; C_ERR=$'\e[31m'; C_END=$'\e[0m'
else C_INFO=; C_OK=; C_WARN=; C_ERR=; C_END=; fi
# progress STEP: tell the upgrade helper which phase this is (download|backup|test|upgrade|health|rollback), so
# Admin > Updates can show it. Only active when the helper sets GLASSHAUS_PROGRESS_FILE; never fails the update.
progress() {
  local file="${GLASSHAUS_PROGRESS_FILE:-}" tmp
  [[ -n "$file" && -d "$(dirname "$file")" ]] || return 0
  tmp="$(mktemp "$file.XXXXXX" 2>/dev/null)" || return 0
  printf '{"id": "%s", "step": "%s", "at": "%s"}\n' "${GLASSHAUS_PROGRESS_ID:-}" "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$tmp"
  if chmod 0644 "$tmp"; then mv -f "$tmp" "$file"; else rm -f "$tmp"; fi
  return 0
}

info() { printf '%s==>%s %s\n' "$C_INFO" "$C_END" "$*"; }
ok()   { printf '%s ok%s %s\n' "$C_OK" "$C_END" "$*"; }
warn() { printf '%swarn%s %s\n' "$C_WARN" "$C_END" "$*" >&2; }
die()  { printf '%serror%s %s\n' "$C_ERR" "$C_END" "$*" >&2; exit 1; }

# Honours docker-compose.override.yml (gitignored) like plain `docker compose` does.
compose() {
  # GLASSHAUS_COMPOSE_FILE lets update.sh roll back with the previous release's compose file.
  local files=(-f "${GLASSHAUS_COMPOSE_FILE:-$ROOT_DIR/docker-compose.yml}")
  [[ -f "$ROOT_DIR/docker-compose.override.yml" ]] && files+=(-f "$ROOT_DIR/docker-compose.override.yml")
  docker compose --project-directory "$ROOT_DIR" "${files[@]}" "$@"
}

# get_env KEY -> value from .env (empty if missing)
get_env() {
  [[ -f "$ENV_FILE" ]] || return 0
  awk -F= -v k="$1" '$1 == k { sub(/^[^=]*=/, ""); v = $0 } END { print v }' "$ENV_FILE"
}

# set_env KEY VALUE -> replace or append in .env (portable; no sed -i)
set_env() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "${ENV_FILE}.XXXXXX")"
  awk -F= -v k="$key" -v v="$value" '
    $1 == k { print k "=" v; found = 1; next } { print }
    END { if (!found) print k "=" v }' "$ENV_FILE" > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" "$ENV_FILE"
}

gen_secret() {
  if command -v openssl >/dev/null 2>&1; then openssl rand -hex "${1:-32}"
  else head -c "${1:-32}" /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}

# ensure_secrets -> generate any missing secret in .env (idempotent; used by setup.sh and update.sh)
ensure_secrets() {
  local spec name
  for spec in GLASSHAUS_SECRET_KEY:48 POSTGRES_PASSWORD:24 POSTGRES_APP_PASSWORD:24 REDIS_PASSWORD:24 \
              GLASSHAUS_ADMIN_PASSWORD:12; do
    name="${spec%%:*}"
    if [[ -z "$(get_env "$name")" ]]; then
      set_env "$name" "$(gen_secret "${spec##*:}")"
      ok "generated $name"
    fi
  done
}

# wait_healthy TIMEOUT_SECONDS SERVICE... -> 0 once every service reports healthy
wait_healthy() {
  local timeout="$1"; shift
  local deadline=$((SECONDS + timeout)) svc cid status pending
  while (( SECONDS < deadline )); do
    pending=()
    for svc in "$@"; do
      cid="$(compose ps -q "$svc" 2>/dev/null)"
      status="$( [[ -n "$cid" ]] && docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null)"
      [[ "$status" == "healthy" ]] || pending+=("$svc:${status:-missing}")
    done
    (( ${#pending[@]} == 0 )) && return 0
    sleep 3
  done
  warn "not healthy after ${timeout}s: ${pending[*]}"
  return 1
}

# age_in_backup SCRIPT -> run a shell snippet in the backup image (it has age; the host needs nothing).
# stdin and stdout pass through; the key reaches the container through the environment only.
age_in_backup() {
  BACKUP_KEY="$(get_env GLASSHAUS_BACKUP_KEY)" \
    compose run --rm --no-deps -T -e BACKUP_KEY --entrypoint /bin/sh backup -c "$1"
}

# backup_image_ready -> 0 when the backup image for the running release exists (and so has age)
backup_image_ready() {
  local image
  image="$(compose config --images 2>/dev/null | grep -m 1 /glasshaus-backup:)"
  [[ -n "$image" ]] && docker image inspect "$image" >/dev/null 2>&1 \
    && compose run --rm --no-deps -T --entrypoint age backup --version >/dev/null 2>&1
}

# upgrade_dir -> the request inbox: the only folder the app (a container) can write.
upgrade_dir() {
  local dir
  dir="$(get_env GLASSHAUS_UPGRADE_FOLDER)"
  dir="${dir:-./upgrade}"
  [[ "$dir" == /* ]] || dir="$ROOT_DIR/${dir#./}"
  printf '%s\n' "$dir"
}

# upgrade_status_dir -> where the host agent writes status and logs; the app mounts it read-only.
upgrade_status_dir() {
  local dir
  dir="$(get_env GLASSHAUS_UPGRADE_STATUS_FOLDER)"
  dir="${dir:-./upgrade-status}"
  [[ "$dir" == /* ]] || dir="$ROOT_DIR/${dir#./}"
  printf '%s\n' "$dir"
}

# state_dir -> root-only rollback records and locks; never mounted into a container.
state_dir() { printf '%s\n' "$ROOT_DIR/.state"; }

# ensure_upgrade_dir -> create the three upgrade folders with their owners and modes.
ensure_upgrade_dir() {
  local inbox status state
  inbox="$(upgrade_dir)"; status="$(upgrade_status_dir)"; state="$(state_dir)"
  mkdir -p "$inbox" "$status" "$state"
  if [[ "$(id -u)" == 0 ]]; then
    chown 10001:10001 "$inbox" && chmod 0770 "$inbox"
    chown root:root "$status" "$state" && chmod 0755 "$status" && chmod 0700 "$state"
  fi
}

# --- Release verification ----------------------------------------------------------------------
# Pinned cosign image for hosts without a cosign binary (v2.6.6).
COSIGN_IMAGE="gcr.io/projectsigstore/cosign@sha256:c0a27beac000421ab241a3e6e5a26e2abf4a1b33b984303f32712903a120b9d5"
RELEASE_IMAGES=(glasshaus glasshaus-web glasshaus-backup)

# run_cosign ARGS... -> the host's cosign (or GLASSHAUS_COSIGN), else the pinned container image
run_cosign() {
  if [[ -n "${GLASSHAUS_COSIGN:-}" ]]; then "$GLASSHAUS_COSIGN" "$@"
  elif command -v cosign >/dev/null 2>&1; then cosign "$@"
  else
    local cfg="${DOCKER_CONFIG:-$HOME/.docker}"
    mkdir -p "$cfg"
    docker run --rm -e DOCKER_CONFIG=/dockercfg -v "$cfg:/dockercfg:ro" "$COSIGN_IMAGE" "$@"
  fi
}

# signer_identity_regexp -> the certificate identity a release signature must carry: this repository's
# release workflow, for a tag. The repository was renamed project-glasshaus -> projex, and releases are signed
# under the name the repository had when they were built, so both are accepted. GLASSHAUS_SIGNER_REPO pins one.
signer_identity_regexp() {
  local repo="${GLASSHAUS_SIGNER_REPO:-parabyte-ca/(project-glasshaus|projex)}"
  printf '%s\n' "^https://github.com/${repo}/\\.github/workflows/release\\.yml@refs/tags/v[0-9]+\\.[0-9]+\\.[0-9]+\$"
}

# verify_release_images VERSION [COMMIT] -> 0 when every release image for VERSION was signed by this
# repository's release workflow for a tag (and was built from COMMIT, when given).
verify_release_images() {
  local version="$1" commit="${2:-}" registry identity image digest rev name
  [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { warn "bad version: $version"; return 1; }
  registry="${GLASSHAUS_REGISTRY:-$(get_env GLASSHAUS_REGISTRY)}"; registry="${registry:-ghcr.io/parabyte-ca}"
  identity="$(signer_identity_regexp)"
  for name in "${RELEASE_IMAGES[@]}"; do
    image="${registry}/${name}:${version}"
    docker pull -q "$image" >/dev/null 2>&1 || { warn "cannot pull $image"; return 1; }
    digest="$(docker image inspect -f '{{range .RepoDigests}}{{println .}}{{end}}' "$image" 2>/dev/null \
      | grep -m 1 "^${registry}/${name}@sha256:")" || { warn "no registry digest for $image"; return 1; }
    run_cosign verify "$digest" --certificate-identity-regexp "$identity" \
      --certificate-oidc-issuer https://token.actions.githubusercontent.com >/dev/null 2>&1 \
      || { warn "signature check FAILED for $image"; return 1; }
    if [[ -n "$commit" ]]; then
      rev="$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image" 2>/dev/null)"
      [[ -n "$rev" && "$rev" == "$commit" ]] \
        || { warn "$image was built from ${rev:-an unknown revision}, not the tag commit ${commit:0:12}"; return 1; }
    fi
    ok "verified $name:$version"
  done
}

# --- Deployment state (.state/deployed.env: key=value, parsed, never sourced) -------------------
state_get() {  # state_get KEY -> value
  local f; f="$(state_dir)/deployed.env"
  [[ -f "$f" ]] || return 0
  awk -F= -v k="$1" '$1 == k { sub(/^[^=]*=/, ""); v = $0 } END { print v }' "$f"
}

state_set() {  # state_set KEY VALUE [KEY VALUE]...
  local dir f tmp key
  dir="$(state_dir)"; f="$dir/deployed.env"
  mkdir -p "$dir"; chmod 0700 "$dir" 2>/dev/null || true
  tmp="$(mktemp "$f.XXXXXX")"
  if [[ -f "$f" ]]; then cp "$f" "$tmp"; fi
  while (( $# )); do
    key="$1"
    [[ "$key" =~ ^[a-z_]+$ ]] || die "bad state key: $key"
    awk -F= -v k="$key" -v v="$2" '$1 == k { print k "=" v; found = 1; next } { print } END { if (!found) print k "=" v }' \
      "$tmp" > "$tmp.n" && mv "$tmp.n" "$tmp"
    shift 2
  done
  chmod 0600 "$tmp"; mv "$tmp" "$f"
}

ensure_backup_key() {
  [[ -n "$(get_env GLASSHAUS_BACKUP_KEY)" ]] && return 0
  local key
  key="$(compose run --rm --no-deps -T --entrypoint age-keygen backup 2>/dev/null | grep '^AGE-SECRET-KEY-')" \
    || { warn "could not generate a backup key; backups stay unencrypted"; return 0; }
  set_env GLASSHAUS_BACKUP_KEY "$key"
  ok "generated GLASSHAUS_BACKUP_KEY: backups are now encrypted"
  warn "copy GLASSHAUS_BACKUP_KEY from .env to a password manager; encrypted backups cannot be restored without it"
}

# write_checksum FILE -> FILE.sha256 next to it (sha256sum -c format)
write_checksum() {
  command -v sha256sum >/dev/null 2>&1 || return 0
  (cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256")
}

# dump_stream FILE -> the pg_dump on stdout: checksum checked, decrypted when it is a .age file
dump_stream() {
  local dump="$1"
  [[ -s "$dump" ]] || die "backup not found or empty: $dump"
  if [[ -f "$dump.sha256" ]] && command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "$dump")" && sha256sum -c --status "$(basename "$dump").sha256") \
      || die "checksum mismatch: $dump is damaged"
  fi
  case "$dump" in
    *.age)
      [[ -n "$(get_env GLASSHAUS_BACKUP_KEY)" ]] || die "$dump is encrypted: set GLASSHAUS_BACKUP_KEY in .env"
      # shellcheck disable=SC2016  # expanded inside the backup container
      age_in_backup 'k="$(mktemp)"; printf "%s\n" "$BACKUP_KEY" > "$k"; age -d -i "$k"; rc=$?; rm -f "$k"; exit $rc' \
        < "$dump" ;;
    *) cat "$dump" ;;
  esac
}

# backup_now LABEL -> path of a custom-format pg_dump in the backup dir (encrypted .dump.age when a
# backup key is set and the backup image is available), with a .sha256 next to it
backup_now() {
  local dir label="$1" ts out
  dir="$(get_env GLASSHAUS_BACKUP_DIR)"; dir="${dir:-./backups}"
  [[ "$dir" = /* ]] || dir="$ROOT_DIR/${dir#./}"
  mkdir -p "$dir"
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  out="$dir/glasshaus-${label}-${ts}.dump"
  if [[ -n "$(get_env GLASSHAUS_BACKUP_KEY)" ]] && backup_image_ready; then
    out="$out.age"
    # shellcheck disable=SC2016  # expanded inside the backup container
    (set -o pipefail; umask 077 \
      && compose exec -T postgres pg_dump -U glasshaus -d glasshaus --format=custom --no-owner \
      | age_in_backup 'age -r "$(printf "%s\n" "$BACKUP_KEY" | age-keygen -y)"' > "$out.partial") \
      || { rm -f "$out.partial"; return 1; }
  else
    (umask 077 && compose exec -T postgres pg_dump -U glasshaus -d glasshaus --format=custom --no-owner \
      > "$out.partial") || { rm -f "$out.partial"; return 1; }
  fi
  [[ -s "$out.partial" ]] || { rm -f "$out.partial"; return 1; }
  mv "$out.partial" "$out"
  write_checksum "$out"
  printf '%s\n' "$out"
}

# restore_dump FILE -> replace database contents with a dump (app services are stopped first)
restore_dump() {
  local dump="$1"
  [[ -s "$dump" ]] || die "backup not found or empty: $dump"
  dump_stream "$dump" > /dev/null || die "cannot read $dump"  # checksum and key, before anything stops
  compose stop "${APP_SERVICES[@]}" >/dev/null 2>&1 || true
  compose exec -T postgres psql -U glasshaus -d postgres -v ON_ERROR_STOP=1 -q \
    -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'glasshaus' AND pid <> pg_backend_pid();" \
    -c "DROP DATABASE IF EXISTS glasshaus;" -c "CREATE DATABASE glasshaus OWNER glasshaus;" >/dev/null
  dump_stream "$dump" | compose exec -T postgres pg_restore -U glasshaus -d glasshaus --no-owner --exit-on-error
}

# preflight_check DUMP -> 0 when the release in .env migrates a copy of DUMP and its API becomes ready.
# Uses a scratch database and Redis database 15; the running services are not touched.
preflight_check() {
  local dump="$1" db=glasshaus_preflight name="glasshaus-preflight-$$" deadline status="" rc=1
  local owner app redis
  owner="postgresql+asyncpg://glasshaus:$(get_env POSTGRES_PASSWORD)@postgres:5432/${db}"
  app="postgresql+asyncpg://glasshaus_app:$(get_env POSTGRES_APP_PASSWORD)@postgres:5432/${db}"
  redis="redis://:$(get_env REDIS_PASSWORD)@redis:6379/15"
  info "Pre-flight: trying the new release on a copy of the database"
  _pf_cleanup() {
    docker rm -f "$name" >/dev/null 2>&1 || true
    compose exec -T postgres dropdb -U glasshaus --if-exists "$db" >/dev/null 2>&1 || true
  }
  _pf_cleanup
  # Values reach the containers through the environment (-e NAME), never on the command line.
  if compose exec -T postgres createdb -U glasshaus "$db" \
    && dump_stream "$dump" | compose exec -T postgres pg_restore -U glasshaus -d "$db" --no-owner --exit-on-error \
    && GLASSHAUS_DATABASE_URL="$app" GLASSHAUS_MIGRATION_DATABASE_URL="$owner" \
       compose run --rm --no-deps -T -e GLASSHAUS_DATABASE_URL -e GLASSHAUS_MIGRATION_DATABASE_URL \
         migrate glasshaus migrate; then
    GLASSHAUS_DATABASE_URL="$app" GLASSHAUS_REDIS_URL="$redis" \
      compose run -d --no-deps --name "$name" -e GLASSHAUS_DATABASE_URL -e GLASSHAUS_REDIS_URL api >/dev/null || true
    # Ask the API itself: Docker's health status can read "unhealthy" while a slow host is still
    # starting the worker processes. Give up early only if the container stops.
    deadline=$((SECONDS + ${GLASSHAUS_PREFLIGHT_TIMEOUT:-240}))
    while (( SECONDS < deadline )); do
      status="$(docker inspect -f '{{.State.Status}}' "$name" 2>/dev/null)"
      [[ "$status" == "exited" || "$status" == "dead" || -z "$status" ]] && break
      if docker exec "$name" python -c \
        "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/readyz', timeout=5).status == 200 else 1)" \
        >/dev/null 2>&1; then
        rc=0; break
      fi
      sleep 3
    done
    if (( rc != 0 )); then
      warn "the new API did not become ready on the copy within ${GLASSHAUS_PREFLIGHT_TIMEOUT:-240}s (state: ${status:-missing})"
      docker logs --tail 40 "$name" >&2 2>&1 || true
    fi
  else
    warn "the new release could not migrate a copy of the database"
  fi
  _pf_cleanup
  return "$rc"
}
