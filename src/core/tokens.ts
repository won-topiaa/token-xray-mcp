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

export function encodeTokens(text: string): number[] {
  return encoding.encode(text, [], []);
}

export function countTokens(text: string): number {
  return encodeTokens(text).length;
}

export function tokenByteLength(token: number): number {
  const length = byteLengths[token];
  if (length === undefined) throw new Error(`Unknown token: ${token}`);
  return length;
}
