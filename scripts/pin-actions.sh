#!/usr/bin/env bash
# Pin every third-party GitHub Action in .github/workflows to a full commit SHA (version kept in a comment).
# Re-run after adding an action; Dependabot keeps pinned SHAs current. Needs network access to github.com.
set -euo pipefail
cd "$(dirname "$0")/.."

mapfile -t refs < <(grep -rhoE 'uses: [A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+@v[0-9][A-Za-z0-9._-]*' .github/workflows | sed 's/^uses: //' | sort -u)
for ref in "${refs[@]}"; do
  repo=${ref%@*}
  tag=${ref#*@}
  repo_root=$(echo "$repo" | cut -d/ -f1,2)
  sha=$(git ls-remote "https://github.com/${repo_root}" "refs/tags/${tag}" "refs/tags/${tag}^{}" | awk '{print $1}' | tail -n1)
  if [[ ! $sha =~ ^[0-9a-f]{40}$ ]]; then
    echo "could not resolve ${ref}" >&2
    exit 1
  fi
  echo "${ref} -> ${sha}"
  grep -rlF "uses: ${ref}" .github/workflows | while read -r file; do
    sed -i "s|uses: ${ref}\$|uses: ${repo}@${sha} # ${tag}|" "$file"
  done
done
