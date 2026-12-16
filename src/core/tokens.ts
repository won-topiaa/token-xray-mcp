import { getEncoding } from "js-tiktoken";
import ranks from "js-tiktoken/ranks/o200k_base";

const encoding = getEncoding("o200k_base");
const byteLengths: number[] = [];
for (const line of ranks.bpe_ranks.split("\n")) {
  if (!line) continue;
  const [, offset, ...tokens] = line.split(" ");
  for (const [index, token] of tokens.entries()) {
    byteLengths[Number(offset) + index] = Buffer.from(token, "base64").length;
  }
}
for (const [text, token] of Object.entries(ranks.special_tokens)) {
  byteLengths[token] = Buffer.byteLength(text);
}

// js-tiktoken merges by rescanning every adjacent pair, which is quadratic per pre-token; a 94k-character
// whitespace run in real HTML took 22 minutes. Long pre-tokens use the same rule (lowest rank first,
// leftmost on ties) with a heap instead, so token IDs are identical.
const rankMap = (encoding as unknown as { rankMap: Map<string, number> }).rankMap;
const pattern = new RegExp(ranks.pat_str, "ug");
const utf8 = new TextEncoder();
const longPiece = 512;

function heapMerge(bytes: Uint8Array): number[] {
  const n = bytes.length;
  const end = Int32Array.from({ length: n }, (_, i) => i + 1);
  const prev = Int32Array.from({ length: n }, (_, i) => i - 1);
  const next = Int32Array.from({ length: n }, (_, i) => (i + 1 < n ? i + 1 : -1));
  const alive = new Uint8Array(n).fill(1);
  const key = (from: number, to: number) => Array.prototype.join.call(bytes.subarray(from, to), ",");
  const heap: [number, number, number][] = []; // [rank, left start, right end at push time]
  const less = (a: [number, number, number], b: [number, number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (item: [number, number, number]) => {
    heap.push(item);
    for (let i = heap.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (!less(heap[i], heap[parent])) break;
      [heap[i], heap[parent]] = [heap[parent], heap[i]];
      i = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  const consider = (left: number) => {
    const right = next[left];
    if (left < 0 || right < 0) return;
    const rank = rankMap.get(key(left, end[right]));
    if (rank !== undefined) push([rank, left, end[right]]);
  };
  for (let i = 0; i + 1 < n; i++) consider(i);
  while (heap.length) {
    const [, left, stop] = pop();
    const right = next[left];
    if (!alive[left] || right < 0 || end[right] !== stop) continue; // stale pair
    end[left] = end[right];
    alive[right] = 0;
    next[left] = next[right];
    if (next[right] >= 0) prev[next[right]] = left;
    if (prev[left] >= 0) consider(prev[left]);
    consider(left);
  }
  const out: number[] = [];
  for (let i = 0; i >= 0; i = next[i]) out.push(rankMap.get(key(i, end[i]))!);
  return out;
}

export function encodeTokens(text: string): number[] {
  pattern.lastIndex = 0;
  let longest = 0;
  for (const match of text.matchAll(pattern)) if (match[0].length > longest && (longest = match[0].length) > longPiece) break;
  if (longest <= longPiece) return encoding.encode(text, [], []);
  const out: number[] = [];
  let shortStart = 0;
  const flush = (to: number) => {
    if (to > shortStart) for (const token of encoding.encode(text.slice(shortStart, to), [], [])) out.push(token);
  };
  for (const match of text.matchAll(pattern)) {
    if (match[0].length <= longPiece) continue;
    flush(match.index);
    const bytes = utf8.encode(match[0]);
    const direct = rankMap.get(bytes.join(","));
    if (direct !== undefined) out.push(direct);
    else for (const token of heapMerge(bytes)) out.push(token);
    shortStart = match.index + match[0].length;
  }
  flush(text.length);
  return out;
}

export function countTokens(text: string): number {
  return encodeTokens(text).length;
}

export function tokenByteLength(token: number): number {
  const length = byteLengths[token];
  if (length === undefined) throw new Error(`Unknown token: ${token}`);
  return length;
}
