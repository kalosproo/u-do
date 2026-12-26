import { googleFetch } from "./google.js";
import { pushService } from "./pushService.js";

export const testPush = (request, env, uid) =>
  pushService((url, init) => googleFetch(env, url, init)).test(uid);

export const scheduledPush = (env, ctx) =>
  pushService((url, init) => googleFetch(env, url, init)).run(ctx?.scheduledTime ?? Date.now());
