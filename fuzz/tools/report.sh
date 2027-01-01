#!/bin/bash

set -euo pipefail

TARGET=$1
shift

logs=()

for log in "$@"; do
  [ -f "$log" ] && logs+=("$log")
done

summary=""

if [ ${#logs[@]} -gt 0 ]; then
  summary=$(awk '/^SUMMARY:/ { print; exit }' "${logs[@]}")
fi

if [ -z "$summary" ]; then
  echo "No sanitizer or libFuzzer report found in $*, not reporting" >&2
  exit 0
fi

report=$(awk '/^==[0-9]+== ?ERROR|^ALARM:/ { found = 1 } found && lines++ < 80 { print } found && /^SUMMARY:/ { exit }' "${logs[@]}")
title="Fuzz: \`${TARGET}\` failed"
body=$(mktemp)

cat > "$body" <<EOF
The \`${TARGET}\` fuzz target failed in ${RUN_URL}.

\`\`\`
${summary}
\`\`\`

The input is in the [\`fuzz-${TARGET}\` artifact](${ARTIFACT_URL}). To reproduce it, build the target and run it on the input.

\`\`\`bash
make build/libfuzzer/fuzz.${TARGET}
./build/libfuzzer/fuzz.${TARGET} <input>
\`\`\`

<details>
<summary>Report</summary>

\`\`\`
${report}
\`\`\`

</details>
EOF

existing=$(gh issue list --label fuzz --state open --search "in:title ${TARGET}" --json number,title --jq ".[] | select(.title == \"${title}\") | .number" | head -n 1)

if [ -n "$existing" ]; then
  gh issue comment "$existing" --body-file "$body"
else
  gh label create fuzz --color B60205 --description "Found by the fuzz workflow" --force
  gh issue create --title "$title" --label fuzz --body-file "$body"
fi
