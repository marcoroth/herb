#!/bin/bash

set -euo pipefail

PROJECT=${PROJECT:-herb}
LOGS_URL=https://oss-fuzz-build-logs.storage.googleapis.com
TITLE="OSS-Fuzz: \`${PROJECT}\` build failing"

history=$(curl -fsSL "$LOGS_URL/status.json" | jq -c --arg project "$PROJECT" '.projects[] | select(.name == $project) | .history')

if [ -z "$history" ] || [ "$history" = "[]" ]; then
  echo "No OSS-Fuzz builds found for ${PROJECT}, not reporting" >&2
  exit 0
fi

build_id=$(jq -r '.[0].build_id' <<< "$history")
finish_time=$(jq -r '.[0].finish_time' <<< "$history")
success=$(jq -r '.[0].success' <<< "$history")
failures=$(jq '[.[].success] | index(true) // length' <<< "$history")
log_url="$LOGS_URL/log-${build_id}.txt"

existing=$(gh issue list --label fuzz --state open --search "in:title OSS-Fuzz" --json number,title --jq ".[] | select(.title == \"${TITLE}\") | .number" | head -n 1)

if [ "$success" = "true" ]; then
  echo "The latest OSS-Fuzz build of ${PROJECT} passed (${build_id})"

  if [ -n "$existing" ]; then
    gh issue close "$existing" --comment "The OSS-Fuzz build of \`${PROJECT}\` passed again on ${finish_time} ([log](${log_url}))."
  fi

  exit 0
fi

if [ -n "$existing" ] && gh issue view "$existing" --json body,comments --jq '.body, .comments[].body' | grep -qF "$build_id"; then
  echo "Build ${build_id} is already reported in #${existing}" >&2
  exit 0
fi

log_tail=$(curl -fsSL "$log_url" | sed -E 's/^Step #[0-9]+( - "[^"]*")?: //; s/\x1b\[[0-9;]*m//g' | tail -n 40)
body=$(mktemp)

cat > "$body" <<EOF
The OSS-Fuzz build of \`${PROJECT}\` failed on ${finish_time}. That makes ${failures} failed builds in a row. ClusterFuzz only fuzzes the last build that passed, so changes on \`main\` are not fuzzed until the build passes again.

The [build log](${log_url}) has the full output, and the [build status page](${LOGS_URL}/index.html#${PROJECT}) lists the recent builds. The project files are in [\`projects/${PROJECT}\`](https://github.com/google/oss-fuzz/tree/master/projects/${PROJECT}) in google/oss-fuzz.

<details>
<summary>End of the build log</summary>

\`\`\`
${log_tail}
\`\`\`

</details>
EOF

if [ -n "$existing" ]; then
  gh issue comment "$existing" --body-file "$body"
else
  gh label create fuzz --color B60205 --description "Found by the fuzz workflow" --force
  gh issue create --title "$TITLE" --label fuzz --body-file "$body"
fi
