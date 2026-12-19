// Beta sign-ups, for the owner: list them, print a ready-to-send invite, mark who was invited, delete on request.
//
//   npm run beta                         people who have not been sent the link yet
//   npm run beta -- --all                everyone, invited or not
//   npm run beta -- --invite             the same list, each with an email you can copy and send
//   npm run beta -- --sent a@b.com       record that a@b.com was sent the link
//   npm run beta -- --delete a@b.com     delete a sign-up (when someone asks to be removed)
//   npm run beta -- --csv                CSV of everyone
//   add --env preview to use the preview environment's list (default production); --site overrides the link
//
// Uses your own AWS credentials (aws login). The bucket comes from the Amplify integration
// `usage_counters`; set TOKEN_XRAY_BUCKET / TOKEN_XRAY_REGION to skip that lookup.
import { execFileSync } from "node:child_process";
import { cleanNote, normaliseEmail, S3BetaStore, type BetaSignup } from "../src/web/beta.js";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const env = option("--env") ?? "production";
const sites: Record<string, string> = {
  production: "https://token-xray.amplify.app",
  preview: "https://preview-cfo4--token-xray.amplify.app",
};
const site = option("--site") ?? sites[env];

function bucketFromIntegration() {
  const out = execFileSync("aws", ["amplifygen3", "integration", "get", "--name", "usage_counters", "--output", "json"],
    { encoding: "utf8", env: { ...process.env, AWS_AMPLIFY_TELEMETRY: "0" } });
  const vars = (JSON.parse(out) as { EnvironmentVariables: { Key: string; Value: string }[] }).EnvironmentVariables;
  const value = (key: string) => vars.find(v => v.Key === key)?.Value;
  return { bucket: value("BUCKET_NAME"), region: value("BUCKET_REGION") };
}

const found = process.env.TOKEN_XRAY_BUCKET
  ? { bucket: process.env.TOKEN_XRAY_BUCKET, region: process.env.TOKEN_XRAY_REGION }
  : bucketFromIntegration();
if (!found.bucket) throw new Error("No bucket: connect the usage_counters integration or set TOKEN_XRAY_BUCKET");
const store = new S3BetaStore(found.bucket, `beta/${env}`, undefined, found.region ?? "ap-southeast-2");

function address(flag: string) {
  const email = normaliseEmail(option(flag));
  if (!email) throw new Error(`${flag} needs an email address`);
  return email;
}

function invite(row: BetaSignup) {
  const link = `${site ?? "<site>"}/start?lang=${row.lang}`;
  return row.lang === "ko" ? [
    "제목: Token X-Ray 베타 연결 안내",
    "",
    "안녕하세요, Token X-Ray 베타에 신청해 주셔서 감사합니다.",
    "",
    "아래 링크를 열면 연결 방법이 순서대로 나옵니다. 3분이면 됩니다.",
    link,
    "",
    "Claude Code, Cursor 등 MCP를 지원하는 도구라면 주소 하나만 넣으면 되고, 설치나 가입은 필요 없습니다.",
    "써 보시고 불편한 점이나 좋았던 점을 이 메일에 답장으로 알려 주시면 큰 도움이 됩니다.",
    "",
    "감사합니다.",
    "",
    "--",
    "Token X-Ray 베타에 신청하신 분께만 보내는 안내 메일입니다. 신청 정보 삭제를 원하시면 이 메일에 답장해 주세요.",
    `개인정보 처리방침: ${site ?? "<site>"}/privacy · 이용약관: ${site ?? "<site>"}/terms`,
  ] : [
    "Subject: Your Token X-Ray beta link",
    "",
    "Hi, thanks for signing up for the Token X-Ray beta.",
    "",
    "This page walks you through connecting it; it takes about three minutes:",
    link,
    "",
    "Any MCP client (Claude Code, Cursor and others) needs just one URL: no install, no account.",
    "Replies to this email with anything that worked or didn't are very welcome.",
    "",
    "Thanks!",
    "",
    "--",
    "You are getting this because you signed up for the Token X-Ray beta. Reply to this email to have your details deleted.",
    `Privacy policy: ${site ?? "<site>"}/privacy · Terms: ${site ?? "<site>"}/terms`,
  ];
}

// Times in this computer's time zone.
const when = (iso?: string) => iso ? new Date(iso).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }) : "";
// Stored text is cleaned on the way in; clean it again on the way out in case of older rows.
// A leading = + - @ would make a spreadsheet run the cell as a formula, so those get a quote mark.
const quote = (value: string) => {
  const safe = cleanNote(value).replace(/^[=+\-@]/, "'$&");
  return `"${safe.replaceAll('"', '""')}"`;
};

if (args.includes("--sent")) {
  const email = address("--sent");
  console.log(await store.markInvited(email) ? `Marked as invited: ${email}` : `No sign-up for ${email}`);
} else if (args.includes("--delete")) {
  const email = address("--delete");
  console.log(await store.remove(email) ? `Deleted: ${email}` : `No sign-up for ${email}`);
} else if (args.includes("--csv")) {
  console.log("email,created_at,lang,invited_at,use");
  for (const row of await store.list()) {
    console.log([row.email, row.createdAt, row.lang, row.invitedAt ?? "", row.use].map(quote).join(","));
  }
} else {
  const all = await store.list();
  const rows = args.includes("--all") ? all : all.filter(row => !row.invitedAt);
  const waiting = all.filter(row => !row.invitedAt).length;
  console.log(`${env}: ${all.length} sign-up(s), ${waiting} not yet invited${args.includes("--all") ? "" : " (shown below)"}\n`);
  for (const row of rows) {
    console.log(`${when(row.createdAt)}  ${row.lang}  ${row.email}${row.invitedAt ? `  (invited ${when(row.invitedAt)})` : ""}`);
    if (row.use) console.log(`    ${cleanNote(row.use).replace(/\s+/g, " ")}`);
    if (args.includes("--invite")) {
      console.log(`\n    To: ${row.email}\n${invite(row).map(line => `    ${line}`).join("\n")}\n`);
      console.log(`    After sending: npm run beta -- --sent ${row.email}${env === "production" ? "" : ` --env ${env}`}\n`);
    }
  }
}
