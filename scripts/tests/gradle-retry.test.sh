#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export RETRY_TEST_COUNT="$tmp/count"
cat > "$tmp/mock-gradle" <<'MOCK'
#!/usr/bin/env bash
set -eu
n="$(cat "$RETRY_TEST_COUNT")"
echo "$((n + 1))" > "$RETRY_TEST_COUNT"
if (( n == 0 )); then
  test "$*" = "assembleInternal --no-daemon"
else
  test "$#" = 4 && test "$1" = assembleInternal && test "$2" = --no-daemon
  test "$3" = --init-script && test -f "$4"
  grep -q 'maven-central.storage-download.googleapis.com/maven2/' "$4"
fi
case "$RETRY_TEST_SCENARIO" in
  ok) exit 0 ;;
  recover) if (( n > 0 )); then exit 0; fi ;;
  compile) echo "Could not compile Android resource" >&2; exit 7 ;;
  other) echo "Could not GET 'https://example.com/pkg'. Received status code 429" >&2; exit 8 ;;
  mirror_missing) if (( n > 0 )); then echo "Could not GET 'https://maven-central.storage-download.googleapis.com/maven2/pkg.pom'. Received status code 404" >&2; exit 10; fi ;;
  missing) echo "Could not GET 'https://repo.maven.apache.org/maven2/pkg.pom'. Received status code 404" >&2; exit 9 ;;
esac
host=repo.maven.apache.org
if (( n > 0 )); then host=maven-central.storage-download.googleapis.com; fi
echo "Could not GET 'https://$host/maven2/org/jetbrains/kotlin/kotlin-stdlib/2.2.0/kotlin-stdlib-2.2.0.pom'. Received status code 429 from server: Too Many Requests" >&2
exit 12
MOCK
chmod +x "$tmp/mock-gradle"
test_case() {
  local scenario="$1" expected_rc="$2" expected_attempts="$3" actual_rc=0
  echo 0 > "$RETRY_TEST_COUNT"
  RETRY_TEST_SCENARIO="$scenario" GRADLE_RETRY_BASE_DELAY_SECONDS=0 bash "$root/scripts/gradle_maven_retry.sh" "$tmp/mock-gradle" assembleInternal --no-daemon > "$tmp/output" 2>&1 || actual_rc=$?
  if [[ "$actual_rc" != "$expected_rc" || "$(cat "$RETRY_TEST_COUNT")" != "$expected_attempts" ]]; then
    printf 'FAIL: %s (exit %s, attempts %s)\n' "$scenario" "$actual_rc" "$(cat "$RETRY_TEST_COUNT")"
    cat "$tmp/output"
    exit 1
  fi
  printf 'PASS: %s\n' "$scenario"
}
test_case ok 0 1
test_case recover 0 2
test_case persistent 12 3
test_case compile 7 1
test_case other 8 1
test_case missing 9 1
test_case mirror_missing 10 2
