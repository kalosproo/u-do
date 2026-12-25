// The account emails against the Auth + Firestore emulators:  npm run test:functions
process.env.RESEND_API_KEY = "test-key";
process.env.EMAIL_FROM = "U.Do <hello@example.com>";
import { getAuth } from "firebase-admin/auth";
import "./src/firebaseAdmin.js";
import { sendAccountEmail } from "./src/email/accountEmail.js";

const out = []; const check = (n, ok, d = "") => out.push({ n, ok: !!ok, d });

// Stands in for Resend, and keeps what it was asked to send.
const mail = []; let up = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (!String(url).startsWith("https://api.resend.com/")) return realFetch(url, options);
  if (!up) return new Response("down", { status: 503 });
  mail.push(JSON.parse(options.body));
  return new Response("{}", { status: 200 });
};
const run = Date.now();
const ask = async (data, uid = null, ip = `ip-${run}`) => {
  try {
    return await sendAccountEmail.run({ auth: uid ? { uid, token: {} } : null, data, rawRequest: { headers: { "x-forwarded-for": ip } } });
  } catch (error) {
    return { code: error.code, policy: error.details?.policyCode };
  }
};
const user = (name, more = {}) => getAuth().createUser({ email: `${name}-${run}@example.com`, password: "secret123", ...more });

check("1. an unknown kind of email is refused", (await ask({ kind: "promo" })).code === "invalid-argument");
check("2. confirming needs a signed-in account", (await ask({ kind: "confirm" })).code === "unauthenticated");

const ana = await user("ana");
process.env.EMAIL_FROM = "";
check("3. not set up: says so, so the app falls back to Firebase", (await ask({ kind: "reset", email: ana.email })).sent === false && !mail.length);
process.env.EMAIL_FROM = "U.Do <hello@example.com>";

let res = await ask({ kind: "reset", email: `  ${ana.email.toUpperCase()} ` });
check("4. a reset goes to that account, with a reset link in both versions",
  res.sent && mail.length === 1 && mail[0].to[0] === ana.email && mail[0].text.includes("mode=resetPassword") && mail[0].html.includes("mode=resetPassword"), JSON.stringify(mail[0]?.to));
check("5. ...and no unsubscribe header, because it isn't a newsletter", !mail[0].headers);

res = await ask({ kind: "reset", email: `nobody-${run}@example.com` });
check("6. an address with no account gets the same answer and no email", res.sent === true && mail.length === 1);

const ben = await user("ben");
res = await ask({ kind: "confirm", email: ana.email }, ben.uid);
check("7. confirming only ever writes to the caller's own address", res.sent && mail.length === 2 && mail[1].to[0] === ben.email && mail[1].text.includes("mode=verifyEmail"), JSON.stringify(mail[1]?.to));

const cat = await user("cat", { emailVerified: true });
check("8. an address already confirmed isn't written to again", (await ask({ kind: "confirm" }, cat.uid)).sent && mail.length === 2);
const dan = await user("dan", { disabled: true });
check("9. nor is a disabled account", (await ask({ kind: "reset", email: dan.email })).sent && mail.length === 2);

for (let i = 0; i < 4; i += 1) await ask({ kind: "reset", email: ana.email }, null, `ip-${run}-${i}`);
res = await ask({ kind: "reset", email: ana.email }, null, `ip-${run}-x`);
check("10. a sixth email to one address in fifteen minutes is refused, from anywhere", res.policy === "RATE_LIMITED" && mail.length === 6, `${res.policy} ${mail.length}`);

up = false;
res = await ask({ kind: "confirm" }, ben.uid);
check("11. the sender being down hands over to Firebase", res.sent === false && mail.length === 6, JSON.stringify(res));

for (const r of out) console.log(`${r.ok ? "  PASS" : "  FAIL"}  ${r.n}${!r.ok && r.d ? "\n        " + r.d : ""}`);
console.log(`\n${out.filter((r) => r.ok).length} passed, ${out.filter((r) => !r.ok).length} failed`);
process.exit(out.every((r) => r.ok) ? 0 : 1);
