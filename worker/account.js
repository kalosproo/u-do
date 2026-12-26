import { googleFetch } from "./google.js";
import { eraseCalendar } from "./calendar.js";
import { runAccount } from "./accountCore.js";

export function handleAccount(request, env, claims) {
  return runAccount(request, claims, (url, init) => googleFetch(env, url, init), async uid => {
    await eraseCalendar(env, uid);
    const response = await env.AI_METER.getByName(uid).fetch("https://meter.internal/erase", { method: "DELETE" });
    if (response.status !== 204) throw new Error("Unable to clear usage.");
  });
}
