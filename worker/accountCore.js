import { project } from "./firestore.js";

const root = "projects/" + project + "/databases/(default)/documents";
const fs = "https://firestore.googleapis.com/v1/" + root;
const accounts = "https://identitytoolkit.googleapis.com/v1/projects/" + project + "/accounts:";
const workspace = ["tasks", "planner", "expenses", "habits", "focus", "exams", "classes", "grades", "prefs"];
const profile = ["shared", "requests", "outgoing", "friends", "studyInvites"];
const owned = ["billing", "consents", "pushSubscriptions", "usageCounters", "aiUsage", "errorRate",
  "emailPrefs", "calendarFeeds", "profiles", "users", "workerPushTests"];

const reply = (status, body) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (status, error, code = "unavailable") => reply(status, { error, code: "functions/" + code });
const valid = id => typeof id === "string" && id.length > 0 && !id.includes("/") && id !== "." && id !== "..";
function check(value) {
  if (!value) throw new Error("Account operation incomplete");
}

export async function runAccount(request, claims, send, erase) {
  const uid = claims?.sub;
  const operation = new URL(request.url).pathname;
  const deleting = operation === "/deleteMyAccount";
  if (request.method !== "POST" || (!deleting && operation !== "/signOutEverywhere"))
    return fail(405, "Invalid operation.");
  if (!valid(uid)) return fail(401, "Sign in again.", "unauthenticated");
  const now = Math.floor(Date.now() / 1000);
  if (deleting) {
    if (!Number.isInteger(claims.auth_time) || now - claims.auth_time > 300 || claims.auth_time > now)
      return fail(403, "Please confirm your identity again.", "failed-precondition");
    if ((await request.json().catch(() => null))?.confirm !== "DELETE")
      return fail(400, "Confirm deletion first.", "invalid-argument");
  }

  async function post(url, body) {
    const res = await send(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    check(res.ok);
    return res.json();
  }
  async function query(collectionId, { parent = "", field, group = false, limit = 80, select = ["__name__"] } = {}) {
    const path = parent ? "/" + parent.split("/").map(encodeURIComponent).join("/") : "";
    const rows = await post(fs + path + ":runQuery", { structuredQuery: {
      select: { fields: select.map(fieldPath => ({ fieldPath })) },
      from: [{ collectionId, allDescendants: group }], limit,
      where: field ? { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: { stringValue: uid } } } : undefined,
    } });
    check(Array.isArray(rows) && rows.length && rows.every(row => row.document || row.readTime));
    return rows.filter(row => row.document).map(({ document }) => {
      check(document.name.startsWith(root + "/") && document.updateTime);
      const path = document.name.slice(root.length + 1);
      const parts = path.split("/");
      check(parts.every(valid) && parts.at(-2) === collectionId);
      if (group) check(parts.length === 4 && parts[0] === (collectionId === "members" ? "rooms" : "profiles"));
      else check(parts.slice(0, -2).join("/") === parent);
      return { path, id: parts.at(-1), fields: document.fields, updateTime: document.updateTime };
    });
  }

  try {
    const identity = await post(accounts + "lookup", { localId: [uid] });
    const user = identity.users?.[0];
    if (!user || user.localId !== uid || user.disabled || !(claims.auth_time >= Number(user.validSince || 0)))
      return fail(401, "Sign in again.", "unauthenticated");
    if (!deleting) {
      await post(accounts + "update", { localId: uid, validSince: String(now) });
      return reply(200, { ok: true });
    }
    const custom = JSON.parse(user.customAttributes || "{}");
    if (custom.admin || custom.adminRole || claims.admin || claims.adminRole)
      return fail(403, "An owner must remove your admin access before deletion.", "permission-denied");

    // Subscription cancellation is unavailable on this deployment. Never
    // remove payment pointers or begin erasure if cancellation might be needed.
    const billing = await send(fs + "/billing/" + encodeURIComponent(uid), { method: "GET" });
    check(billing.ok || billing.status === 404);
    const bill = billing.ok ? await billing.json() : null;
    if (bill) check(bill.updateTime);
    const fields = bill?.fields || {};
    if (fields.planId?.stringValue === "pro" || fields.subscriptionId?.stringValue || fields.subscriptionStatus?.stringValue ||
        (await query("subscriptions", { field: "uid", limit: 1 })).length)
      return fail(409, "Subscription cancellation is unavailable. Please contact support before deleting this account.", "payment-blocked");

    // Each confirmed POST drains one bounded batch. The next call re-queries
    // remaining records instead of trusting a client-supplied document path.
    const writes = new Map();
    function remove(path, currentDocument) {
      check(path.split("/").every(valid));
      if (!writes.has(path) || currentDocument) writes.set(path, { delete: root + "/" + path, currentDocument });
    }
    function removeDoc(doc) {
      remove(doc.path, { updateTime: doc.updateTime });
    }
    async function commit() {
      check(writes.size && writes.size <= 450);
      await post(fs + ":commit", { writes: [...writes.values()] });
      return reply(202, { pending: true });
    }

    // Keep legacy room parents until all nested children are gone.
    const [room] = await query("rooms", { field: "host", limit: 1, select: ["host", "invited"] });
    if (room) {
      const [link] = await query("links", { parent: room.path, limit: 1 });
      if (link) {
        const ice = await query("ice", { parent: link.path });
        ice.forEach(removeDoc);
        if (!ice.length) removeDoc(link);
      } else {
        const members = await query("members", { parent: room.path });
        members.forEach(removeDoc);
        if (!members.length) {
          const invited = room.fields?.invited?.arrayValue?.values || [];
          for (const entry of invited.slice(0, 80)) {
            check(valid(entry.stringValue));
            remove("profiles/" + entry.stringValue + "/studyInvites/" + room.id);
          }
          if (invited.length <= 80) removeDoc(room);
          else writes.set(room.path, {
            update: {
              name: root + "/" + room.path,
              fields: { invited: { arrayValue: { values: invited.slice(80) } } },
            },
            updateMask: { fieldPaths: ["invited"] },
            currentDocument: { updateTime: room.updateTime },
          });
        }
      }
      return commit();
    }

    const sources = [
      ...workspace.map(name => [name, { parent: "users/" + uid }]),
      ...profile.map(name => [name, { parent: "profiles/" + uid }]),
      ...["requests", "outgoing", "members"].map(name => [name, { field: "uid", group: true }]),
      ...["usernames", "inviteCodes", "activityEvents"].map(name => [name, { field: "uid" }]),
    ];
    for (const [name, options] of sources) {
      const docs = await query(name, options);
      for (const doc of docs) {
        removeDoc(doc);
        if (name === "friends") remove("profiles/" + doc.id + "/friends/" + uid);
      }
      if (writes.size >= 80) break;
    }
    if (writes.size) return commit();

    await erase(uid);
    for (const name of owned) {
      if (name !== "billing") remove(name + "/" + uid);
      else if (bill) remove("billing/" + uid, { updateTime: bill.updateTime });
    }
    await commit();
    await post(accounts + "delete", { localId: uid });
    return reply(200, { ok: true });
  } catch {
    return fail(503, deleting ? "Account deletion is incomplete. Confirm again to resume or contact support."
      : "Could not sign out other devices. Try again.");
  }
}
