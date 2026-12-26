import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { convertV4MiniflareOptions, Miniflare, Response as Reply } from "miniflare";

// Node accepts redirect: "error" but Cloudflare throws without its flag, so only its own runtime can check this.
test("Cloudflare's runtime lets the server call Google, and still refuses redirects", async t => {
  const config = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  const runtime = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    compatibilityDate: config.match(/^compatibility_date = "(.+)"/m)[1],
    compatibilityFlags: JSON.parse(config.match(/^compatibility_flags = (.+)/m)[1]),
    outboundService: request => request.url.endsWith("/moved")
      ? new Reply(null, { status: 302, headers: { Location: "https://elsewhere.example/" } }) : new Reply("ok"),
    script: `export default { async fetch(request) {
      const call = path => fetch("https://google.example" + path, { redirect: "error" }).then(r => r.status, () => "refused");
      return Response.json([await call("/"), await call("/moved")]);
    } }`,
  }));
  t.after(() => runtime.dispose());
  assert.deepEqual(await (await runtime.dispatchFetch("https://worker.example/")).json(), [200, "refused"]);
});
