// solve.js: a faster drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly the patch makefun-diff 1.0.0 returns for
// input { old, new }: the same line tokenisation, the same prefix/suffix
// trim, the same Myers greedy search (furthest into the old text wins, a
// deletion wins a tie, no edge pruning, full snakes), and the same patch
// assembly (header, hunks of at most 3 context lines, runs of at most 6
// kept lines merged, deletions before insertions in each run, a bare last
// line written with a newline and a "%" line after it).
//
// The speed comes from the data layout: lines are numbered once through a
// Map into Int32Array id arrays, so the search compares integers instead
// of strings, and the search keeps its V rows in flat Int32Arrays (one
// row per edit count d, indexed by diagonal) instead of a linked list of
// path objects per step. The edit script is recovered by walking the rows
// back from the end point, replaying the search's own choice rule at each
// step (the candidate further into the old text, the deletion on a tie,
// a move past either text's end no candidate), which yields the very path
// the forward search built.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const lines = new Array(parts.length);
  let count = 0;
  for (let i = 0; i < last; i++) lines[count++] = parts[i] + '\n';
  if (parts[last] !== '') lines[count++] = parts[last];
  lines.length = count;
  return lines;
}

/**
 * The edit runs of the middle slices A (old ids) and B (new ids), as two
 * parallel arrays of kinds and counts, in order. Myers's greedy search
 * forward over V rows, then a backward walk replaying its choice rule.
 */
function middleRuns(A, B, N, M, kinds, counts) {
  if (N === 0 && M === 0) return;
  if (N === 0) {
    kinds.push(INSERT);
    counts.push(M);
    return;
  }
  if (M === 0) {
    kinds.push(DELETE);
    counts.push(N);
    return;
  }

  // Forward: rows[d] holds, per diagonal k (index k + d), the furthest x
  // (old lines consumed) a path of d edits reaches after its snake, or -1
  // where no path of d edits reaches that diagonal.
  const rows = [];
  let first = 0;
  while (first < N && first < M && A[first] === B[first]) first++;
  const row0 = new Int32Array(1);
  row0[0] = first;
  rows.push(row0);
  let D = first === N && first === M ? 0 : -1;
  let d = 0;
  while (D < 0) {
    d++;
    const prev = rows[d - 1];
    const cur = new Int32Array(2 * d + 1).fill(-1);
    const top = 2 * d;
    for (let j = 0; j <= top; j += 2) {
      const k = j - d;
      let byDel = -2;
      let byIns = -2;
      if (j >= 2) {
        const v = prev[j - 2];
        if (v !== -1 && v < N) byDel = v + 1;
      }
      if (j < top) {
        const v = prev[j];
        if (v !== -1 && v - (k + 1) < M) byIns = v;
      }
      if (byDel === -2 && byIns === -2) continue;
      let x = byDel >= byIns ? byDel : byIns;
      let y = x - k;
      while (x < N && y < M && A[x] === B[y]) {
        x++;
        y++;
      }
      cur[j] = x;
    }
    rows.push(cur);
    const kEnd = N - M;
    if (kEnd >= -d && kEnd <= d && cur[kEnd + d] === N) D = d;
  }

  // Backward: from (N, M) on diagonal N - M at level D down to level 0,
  // collecting components in reverse (a snake's kept run, then the edit
  // that precedes it), replaying the forward choice rule on rows[d - 1].
  const bk = [];
  const bc = [];
  let k = N - M;
  let x = N;
  for (let dd = D; dd >= 1; dd--) {
    const prev = rows[dd - 1];
    const po = dd - 1;
    let byDel = -2;
    let byIns = -2;
    let delV = -1;
    let insV = -1;
    if (k - 1 >= -po) {
      const v = prev[k - 1 + po];
      if (v !== -1 && v < N) {
        byDel = v + 1;
        delV = v;
      }
    }
    if (k + 1 <= po) {
      const v = prev[k + 1 + po];
      if (v !== -1 && v - (k + 1) < M) {
        byIns = v;
        insV = v;
      }
    }
    let preX;
    let kind;
    if (byDel >= byIns) {
      preX = byDel;
      kind = DELETE;
    } else {
      preX = byIns;
      kind = INSERT;
    }
    const snake = x - preX;
    if (snake > 0) {
      bk.push(KEEP);
      bc.push(snake);
    }
    bk.push(kind);
    bc.push(1);
    if (kind === DELETE) {
      k = k - 1;
      x = delV;
    } else {
      k = k + 1;
      x = insV;
    }
  }
  if (x > 0) {
    bk.push(KEEP);
    bc.push(x);
  }
  // Reverse into the caller's arrays, merging neighbours of a kind (the
  // forward search's components merge the same way as they grow).
  for (let i = bk.length - 1; i >= 0; i--) {
    const kind = bk[i];
    const count = bc[i];
    const lastIdx = kinds.length - 1;
    if (lastIdx >= 0 && kinds[lastIdx] === kind) counts[lastIdx] += count;
    else {
      kinds.push(kind);
      counts.push(count);
    }
  }
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // Number the lines: equal lines (code units, newline included) share an id.
  const ids = new Map();
  const aIds = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const line = a[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    aIds[i] = id;
  }
  const bIds = new Int32Array(m);
  for (let i = 0; i < m; i++) {
    const line = b[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    bIds[i] = id;
  }

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;

  // The full run list: prefix keep, the middle's runs, suffix keep.
  const kinds = [];
  const counts = [];
  if (prefix > 0) {
    kinds.push(KEEP);
    counts.push(prefix);
  }
  const midN = n - prefix - suffix;
  const midM = m - prefix - suffix;
  if (midN > 0 || midM > 0) {
    middleRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix), midN, midM, kinds, counts);
  }
  if (suffix > 0) {
    const lastIdx = kinds.length - 1;
    if (lastIdx >= 0 && kinds[lastIdx] === KEEP) counts[lastIdx] += suffix;
    else {
      kinds.push(KEEP);
      counts.push(suffix);
    }
  }

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    const count = counts[i];
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined && h.length > 0 ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const firstC = h[0];
    const lastC = h[h.length - 1];
    const oldStart = Math.max(0, firstC.o - CONTEXT);
    const newStart = firstC.p - (firstC.o - oldStart);
    const after = Math.min(CONTEXT, n - (lastC.o + lastC.dels));
    const oldEnd = lastC.o + lastC.dels + after;
    const newEnd = lastC.p + lastC.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
