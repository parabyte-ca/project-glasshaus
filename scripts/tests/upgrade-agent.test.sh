#!/usr/bin/env bash
# Tests for scripts/upgrade-agent.sh against a stub update.sh in a scratch copy. Needs root (the agent
# does): sudo scripts/tests/upgrade-agent.test.sh
# shellcheck disable=SC2016  # the check expressions are evaluated later, on purpose
set -uo pipefail
SRC="$(cd "$(dirname "$0")/../.." && pwd)"
[[ "$(id -u)" == 0 ]] || { echo "run as root"; exit 2; }

T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/scripts"
cp "$SRC/scripts/lib.sh" "$SRC/scripts/upgrade-agent.sh" "$T/scripts/"
printf 'GLASSHAUS_VERSION=0.31.0\nGLASSHAUS_UPGRADE_ARGS=\n' > "$T/.env"
cat > "$T/update.sh" <<'STUB'
#!/usr/bin/env bash
echo "$*" >> "$(dirname "$0")/calls.log"
echo "stub update running"
# shellcheck source=/dev/null
source "$(dirname "$0")/scripts/lib.sh"
progress "not a step; still written, the app ignores it"
progress backup
cp "$GLASSHAUS_PROGRESS_FILE" "$(dirname "$0")/progress.seen" 2>/dev/null || true
[[ -f "$(dirname "$0")/fail" ]] && exit 1
sed -i "s/^GLASSHAUS_VERSION=.*/GLASSHAUS_VERSION=$2/" "$(dirname "$0")/.env"
STUB
chmod +x "$T/update.sh" "$T/scripts/upgrade-agent.sh"

AGENT="$T/scripts/upgrade-agent.sh"
INBOX="$T/upgrade" STATUS="$T/upgrade-status"
fails=0
check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; fails=$((fails + 1)); fi; }
request() {  # request VERSION [BY] -> the exact body the app writes (Python json.dumps defaults)
  printf '{"id": "%s", "version": "%s", "requested_by": %s, "requested_at": "2026-12-12T10:00:00.123456+00:00"}' \
    "$(cat /proc/sys/kernel/random/uuid)" "$1" "${2:-null}" > "$INBOX/request.json"
}
calls() { cat "$T/calls.log" 2>/dev/null || true; }
state() { sed -n 's/.*"state": "\([a-z]*\)".*/\1/p' "$STATUS/status.json"; }

"$AGENT" >/dev/null 2>&1
check "heartbeat is written to the status folder" '[[ -f "$STATUS/agent.json" ]]'
check "inbox is writable by the app, status is not" '[[ "$(stat -c %a "$INBOX")" == 770 && "$(stat -c %a "$STATUS")" == 755 ]]'
check "state folder is private" '[[ "$(stat -c %a "$T/.state")" == 700 ]]'

# The exact bytes the app writes (updates.request_upgrade uses json.dumps), including a non-ASCII address.
python3 - "$INBOX/request.json" <<'PY'
import json, sys, uuid
body = {"id": str(uuid.uuid4()), "version": "0.32.0", "requested_by": "zo\u00eb@example.com",
        "requested_at": "2026-12-12T10:00:00.123456+00:00"}
open(sys.argv[1], "w").write(json.dumps(body))
PY
"$AGENT" >/dev/null 2>&1
check "a valid request runs update.sh --version" '[[ "$(calls)" == "--version 0.32.0 --pull" ]]'
check "the request is consumed" '[[ ! -e "$INBOX/request.json" ]]'
check "status says succeeded" '[[ "$(state)" == succeeded ]]'
check "the log is in the status folder" 'grep -q "stub update running" "$STATUS/upgrade.log"'
check "history has one entry" '[[ "$(wc -l < "$STATUS/history.jsonl")" == 1 ]]'
check "history records how long it took" 'grep -qE "\"seconds\": [0-9]+, " "$STATUS/history.jsonl"'
check "update.sh could report a step while running" 'grep -q "\"step\": \"backup\"" "$T/progress.seen"'
check "the last step is kept in the final status" 'grep -q "\"step\": \"backup\"" "$STATUS/status.json"'
check "the step file is gone once it finishes" '[[ ! -e "$STATUS/progress.json" ]]'

: > "$T/calls.log"
printf '{"id": "x"}' > "$T/outside.json"
ln -s "$T/outside.json" "$INBOX/request.json"
"$AGENT" >/dev/null 2>&1
check "a symlinked request is ignored and removed" '[[ -z "$(calls)" && ! -e "$INBOX/request.json" && -f "$T/outside.json" ]]'

head -c 4000 /dev/zero | tr '\0' 'a' > "$INBOX/request.json"
"$AGENT" >/dev/null 2>&1
check "an oversized request is ignored" '[[ -z "$(calls)" && ! -e "$INBOX/request.json" ]]'

request 0.33.0 'null' && sed -i 's/}$/, "extra": "x"}/' "$INBOX/request.json"
"$AGENT" >/dev/null 2>&1
check "a request with extra fields is ignored" '[[ -z "$(calls)" ]]'

request '0.33.0; rm -rf /' 'null'
"$AGENT" >/dev/null 2>&1
check "a bad version is ignored" '[[ -z "$(calls)" ]]'

request 0.32.0
"$AGENT" >/dev/null 2>&1
check "an equal version is refused" '[[ -z "$(calls)" && "$(state)" == failed ]] && grep -q Refused "$STATUS/status.json"'

request 0.31.5
"$AGENT" >/dev/null 2>&1
check "a downgrade is refused" '[[ -z "$(calls)" && "$(state)" == failed ]]'

printf 'GLASSHAUS_VERSION=0.32.0\nGLASSHAUS_UPGRADE_ARGS=--pull --evil --build $(touch %s/pwned)\n' "$T" > "$T/.env"
request 0.33.0
"$AGENT" >/dev/null 2>&1
check "only allowed GLASSHAUS_UPGRADE_ARGS reach update.sh" '[[ "$(calls)" == "--version 0.33.0 --pull --build" && ! -e "$T/pwned" ]]'

printf 'GLASSHAUS_VERSION=0.33.0\nGLASSHAUS_UPGRADE_ARGS=--build\n' > "$T/.env"
: > "$T/calls.log"
request 0.34.0
"$AGENT" >/dev/null 2>&1
check "--build in GLASSHAUS_UPGRADE_ARGS is honoured and --pull is not added" '[[ "$(calls)" == "--version 0.34.0 --build" ]]'

printf 'GLASSHAUS_VERSION=0.34.0\nGLASSHAUS_UPGRADE_ARGS=--skip-preflight\n' > "$T/.env"
request 0.35.0
: > "$T/calls.log"
"$AGENT" >/dev/null 2>&1
check "--pull is added when only other options are set" '[[ "$(calls)" == "--version 0.35.0 --skip-preflight --pull" ]]'

mkdir -p "$T/.state" && printf 'current_mode=build\n' > "$T/.state/deployed.env"
request 0.36.0
"$AGENT" >/dev/null 2>&1
check "how the upgrade was installed is recorded" 'grep -q "\"mode\": \"build\"" "$STATUS/status.json" && tail -n 1 "$STATUS/history.jsonl" | grep -q "\"mode\": \"build\""'

touch "$T/fail"; : > "$T/calls.log"
request 0.37.0
"$AGENT" >/dev/null 2>&1
check "a failing update is reported as failed" '[[ "$(state)" == failed ]]'

# The release signature must come from this repository's release workflow, under either of its names.
# shellcheck source=/dev/null
source "$SRC/scripts/lib.sh"
id_ok() { printf '%s\n' "$1" | grep -Eq "$(signer_identity_regexp)"; }
# shellcheck disable=SC2034  # used by the check expressions, which are evaluated later
W='.github/workflows/release.yml@refs/tags/v0.37.2'
check "a release signed as project-glasshaus verifies" 'id_ok "https://github.com/parabyte-ca/project-glasshaus/$W"'
check "a release signed as projex verifies" 'id_ok "https://github.com/parabyte-ca/projex/$W"'
check "another repository does not verify" '! id_ok "https://github.com/parabyte-ca/other/$W" && ! id_ok "https://github.com/evil/projex/$W"'
check "a branch or another workflow does not verify" '! id_ok "https://github.com/parabyte-ca/projex/.github/workflows/ci.yml@refs/tags/v0.37.2" && ! id_ok "https://github.com/parabyte-ca/projex/.github/workflows/release.yml@refs/heads/main"'
check "a look-alike repository name does not verify" '! id_ok "https://github.com/parabyte-ca/projex-evil/$W" && ! id_ok "https://github.com/parabyte-ca/xprojex/$W"'

echo
if (( fails )); then echo "$fails check(s) failed"; exit 1; fi
echo "all checks passed"
