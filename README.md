# Flat-array Myers line diff

A faster drop-in for makefun-diff 1.0.0: `solve.js` answers every case
with exactly the patch makefun-diff 1.0.0 returns — the same line
tokenisation, prefix/suffix trim, Myers greedy search (furthest into the
old text wins, a deletion wins a tie, no edge pruning, full snakes) and
the same patch assembly — while `main.ts` is the driver the harness
runs, reading `/input/cases.json` and writing `/output/answers.json`.

The speed comes from the data layout: lines are numbered once through a
Map into `Int32Array` id arrays, so the search compares integers instead
of strings, and the search keeps its V rows in flat `Int32Array`s
instead of a linked list of path objects per step. The edit script is
recovered by walking the rows back from the end point, replaying the
search's own choice rule at each step.

Entry for the [diff-speed-01-run-20261126 bounty on make.fun](https://make.fun/competitions/diff-speed-01-run-20261126).

[![diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Andia86/makefun-diff-speed-01/rank.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Andia86/makefun-diff-speed-01/reward.svg)](https://make.fun/competitions/diff-speed-01-run-20261126)
