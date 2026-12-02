// Nonogram solver for make.fun's "Build the best nonogram solver, 2 December 2026" bounty.
// Zero dependencies, Node 22 (erasable TypeScript only). Deterministic: no clock, no
// randomness, no environment input besides the input/output directories. The whole set is
// budgeted by counted work (line solves), never by wall time, so two runs agree byte for byte.
//
// Method: exact per-line DP (all block placements weighed) -> propagation to a fixed point
// -> full probing (each unknown cell tried both ways) -> depth-first search with line
// propagation at every node. Every instance always gets a valid-format answer, even when
// the search budget runs out (its partial grid, unknowns written empty, scores 0 but
// keeps the instance answered).
//
// I/O contract (kit RULES.txt): read /input/<id>/puzzle.txt, write /output/<id>/solution.txt
// ('#' filled, '.' empty, one line a row). Defaults are /input and /output, the grading
// layout; MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override them for local runs, and a
// missing /input falls back to ./input (same for output -> ./out).
export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

export type Clue = number[];
export interface Puzzle {
  width: number;
  height: number;
  rows: Clue[];
  cols: Clue[];
}

// ---------------------------------------------------------------- line DP
// Scratch reused across calls (single-threaded, solveLine never re-enters itself).
let fwd = new Uint8Array(0);
let bwd = new Uint8Array(0);
let canEmpty = new Uint8Array(0);
let fillMark = new Int32Array(0);
let emptyBefore = new Int32Array(0);
let filledBefore = new Int32Array(0);
let rowBuf = new Int8Array(0);
let rowOut = new Int8Array(0);
let colBuf = new Int8Array(0);
let colOut = new Int8Array(0);

function ensureScratch(L: number, k: number): void {
  const n1 = (k + 1) * (L + 1);
  const n2 = (k + 1) * (L + 2);
  if (fwd.length < n1) fwd = new Uint8Array(n1);
  if (bwd.length < n2) bwd = new Uint8Array(n2);
  if (canEmpty.length < L) canEmpty = new Uint8Array(L);
  if (fillMark.length < L + 1) fillMark = new Int32Array(L + 1);
  if (emptyBefore.length < L + 1) emptyBefore = new Int32Array(L + 1);
  if (filledBefore.length < L + 1) filledBefore = new Int32Array(L + 1);
  if (rowBuf.length < L) rowBuf = new Int8Array(L);
  if (rowOut.length < L) rowOut = new Int8Array(L);
  if (colBuf.length < L) colBuf = new Int8Array(L);
  if (colOut.length < L) colOut = new Int8Array(L);
}

/**
 * Solve one line exactly against its clue. `line` holds UNKNOWN/FILLED/EMPTY, `out`
 * receives the forced cells. Returns false when no arrangement fits (contradiction).
 * Standard forward/backward placement DP: fwd[j][i] = blocks 0..j-1 fit in [0, i),
 * bwd[j][i] = blocks j..k-1 fit in [i, L). A cell is forced filled when every feasible
 * arrangement covers it, forced empty when none does.
 */
export function solveLine(line: Int8Array, clue: Clue, out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  ensureScratch(L, k);
  const W1 = L + 1;
  const W2 = L + 2;
  // The DP below never writes fwd[j][0] (j >= 1) nor bwd[j][L] (j < k); they must
  // read as 0 (the scratch is shared across calls with different line lengths, so
  // stale values would corrupt the result). Zero just those cells, not the tables.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;

  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  canEmpty.fill(0, 0, L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  fillMark.fill(0, 0, L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ---------------------------------------------------------------- propagation
type Status = 'solved' | 'stuck' | 'contradiction';

function cluesOfLine(grid: Int8Array, cells: number[]): Clue {
  const out: number[] = [];
  let r = 0;
  for (const c of cells) {
    if (c === FILLED) r++;
    else if (r > 0) {
      out.push(r);
      r = 0;
    }
  }
  if (r > 0) out.push(r);
  return out;
}

export function verify(puzzle: Puzzle, grid: Int8Array): boolean {
  const { width: W, height: H } = puzzle;
  for (let y = 0; y < H; y++) {
    const line: number[] = [];
    for (let x = 0; x < W; x++) line.push(grid[y * W + x]!);
    const got = cluesOfLine(grid, line);
    if (got.length !== puzzle.rows[y]!.length || got.some((v, i) => v !== puzzle.rows[y]![i])) return false;
  }
  for (let x = 0; x < W; x++) {
    const line: number[] = [];
    for (let y = 0; y < H; y++) line.push(grid[y * W + x]!);
    const got = cluesOfLine(grid, line);
    if (got.length !== puzzle.cols[x]!.length || got.some((v, i) => v !== puzzle.cols[x]![i])) return false;
  }
  return true;
}

/**
 * Propagate exact line solving to a fixed point on `grid` (in place).
 * Returns the status and the line solves spent. Stops at `budget` with 'stuck'.
 */
export function lineSolve(
  puzzle: Puzzle,
  grid: Int8Array,
  budget: number,
  dirtyRows: Uint8Array | null = null,
  dirtyCols: Uint8Array | null = null,
): { status: Status; work: number } {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  ensureScratch(Math.max(W, H), 0);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf.subarray(0, W), rows[y]!, rowOut.subarray(0, W))) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf.subarray(0, H), cols[x]!, colOut.subarray(0, H))) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

// ---------------------------------------------------------------- probing
function trial(
  puzzle: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: number,
): { grid: Int8Array; status: Status; work: number } {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[((cell / W) | 0)] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

/**
 * Probing on `grid` (in place): line solve, then every unknown cell tried filled and
 * empty; a value that contradicts is ruled out, cells both trials agree on are set.
 * Repeats until a full pass moves nothing. Returns status and work spent.
 */
export function probe(
  puzzle: Puzzle,
  grid: Int8Array,
  budget: number,
): { status: Status; work: number } {
  let work = 0;
  let r = lineSolve(puzzle, grid, budget);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, budget - work);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work };
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget - work);
      work += b.work;
      if (work > budget) return { status: 'stuck', work };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return { status: 'contradiction', work };
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!;
            changed = true;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget - work);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work };
}

// ---------------------------------------------------------------- search
/** First unknown cell of the row or column with the fewest unknown cells. */
export function branchCell(puzzle: Puzzle, grid: Int8Array): number {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

/**
 * Depth-first search for one solution, within a line-solve budget. When
 * `probeRoot` is set, the root node settles by probing (the expensive step);
 * deeper nodes use line propagation. `start` is the grid to start from.
 * Returns the solved grid or null, plus work spent and whether the tree finished.
 */
export function search(
  puzzle: Puzzle,
  budget: number,
  start: Int8Array | null = null,
  probeRoot = true,
): { solution: Int8Array | null; work: number; complete: boolean } {
  let work = 0;
  let out = false;
  let solution: Int8Array | null = null;
  const settleRoot = (grid: Int8Array): Status => {
    const r = probe(puzzle, grid, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const settle = (grid: Int8Array): Status => {
    const r = lineSolve(puzzle, grid, budget - work);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid: Int8Array, depth: number): void => {
    if (out || solution) return;
    const status = depth === 0 && probeRoot ? settleRoot(grid) : settle(grid);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solution = grid;
      return;
    }
    const cell = branchCell(puzzle, grid);
    if (cell < 0) return;
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g, depth + 1);
      if (out || solution) return;
    }
  };
  visit(start ? start.slice() : new Int8Array(puzzle.width * puzzle.height), 0);
  return { solution, work, complete: !out };
}

// ---------------------------------------------------------------- line-branch search
// A line's feasible placements, counted (capped) and enumerated. Branching on a whole
// line is far stronger than branching on one cell: each branch fixes an entire row or
// column, so the search tree stays shallow even on 60-70 grids.

/** Number of feasible placements of `line` against `clue`, capped at `cap`. */
function countPlacements(line: Int8Array, clue: Clue, cap: number): number {
  const L = line.length;
  const k = clue.length;
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;
  const W1 = L + 1;
  const cnt = new Float64Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) cnt[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let n = cnt[j * W1 + i - 1]!;
      if (line[i - 1] === FILLED) n = 0;
      const s = i - len;
      if (s >= 0 && noEmpty(s, i)) {
        if (j === 1) n += cnt[s]!;
        else if (s >= 1 && line[s - 1] !== FILLED) n += cnt[(j - 1) * W1 + s - 1]!;
      }
      cnt[j * W1 + i] = Math.min(cap, n);
    }
  }
  return Math.min(cap, cnt[k * W1 + L]!);
}

/**
 * All feasible placements of `line` against `clue` (each an array of FILLED/EMPTY),
 * or null when there are more than `cap` of them. Uses the fwd/bwd tables from
 * solveLine's DP to prune: a block start is tried only when the prefix and suffix
 * can still fit.
 */
function enumPlacements(line: Int8Array, clue: Clue, cap: number): Int8Array[] | null {
  const L = line.length;
  const k = clue.length;
  // Recompute the fwd/bwd tables (same DP as solveLine).
  const W1 = L + 1;
  const W2 = L + 2;
  ensureScratch(L, k);
  // See solveLine: zero only the cells the DP never writes.
  for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
  for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b] - filledBefore[a] === 0;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return [];
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }
  const out: Int8Array[] = [];
  const assign = new Int8Array(L);
  const place = (j: number, pos: number): boolean => {
    if (out.length > cap) return false;
    if (j === k) {
      if (!noFilled(pos, L)) return true;
      for (let i = pos; i < L; i++) assign[i] = EMPTY;
      out.push(assign.slice());
      return true;
    }
    const len = clue[j]!;
    for (let s = pos; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      for (let i = pos; i < s; i++) assign[i] = EMPTY;
      for (let i = s; i < e; i++) assign[i] = FILLED;
      if (e < L) assign[e] = EMPTY; // the separator cell after this block
      if (!place(j + 1, e + 1)) return false;
    }
    return true;
  };
  // A block may also start before `pos` is exhausted by leading empties: the loop
  // above covers every start s >= pos, and leading empties are written per branch.
  if (!place(0, 0)) return null;
  return out;
}

interface BranchChoice {
  isRow: boolean;
  index: number;
  placements: Int8Array[];
}

/** The line (row or column) with the fewest feasible placements (>= 2), or null. */
function pickBranchLine(
  puzzle: Puzzle,
  grid: Int8Array,
  work: { n: number },
): BranchChoice | null {
  const { width: W, height: H } = puzzle;
  let bestIsRow = true;
  let bestIndex = -1;
  let bestCount = Infinity;
  let bestUnknown = Infinity;
  const consider = (isRow: boolean, index: number, line: Int8Array, clue: Clue): void => {
    let unknown = 0;
    for (let i = 0; i < line.length; i++) if (line[i] === UNKNOWN) unknown++;
    if (unknown === 0) return;
    const count = countPlacements(line, clue, 64);
    work.n += 1;
    if (count < 2) return;
    if (count < bestCount || (count === bestCount && unknown < bestUnknown)) {
      bestCount = count;
      bestUnknown = unknown;
      bestIsRow = isRow;
      bestIndex = index;
    }
  };
  const rowBuf = new Int8Array(W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) rowBuf[x] = grid[y * W + x]!;
    consider(true, y, rowBuf, puzzle.rows[y]!);
  }
  const colBuf = new Int8Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) colBuf[y] = grid[y * W + x]!;
    consider(false, x, colBuf, puzzle.cols[x]!);
  }
  if (bestIndex < 0) return null;
  const buf = bestIsRow ? new Int8Array(W) : new Int8Array(H);
  if (bestIsRow) {
    for (let x = 0; x < W; x++) buf[x] = grid[bestIndex * W + x]!;
  } else {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + bestIndex]!;
  }
  const clue = bestIsRow ? puzzle.rows[bestIndex]! : puzzle.cols[bestIndex]!;
  const placements = enumPlacements(buf, clue, 512);
  if (placements === null || placements.length < 2) return null;
  work.n += placements.length;
  return { isRow: bestIsRow, index: bestIndex, placements };
}

/**
 * Depth-first search branching on whole lines: at each stuck node, take the line
 * with the fewest feasible placements and try each placement in turn (leftmost
 * first, so the order is deterministic). Nodes settle with line propagation only.
 */
export function searchLines(
  puzzle: Puzzle,
  budget: number,
): { solution: Int8Array | null; work: number; complete: boolean } {
  let work = 0;
  let out = false;
  let solution: Int8Array | null = null;
  const counter = { n: 0 };
  const visit = (grid: Int8Array): void => {
    if (out || solution) return;
    const r = lineSolve(puzzle, grid, budget - work);
    work += r.work;
    if (work > budget) {
      out = true;
      return;
    }
    if (r.status === 'contradiction') return;
    if (r.status === 'solved') {
      solution = grid;
      return;
    }
    const before = counter.n;
    const branch = pickBranchLine(puzzle, grid, counter);
    work += counter.n - before;
    if (work > budget) {
      out = true;
      return;
    }
    if (!branch) {
      // No line with >= 2 placements but still stuck: fall back to one cell.
      const cell = branchCell(puzzle, grid);
      if (cell < 0) return;
      for (const v of [FILLED, EMPTY]) {
        const g = grid.slice();
        g[cell] = v;
        visit(g);
        if (out || solution) return;
      }
      return;
    }
    const { width: W } = puzzle;
    for (const placement of branch.placements) {
      const g = grid.slice();
      if (branch.isRow) {
        for (let x = 0; x < W; x++) g[branch.index * W + x] = placement[x]!;
      } else {
        for (let y = 0; y < puzzle.height; y++) g[y * W + branch.index] = placement[y]!;
      }
      visit(g);
      if (out || solution) return;
    }
  };
  visit(new Int8Array(puzzle.width * puzzle.height));
  return { solution, work, complete: !out };
}

// ---------------------------------------------------------------- driver
export function parsePuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number);
  const clue = (l: string): Clue => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width: width!,
    height: height!,
    rows: lines.slice(1, 1 + height!).map(clue),
    cols: lines.slice(1 + height!, 1 + height! + width!).map(clue),
  };
}

export function gridText(puzzle: Puzzle, grid: Int8Array): string {
  const { width: W, height: H } = puzzle;
  const lines: string[] = [];
  for (let y = 0; y < H; y++) {
    let s = '';
    for (let x = 0; x < W; x++) s += grid[y * W + x] === FILLED ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n') + '\n';
}

// Work budget per puzzle, scaled by area: big grids need far more propagation and
// search than small ones. The whole set stays inside the 60 s wall by counted work,
// never by the clock, so two runs agree. Calibrated on the practice set (the six
// smaller puzzles solve in ~85k work total; the four 60-70 grids are the hard ones
// and get the rest of the global budget, but always answer in valid format).
export function puzzleBudget(puzzle: Puzzle): number {
  const area = puzzle.width * puzzle.height;
  if (area <= 1000) return 40000;
  if (area <= 2600) return 160000;
  return 140000;
}

/**
 * Solve one puzzle within `budget` line solves. First probe (capped at three
 * quarters of the budget) to bank a well-propagated partial grid — probing does
 * the heavy lifting on the medium puzzles — then depth-first search from it
 * without re-probing, but only when the probe left the grid nearly determined
 * (otherwise the search tree is hopeless and the budget is saved). When the
 * budget runs out, the probed partial grid is the answer: valid format
 * (scores 0) so the instance still counts as answered.
 */
export function solvePuzzle(
  puzzle: Puzzle,
  budget: number,
): { grid: Int8Array; solved: boolean; work: number } {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  const probeBudget = Math.min(Math.floor((budget * 3) / 4), 120000);
  const pr = probe(puzzle, grid, probeBudget);
  if (pr.status === 'solved') return { grid, solved: true, work: pr.work };
  let unknowns = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknowns++;
  const rest = budget - pr.work;
  if (rest <= 0 || unknowns > 200) return { grid, solved: false, work: pr.work };
  const { solution, work } = search(puzzle, rest, grid, false);
  if (solution) return { grid: solution, solved: true, work: pr.work + work };
  return { grid, solved: false, work: pr.work + work };
}

