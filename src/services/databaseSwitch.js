export const ADDRESS = import.meta.env.MODE === "app"
  ? "https://udo-admin-api.udo-admin-worker.workers.dev/database" : "/api/database";

const KEY = "u_do_database";
const kept = () => {
  try {
    return localStorage.getItem(KEY) === "cloudflare";
  } catch {
    return false;
  }
};
export const onCloudflare = kept();

/** Opens the page again on the other database. Not when the choice can't be kept, which would never end. */
export function changeDatabase(on) {
  try {
    if (on) localStorage.setItem(KEY, "cloudflare");
    else localStorage.removeItem(KEY);
  } catch {
    return;
  }
  if (kept() === on) window.location.reload();
}

/** Until the switch: is it on yet? Only our database itself answers an empty question this way. */
export async function lookForSwitch() {
  if (document.visibilityState !== "visible") return;
  try {
    const response = await fetch(ADDRESS, { method: "POST", credentials: "omit", redirect: "error", body: "{}" });
    if (response.status === 400 && (await response.json()).error.status === "INVALID_ARGUMENT") changeDatabase(true);
  } catch {
    /* No internet, or a server from before the switch existed. Firebase stays. */
  }
}
