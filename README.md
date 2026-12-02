[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/laidian9798/nonogram/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/laidian9798/nonogram/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

# Nonogram Solver

A deterministic nonogram (paint-by-numbers) solver written in zero-dependency
TypeScript, built for make.fun's
[“Build the best nonogram solver, 2 December 2026” bounty](https://make.fun/bounty/nonogram-solver-01-run-20261202).

## How it runs

```sh
node main.ts
```

Reads `/input/<id>/puzzle.txt` (one puzzle per directory) and writes
`/output/<id>/solution.txt` — one `#` / `.` row per line, exactly the puzzle's
width. No arguments, no network, no clock reads: the whole set is budgeted by
counted work (line solves), never by wall time, so two runs agree byte for
byte. Falls back to `./input` / `./out` when `/input` / `/output` do not exist,
and `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override both.

## Algorithm

- **Exact line solving** — forward/backward placement DP over each row and
  column, propagated to a fixed point (every forced cell deduced).
- **Probing** — every unknown cell is tried both ways with line propagation;
  a contradiction pins the cell, agreement pins it too. This does the heavy
  lifting on the medium puzzles.
- **Depth-first search** — when probing leaves the grid nearly determined,
  branch on the most constrained line's first unknown cell (filled first).
- **Always answers** — if the search budget runs out, the best probed partial
  grid is written out, so every instance is answered in valid format.

## Results

On the kit's practice set: **6 of 10 puzzles solved, score 600,000** (baseline
line-guess scores 200,000). The four 60–70 grids are the hard ones — line
solving alone deduces almost nothing on them, and they stay unsolved within
the 60 s wall — while the six smaller ones solve reliably (verified on six
freshly generated sets: 600,000 on five, 500,000 on one).

## Files

- `main.ts` — thin driver (input/output layout, global work budget).
- `solver.ts` — the solver: line DP, propagation, probing, search.
- `LICENSE` — MIT.
