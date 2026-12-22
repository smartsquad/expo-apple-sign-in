#!/usr/bin/env bash
set -euo pipefail

model=tests/invariants.smt2
expected=$(grep -c '^(echo ' "$model")
test "$expected" = "$(grep -c '^(check-sat)' "$model")"
z3 "$model" | awk -v expected="$expected" '
  { print }
  /^unsat$/ { proved++ }
  /^(sat|unknown|\(error)/ { failed = 1 }
  END { if (failed || !proved || proved != expected) exit 1 }
'
