#!/usr/bin/env bash
# Runs one npm script in every workspace that has it, except the member app. CI splits the member
# app's suites into shards of their own (.github/workflows/ci.yml); everything else runs through
# here, so a new workspace is never left out.
#   scripts/other-workspaces.sh test
#   scripts/other-workspaces.sh test:e2e
set -euo pipefail

script="${1:?usage: scripts/other-workspaces.sh <npm script>}"
workspaces=$(npm query .workspace | SCRIPT="$script" node -e '
  const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const names = all
    .filter((w) => w.name !== "@demolay-bg/member" && w.scripts?.[process.env.SCRIPT])
    .map((w) => w.name);
  console.log(names.join("\n"));
')

if [ -z "$workspaces" ]; then
  echo "other-workspaces: no workspace has the script $script" >&2
  exit 1
fi
for workspace in $workspaces; do
  npm run "$script" -w "$workspace"
done
