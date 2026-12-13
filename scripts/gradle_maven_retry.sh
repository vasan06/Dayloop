#!/usr/bin/env bash
# Retry Maven Central rate limits only; keep genuine Gradle failures visible.
set -euo pipefail

if (( $# == 0 )); then
  printf 'Usage: %s gradle-command [arguments...]\n' "$0" >&2
  exit 2
fi

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mirror_args=()
max_attempts=3
delay="${GRADLE_RETRY_BASE_DELAY_SECONDS:-20}"

for ((attempt=1; attempt<=max_attempts; attempt++)); do
  # Temporarily disable errexit so the pipeline statuses can be inspected.
  set +e
  "$@" "${mirror_args[@]}" 2>&1 | tee "$log"
  statuses=("${PIPESTATUS[@]}")
  set -e
  rc="${statuses[0]}"
  if (( statuses[1] != 0 )); then
    exit "${statuses[1]}"
  fi
  if (( rc == 0 )); then
    exit 0
  fi
  if (( attempt == max_attempts )) || ! grep -Eq "Could not (GET|HEAD) 'https://(repo\.maven\.apache\.org|maven-central\.storage-download\.googleapis\.com)/maven2/[^']+'.*status code 429([^0-9]|$)" "$log"; then
    exit "$rc"
  fi
  mirror_args=(--init-script "$script_dir/gradle_maven_central_mirror.init.gradle")
  printf '::warning title=Maven Central rate limit::Gradle attempt %s/%s received HTTP 429; retrying via the Google-hosted Central mirror in %ss.\n' "$attempt" "$max_attempts" "$delay"
  sleep "$delay"
  delay=$((delay * 2))
done
