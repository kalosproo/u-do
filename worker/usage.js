import { googleFetch } from "./google.js";
import { refreshUsage } from "./usageCore.js";

export function syncUsage(request, env, claims) {
  return refreshUsage(request, claims, (url, init) => googleFetch(env, url, init));
}
