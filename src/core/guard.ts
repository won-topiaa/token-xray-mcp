import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Hosted mode: only public internet addresses on the default web ports may be fetched. */
export const publicOnly = () => /^(?:1|true|yes|on)$/i.test(process.env.TOKEN_XRAY_PUBLIC_ONLY ?? "");

export class BlockedAddressError extends Error {}

const v4 = (ip: string) => ip.split(".").reduce((n, part) => n * 256 + Number(part), 0);
const v4Blocks: [string, number][] = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16],
  ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

function expand6(ip: string) {
  let text = ip.toLowerCase().split("%")[0];
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const n = v4(tail[1]);
    text = text.slice(0, -tail[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, rest] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = rest === undefined ? [] : rest ? rest.split(":") : [];
  const fill = rest === undefined ? [] : Array(8 - left.length - right.length).fill("0");
  return [...left, ...fill, ...right].map(part => parseInt(part || "0", 16));
}

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const n = v4(ip);
    return v4Blocks.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits)));
  }
  if (isIP(ip) !== 6) return true;
  const g = expand6(ip);
  if (g.slice(0, 5).every(x => x === 0) && (g[5] === 0xffff || g[5] === 0)) {
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d), including :: and ::1.
    return isPrivateAddress(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateAddress(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  return (g[0] & 0xfe00) === 0xfc00 // unique local
    || (g[0] & 0xffc0) === 0xfe80 // link local
    || (g[0] & 0xff00) === 0xff00 // multicast
    || (g[0] === 0x2001 && g[1] === 0x0db8) // documentation
    || (g[0] === 0x2002); // 6to4 can wrap any IPv4 address
}

/** Throws unless every address the host resolves to is public and the port is 80 or 443. */
export async function assertPublicUrl(url: URL, resolve: (host: string) => Promise<{ address: string }[]>
  = host => lookup(host, { all: true, verbatim: true })) {
  if (url.port && !["80", "443"].includes(url.port)) throw new BlockedAddressError("Only ports 80 and 443 are allowed");
  if (url.username || url.password) throw new BlockedAddressError("URLs with credentials are not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw new BlockedAddressError("Private hosts are not allowed");
  const addresses = isIP(host) ? [{ address: host }] : await resolve(host);
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new BlockedAddressError("Private or reserved addresses are not allowed");
  }
}
