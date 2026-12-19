import { createHash } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/**
 * Beta sign-ups: an email address and an optional note on what the person will use it for.
 * The owner reads them with scripts/beta-signups.ts and sends each person the start link by hand.
 * One object per address (keyed by a hash of it), so signing up twice updates instead of duplicating.
 * Addresses are never logged.
 */
export interface BetaSignup {
  email: string;
  use: string;
  lang: "en" | "ko";
  createdAt: string;
  updatedAt: string;
  invitedAt?: string;
  /** Effective date of the collection notice the person agreed to (see web/public/privacy.html). */
  consent?: string;
}

export type NewSignup = Pick<BetaSignup, "email" | "use" | "lang"> & { consent?: string };

/** Bump with the date whenever the notice beside the sign-up form or the privacy policy changes. */
export const CONSENT_VERSION = "2026-12-19";

export interface BetaStore {
  save(signup: NewSignup, now?: Date): Promise<"new" | "updated">;
  list(): Promise<BetaSignup[]>;
  markInvited(email: string, now?: Date): Promise<boolean>;
  remove(email: string): Promise<boolean>;
}

const label = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?";
// The local part: printable ASCII only, so no control characters reach the owner's terminal.
const emailPattern = new RegExp(`^[!#-'*+\\-.\\/-9=?A-Z^-~]{1,64}@${label}(?:\\.${label})+$`);

/** A normalised address, or undefined when it does not look like one. */
export function normaliseEmail(input: unknown) {
  if (typeof input !== "string") return undefined;
  const email = input.trim().toLowerCase();
  return email.length <= 254 && emailPattern.test(email) ? email : undefined;
}

/** Free text from the form, without control characters (they could drive the owner's terminal) and capped. */
export function cleanNote(input: unknown) {
  if (typeof input !== "string") return "";
  return input.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, 500);
}

export const signupKey = (email: string) => createHash("sha256").update(email).digest("hex").slice(0, 32);

const merge = (signup: NewSignup, before: BetaSignup | undefined, now: Date): BetaSignup => ({
  ...before, ...signup, createdAt: before?.createdAt ?? now.toISOString(), updatedAt: now.toISOString(),
});
const byDate = (a: BetaSignup, b: BetaSignup) => a.createdAt.localeCompare(b.createdAt);

export class MemoryBetaStore implements BetaStore {
  readonly signups = new Map<string, BetaSignup>();
  async save(signup: NewSignup, now = new Date()) {
    const key = signupKey(signup.email);
    const before = this.signups.get(key);
    this.signups.set(key, merge(signup, before, now));
    return before ? "updated" as const : "new" as const;
  }
  async list() {
    return [...this.signups.values()].sort(byDate);
  }
  async markInvited(email: string, now = new Date()) {
    const row = this.signups.get(signupKey(email));
    if (row) row.invitedAt = now.toISOString();
    return Boolean(row);
  }
  async remove(email: string) {
    return this.signups.delete(signupKey(email));
  }
}

type Command = GetObjectCommand | PutObjectCommand | ListObjectsV2Command | DeleteObjectCommand;
type Send = (command: Command) => Promise<unknown>;
const status = (error: unknown) => (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;

export class S3BetaStore implements BetaStore {
  private readonly send: Send;
  constructor(private readonly bucket: string, private readonly prefix: string, send?: Send, region?: string) {
    const client = send ? undefined : new S3Client({ region });
    this.send = send ?? (command => client!.send(command as GetObjectCommand));
  }

  private key = (email: string) => `${this.prefix}/${signupKey(email)}.json`;

  private async read(key: string): Promise<BetaSignup | undefined> {
    try {
      const out = await this.send(new GetObjectCommand({ Bucket: this.bucket, Key: key })) as { Body?: { transformToString(): Promise<string> } };
      return JSON.parse(await out.Body!.transformToString()) as BetaSignup;
    } catch (error) {
      if (status(error) === 404 || (error as { name?: string }).name === "NoSuchKey") return undefined;
      throw error;
    }
  }

  private put(key: string, row: BetaSignup, onlyIfNew = false) {
    return this.send(new PutObjectCommand({
      Bucket: this.bucket, Key: key, Body: JSON.stringify(row), ContentType: "application/json",
      ...(onlyIfNew ? { IfNoneMatch: "*" } : {}),
    }));
  }

  async save(signup: NewSignup, now = new Date()) {
    const key = this.key(signup.email);
    // Write only if new first, so a first sign-up never needs to read a missing object.
    try {
      await this.put(key, merge(signup, undefined, now), true);
      return "new" as const;
    } catch (error) {
      if (status(error) !== 412 && status(error) !== 409) throw error;
    }
    await this.put(key, merge(signup, await this.read(key), now));
    return "updated" as const;
  }

  async list() {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const page = await this.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: `${this.prefix}/`, ContinuationToken: token })) as
        { Contents?: { Key?: string }[]; NextContinuationToken?: string };
      keys.push(...(page.Contents ?? []).flatMap(item => item.Key?.endsWith(".json") ? [item.Key] : []));
      token = page.NextContinuationToken;
    } while (token);
    const rows = await Promise.all(keys.map(key => this.read(key)));
    return rows.filter((row): row is BetaSignup => Boolean(row)).sort(byDate);
  }

  async markInvited(email: string, now = new Date()) {
    const key = this.key(email);
    const row = await this.read(key);
    if (!row) return false;
    await this.put(key, { ...row, invitedAt: now.toISOString() });
    return true;
  }

  async remove(email: string) {
    const key = this.key(email);
    if (!await this.read(key)) return false;
    await this.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    return true;
  }
}

/** S3 when the Amplify integration is connected, otherwise in memory (local development). */
export function betaStoreFromEnv(env = process.env): BetaStore {
  const bucket = env.USAGE_BUCKET_NAME;
  if (!bucket) return new MemoryBetaStore();
  const environment = (env.AMPLIFY_ENVIRONMENT_NAME ?? "local").replace(/[^\w-]/g, "");
  return new S3BetaStore(bucket, `beta/${environment}`, undefined, env.USAGE_BUCKET_REGION);
}
