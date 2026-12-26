# U.Do Cloudflare migration handoff for Claude

## Production baseline

- Repository is kalosproo/u-do. Consumer and admin sites deploy from main through Vercel.
- Firebase project u-do-0 remains on Spark. Identity Platform was enabled under explicit Spark-only approval. The daily authentication limit is 3,000 active users.
- PR #112 released the refreshed sites and Android download. Firestore indexes were deployed separately. Firebase Cloud Functions deployment was blocked by the Blaze requirement.
- PR #113 moved admin identity and dashboard aggregation to Cloudflare. PR #114 moved login preflight, crash reporting and consent-gated Workers AI. Both production builds succeeded. Protected routes returned 401 without a Firebase session. A synthetic login preflight returned 200.
- Rahul and Haneesh received verified owner and admin claims respectively. TOTP was enabled through Google Cloud Shell. The deployed Firestore rules were patched from their live revision to require TOTP for admins, preserving unrelated live rules. The repository version has additional differences. Confirm the live revision before replacing the full file.
- Each administrator enrolls their own authenticator at https://u-do-admin.vercel.app/sign-in. Enrollment and a complete authenticated production session were still unverified at the previous checkpoint.

## Remaining migration implementation

The complete-worker-migration branch integrates the following. The Worker test suite covers simulated requests. Treat production activation and feature verification as separate steps.

| Area | Implementation and limits |
| --- | --- |
| Calendar | Opt-in Cloudflare snapshot with rotating private ICS URL. Sync runs while the user is signed in. The snapshot expires 30 days after its last refresh. |
| Usage | Signed-in refresh reconciles Firestore counters and initializes missing billing records. It does not reproduce every Firebase background event or synthesize activity history. |
| Push | FCM test delivery and a 30-minute scheduled job. The job rotates through up to four subscriptions each run, so delivery latency increases with subscriptions. |
| Account operations | Remote sign-out invalidates existing refresh sessions. Deletion requires fresh authentication and typed confirmation, runs in bounded batches, and blocks admin accounts and accounts with subscription history. |
| Admin management | Role-checked and audited management routes. Read-only mode remains available without configured Google access. Billing backfill is paginated. |
| Email | Optional Resend account mail and opt-in digests. Native Firebase verification and password-reset mail remain the default. Provider setup and live tests are pending. |
| Payments | Optional Razorpay checkout, cancellation, webhooks and overdue checks. Requires test-mode verification, keys and an existing priced plan. Ambiguous checkout failures need reconciliation. |

## Deployment and credentials

- Worker configuration is in worker/wrangler.toml. Vercel API rewrites are in the root and admin vercel.json files. Durable Object migration v2 adds calendar and mail storage. The web entry point mounts calendar and usage sync.
- The approved Google identity is udo-workers@u-do-0.iam.gserviceaccount.com. It needs project-scoped Firestore data access, Firebase authentication administration and FCM sending. Its credential belongs in the encrypted GOOGLE_SERVICE_ACCOUNT Worker secret. Never paste it into chat, source control or logs.
- Keep EMAIL_ENABLED and PAYMENTS_ENABLED unset until the relevant provider is explicitly configured and verified. Email needs a verified sender and Resend credentials. Razorpay needs test credentials, seller details and a priced provider plan.
- Run npm test in worker, npm run check in worker, root and admin lint and builds, and GitHub CI. Verify both Vercel release checks. Exercise admin and consumer routes with an authorized test account before claiming production parity. Use simulated account deletion and provider calls.

## Validation checkpoint

The migration passed 53 Worker tests and Wrangler dry-run bundling. The consumer production build passed after restoring lockfile dependencies. No real account deletion or outbound provider transaction was performed during tests.
