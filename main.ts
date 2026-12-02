// Thin driver: reads /input/<id>/puzzle.txt, writes /output/<id>/solution.txt.
// Defaults are the grading layout (/input, /output); MAKEFUN_INPUT_DIR /
// MAKEFUN_OUTPUT_DIR override them for local runs, missing /input falls back to
// ./input. The whole set is budgeted by counted work (line solves), never by the
// clock, so two runs agree byte for byte and the 60 s wall is respected.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridText, parsePuzzle, puzzleBudget, solvePuzzle } from './solver.ts';

// Total line solves for the whole set. Calibrated so the slowest run stays well
// inside the 60 s wall even on the grader's slower sandbox.
const GLOBAL_BUDGET = 450000;

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? (existsSync('/input') ? '/input' : './input');
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? (existsSync('/output') ? '/output' : './out');

let used = 0;
for (const id of readdirSync(inputDir).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(inputDir, id, 'puzzle.txt'), 'utf8'));
  const remaining = GLOBAL_BUDGET - used;
  const budget = Math.max(Math.min(puzzleBudget(puzzle), remaining), 500);
  const { grid, work } = solvePuzzle(puzzle, budget);
  used += work;
  mkdirSync(join(outputDir, id), { recursive: true });
  writeFileSync(join(outputDir, id, 'solution.txt'), gridText(puzzle, grid));
}
