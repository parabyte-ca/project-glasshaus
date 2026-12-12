#!/usr/bin/env bash
# Host helper for upgrades started in Admin > Updates. The app (in containers) can't run update.sh, so
# it leaves a request in the upgrade inbox; this script, run every few minutes as root, picks it up, runs
# update.sh --version X.Y.Z (verify, backup, pre-flight, migrate, health check, rollback on failure) and
# writes progress and the log to the status folder, which the app can read but not write.
#
# Everything the app can write (upgrade/) is treated as hostile: strict validation, no links, no downgrades.
#   upgrade/          request inbox (app writes request.json only)
#   upgrade-status/   agent.json, status.json, upgrade.log, history.jsonl, agent.log (read-only in the app)
#   .state/           root-only lock and rollback records (never mounted)
#
#   scripts/upgrade-agent.sh              check for a request (what the schedule runs)
#   scripts/upgrade-agent.sh --install    run it every 15 minutes: a TrueNAS cron job (midclt), else
#                                         /etc/cron.d, else a systemd timer, else print what to schedule
#   scripts/upgrade-agent.sh --print      only print what to schedule
#   scripts/upgrade-agent.sh --uninstall  remove the schedule
#   scripts/upgrade-agent.sh --status     show the helper's state and the last upgrade
#   --every N                             minutes between runs (1, 2, 3, 4, 5, 6, 10, 12, 15, 20 or 30; default
#                                         15). An upgrade you start in the app begins within that time.
#
# Extra update.sh options for app-started upgrades: GLASSHAUS_UPGRADE_ARGS in .env (only --pull, --build
# and --skip-preflight are accepted). Unless it says --build, upgrades use --pull: they take the signed
# images built by GitHub and stop, changing nothing, if those can't be verified. They never build on the server
# by surprise.
set -euo pipefail
# shellcheck source=scripts/lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"
cd "$ROOT_DIR"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

CRON_FILE=/etc/cron.d/glasshaus-upgrade
UNIT_DIR=/etc/systemd/system
UNIT=glasshaus-upgrade
JOB_DESC="LANTIX Projex upgrade helper"
EVERY=""  # minutes between runs; --install defaults to 15, a bare run (older cron lines) to 1

cron_spec() { if (( EVERY == 1 )); then printf '*'; else printf '*/%s' "$EVERY"; fi; }

is_truenas() { command -v midclt >/dev/null 2>&1 && midclt call system.version >/dev/null 2>&1; }

# truenas_job_id -> the id of our cron job, empty if none
truenas_job_id() {
  midclt call cronjob.query "[[\"description\",\"=\",\"$JOB_DESC\"]]" '{"select":["id"]}' 2>/dev/null \
    | sed -n 's/.*"id"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' | head -1
}

truenas_install() {  # truenas_install SCRIPT_PATH
  local self="$1" id payload
  [[ "$self" =~ ^/[A-Za-z0-9._/-]+$ ]] || die "unsafe script path for a cron job: $self"
  payload="{\"user\":\"root\",\"command\":\"$self --every $EVERY\",\"description\":\"$JOB_DESC\",\"enabled\":true,\"stdout\":true,\"stderr\":true,\"schedule\":{\"minute\":\"$(cron_spec)\",\"hour\":\"*\",\"dom\":\"*\",\"month\":\"*\",\"dow\":\"*\"}}"
  id="$(truenas_job_id)"
  if [[ -n "$id" ]]; then midclt call cronjob.update "$id" "$payload" >/dev/null
  else midclt call cronjob.create "$payload" >/dev/null; fi
  # TrueNAS manages the schedule now; drop the older scheduler entries.
  rm -f "$CRON_FILE"
  remove_systemd_timer
  ok "TrueNAS cron job \"$JOB_DESC\" set (every $EVERY minute(s))"
}

remove_systemd_timer() {
  if [[ -f "$UNIT_DIR/$UNIT.timer" ]]; then
    systemctl disable --now "$UNIT.timer" >/dev/null 2>&1 || true
    rm -f "$UNIT_DIR/$UNIT.timer" "$UNIT_DIR/$UNIT.service"
    systemctl daemon-reload 2>/dev/null || true
  fi
}

print_schedule() {
  info "Schedule this command to run every $EVERY minute(s) as root:"
  printf '    %s --every %s\n' "$1" "$EVERY"
  printf '  cron line:  %s * * * * root %s --every %s >/dev/null 2>&1\n' "$(cron_spec)" "$1" "$EVERY"
}

install_schedule() {
  local self mode="$1"
  EVERY="${EVERY:-15}"
  self="$(readlink -f "$0")"
  ensure_upgrade_dir
  if [[ "$mode" == print ]]; then
    print_schedule "$self"
  elif is_truenas; then
    truenas_install "$self"
  elif [[ -d /etc/cron.d && -w /etc/cron.d ]] && { command -v cron || command -v crond; } >/dev/null 2>&1; then
    printf '# LANTIX Projex upgrade helper (see %s)\n%s * * * * root %s --every %s >/dev/null 2>&1\n' \
      "$self" "$(cron_spec)" "$self" "$EVERY" > "$CRON_FILE"
    chmod 0644 "$CRON_FILE"
    ok "installed $CRON_FILE (every $EVERY minute(s))"
  elif [[ -d /run/systemd/system && -w "$UNIT_DIR" ]] && command -v systemctl >/dev/null; then
    printf '[Unit]\nDescription=%s\n\n[Service]\nType=oneshot\nExecStart=%s --every %s\n' \
      "$JOB_DESC" "$self" "$EVERY" > "$UNIT_DIR/$UNIT.service"
    printf '[Unit]\nDescription=Run the %s every %s minute(s)\n\n[Timer]\nOnCalendar=*:0/%s\nAccuracySec=5s\n\n[Install]\nWantedBy=timers.target\n' \
      "$JOB_DESC" "$EVERY" "$EVERY" > "$UNIT_DIR/$UNIT.timer"
    systemctl daemon-reload
    systemctl enable --now "$UNIT.timer" >/dev/null
    ok "installed the $UNIT.timer systemd timer (every $EVERY minute(s))"
  else
    warn "no TrueNAS, cron (/etc/cron.d) or systemd found, or not running as root"
    print_schedule "$self"
  fi
  "$self"  # check in now
}

uninstall_schedule() {
  local removed=0 id
  if [[ -f "$CRON_FILE" ]]; then rm -f "$CRON_FILE"; removed=1; fi
  if [[ -f "$UNIT_DIR/$UNIT.timer" ]]; then remove_systemd_timer; removed=1; fi
  if is_truenas; then
    id="$(truenas_job_id)"
    if [[ -n "$id" ]]; then midclt call cronjob.delete "$id" >/dev/null; removed=1; fi
  fi
  if [[ "$removed" == 1 ]]; then ok "removed the upgrade helper schedule"; else info "no schedule installed here"; fi
}

# On TrueNAS, /etc/cron.d is wiped by OS upgrades: move an older cron.d entry into a TrueNAS cron job.
migrate_legacy_cron() {
  [[ -f "$CRON_FILE" ]] && is_truenas || return 0
  [[ -n "$(truenas_job_id)" ]] && { rm -f "$CRON_FILE"; return 0; }
  local line every self
  line="$(grep -m 1 -- '--every' "$CRON_FILE" 2>/dev/null || true)"
  every="$(printf '%s' "$line" | sed -n 's/.*--every[[:space:]]\{1,\}\([0-9]\{1,2\}\).*/\1/p')"
  [[ "$every" =~ ^(1|2|3|4|5|6|10|12|15|20|30)$ ]] || every=15
  EVERY="$every"
  self="$(readlink -f "$0")"
  if truenas_install "$self" >/dev/null 2>&1; then log_agent "moved the cron.d entry to a TrueNAS cron job (every $EVERY minute(s))"
  else log_agent "could not move the cron.d entry to a TrueNAS cron job; left in place"; fi
}

log_agent() {  # log_agent MESSAGE -> one line in agent.log (trimmed to 500 lines)
  local f="$STATUS/agent.log"
  [[ -L "$f" ]] && rm -f "$f"
  printf '%s %s\n' "$(now)" "$1" >> "$f"
  if (( $(wc -l < "$f") > 500 )); then tail -n 300 "$f" > "$f.tmp" && mv -f "$f.tmp" "$f"; fi
  chmod 0644 "$f"
}

write_json() {  # write_json FILE key value ... (values are already safe: validated or ours)
  local file="$1" tmp out="{" sep=""
  shift
  while (( $# )); do
    out+="$sep\"$1\": \"$2\""
    sep=", "
    shift 2
  done
  tmp="$(mktemp "$file.XXXXXX")"
  printf '%s}\n' "$out" > "$tmp"
  chmod 0644 "$tmp"
  mv -f "$tmp" "$file"
}

# read_request FILE -> prints "id version requested_by" when FILE is a request exactly as the app writes it.
# The whole file must be one line of the expected JSON; anything else is rejected, never interpreted.
read_request() {
  local file="$1" body re
  [[ -f "$file" && ! -L "$file" ]] || return 1
  (( $(stat -c %s "$file") <= 2048 )) || return 1
  IFS= read -r body < "$file" || [[ -n "$body" ]] || return 1
  [[ "$(wc -l < "$file")" -le 1 ]] || return 1
  re='^\{"id": "([0-9a-f-]{36})", "version": "([0-9]+\.[0-9]+\.[0-9]+)", "requested_by": (null|"([^"\\]|\\u[0-9a-f]{4}){0,320}"), "requested_at": "[0-9T:.Z+-]{10,40}"\}$'
  [[ "$body" =~ $re ]] || return 1
  local by="${BASH_REMATCH[3]}"
  by="${by#\"}"; by="${by%\"}"; [[ "$by" == null ]] && by=""
  by="$(printf '%s' "$by" | tr -cd 'A-Za-z0-9._%+@-')"
  printf '%s\t%s\t%s\n' "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}" "$by"
}

show_status() {
  if [[ -f "$STATUS/agent.json" ]]; then info "helper:"; cat "$STATUS/agent.json"; else info "the helper has not run yet"; fi
  if [[ -f "$STATUS/status.json" ]]; then info "last upgrade:"; cat "$STATUS/status.json"; fi
  if is_truenas; then
    local id; id="$(truenas_job_id)"
    info "TrueNAS cron job: ${id:+id $id}${id:-none}"
  fi
}

main() {
  local action=run
  while (( $# )); do
    case "$1" in
      --install) action=install ;;
      --print) action=print ;;
      --uninstall) action=uninstall ;;
      --status) action=status ;;
      --every)
        EVERY="${2:-}"
        [[ "$EVERY" =~ ^(1|2|3|4|5|6|10|12|15|20|30)$ ]] || die "--every must be 1, 2, 3, 4, 5, 6, 10, 12, 15, 20 or 30 (minutes)"
        shift ;;
      *) die "unknown option: $1 (use --install, --print, --uninstall, --status or --every N)" ;;
    esac
    shift
  done
  STATUS="$(upgrade_status_dir)"
  case "$action" in
    install | print) install_schedule "$action"; return ;;
    uninstall) uninstall_schedule; return ;;
    status) show_status; return ;;
  esac
  EVERY="${EVERY:-1}"
  [[ "$(id -u)" == 0 ]] || die "run as root (update.sh needs Docker)"
  [[ -f "$ENV_FILE" ]] || die ".env not found; run ./setup.sh first"
  local inbox state
  inbox="$(upgrade_dir)"; state="$(state_dir)"
  ensure_upgrade_dir
  # The lock lives where the app cannot reach; an upgrade already running means exit quietly.
  exec 9>"$state/agent.lock"
  flock -n 9 || exit 0
  migrate_legacy_cron
  write_json "$STATUS/agent.json" last_seen "$(now)" helper "1" every_minutes "$EVERY"

  [[ -e "$inbox/request.json" || -L "$inbox/request.json" ]] || return 0
  local parsed id version by
  parsed="$(read_request "$inbox/request.json")" || parsed=""
  rm -f "$inbox/request.json"  # consumed either way; a link is removed without being followed
  if [[ -z "$parsed" ]]; then
    log_agent "ignored an upgrade request that was malformed, oversized or a link"
    return 0
  fi
  IFS=$'\t' read -r id version by <<< "$parsed"

  local args=() arg from started raw=()
  from="$(get_env GLASSHAUS_VERSION)"
  if [[ "$from" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$(printf '%s\n%s\n' "$from" "$version" | sort -V | tail -1)" == "$from" ]]; then
    write_json "$STATUS/status.json" id "$id" state failed from_version "$from" to_version "$version" \
      requested_by "$by" started_at "$(now)" finished_at "$(now)" \
      message "Refused: $version is not newer than the running $from. Use ./update.sh --rollback on the host to go back."
    log_agent "refused request $id: $version is not newer than $from"
    return 0
  fi
  read -ra raw <<< "$(get_env GLASSHAUS_UPGRADE_ARGS)"  # no glob expansion of what is in .env
  for arg in ${raw[@]+"${raw[@]}"}; do
    case "$arg" in --pull|--build|--skip-preflight) args+=("$arg") ;; *) log_agent "ignoring GLASSHAUS_UPGRADE_ARGS option $arg" ;; esac
  done
  local has_mode=0
  for arg in ${args[@]+"${args[@]}"}; do [[ "$arg" == --pull || "$arg" == --build ]] && has_mode=1; done
  (( has_mode )) || args+=(--pull)
  started="$(now)"
  write_json "$STATUS/status.json" id "$id" state running from_version "$from" to_version "$version" \
    requested_by "$by" started_at "$started"
  log_agent "upgrading $from -> $version (request $id)"
  rm -f "$STATUS/upgrade.log"
  (set -o noclobber; : > "$STATUS/upgrade.log") || die "cannot create $STATUS/upgrade.log"
  chmod 0644 "$STATUS/upgrade.log"
  local result=failed message to="$version" t0 seconds laststep mode=
  t0="$(date +%s)"
  rm -f "$STATUS/progress.json"
  export GLASSHAUS_PROGRESS_FILE="$STATUS/progress.json" GLASSHAUS_PROGRESS_ID="$id"
  if "$ROOT_DIR/update.sh" --version "$version" ${args[@]+"${args[@]}"} >> "$STATUS/upgrade.log" 2>&1; then
    result=succeeded
    message="Upgraded to $(get_env GLASSHAUS_VERSION)."
    mode="$(state_get current_mode)"  # pull = GitHub's signed images, build = built on this server
    [[ "$mode" == pull || "$mode" == build ]] || mode=""
  else
    message="The upgrade stopped; $(get_env GLASSHAUS_VERSION) is running. See the log."
  fi
  seconds=$(( $(date +%s) - t0 ))
  laststep="$(sed -n 's/.*"step": "\([a-z]*\)".*/\1/p' "$STATUS/progress.json" 2>/dev/null | head -n 1)"
  unset GLASSHAUS_PROGRESS_FILE GLASSHAUS_PROGRESS_ID
  rm -f "$STATUS/progress.json"
  write_json "$STATUS/status.json" id "$id" state "$result" from_version "$from" to_version "$to" \
    requested_by "$by" started_at "$started" finished_at "$(now)" step "$laststep" mode "$mode" message "$message"
  printf '{"id": "%s", "state": "%s", "from": "%s", "to": "%s", "at": "%s", "seconds": %s, "mode": "%s"}\n' \
    "$id" "$result" "$from" "$version" "$(now)" "$seconds" "$mode" >> "$STATUS/history.jsonl"
  tail -n 50 "$STATUS/history.jsonl" > "$STATUS/history.jsonl.tmp" && mv -f "$STATUS/history.jsonl.tmp" "$STATUS/history.jsonl"
  chmod 0644 "$STATUS/history.jsonl"
  log_agent "upgrade $id $result"
  write_json "$STATUS/agent.json" last_seen "$(now)" helper "1" every_minutes "$EVERY"
}

main "$@"
