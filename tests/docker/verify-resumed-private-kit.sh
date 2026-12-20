#!/usr/bin/env bash
# Test-only guard: reference is a fresh, independently verified extraction.
set -euo pipefail
test "$#" -eq 2
reference=$1
resumed=$2
test -d "$resumed"
test ! -L "$resumed"
test "$(stat -c '%a' "$resumed")" = 700
test -f "$resumed/.env"
test ! -L "$resumed/.env"
test "$(stat -c '%a:%h' "$resumed/.env")" = 600:1
test ! -e "$reference/.env"
test ! -L "$reference/.env"
# With --no-dereference even a link to byte-identical content fails.
# This is a private synthetic fixture, but do not print file names or values.
cp -- "$resumed/.env" "$reference/.env"
diff --recursive --brief --no-dereference -- "$reference" "$resumed" >/dev/null
