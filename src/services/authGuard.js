const WORKER = "https://udo-admin-api.udo-admin-worker.workers.dev/authorizeAuthAttempt";
const PROXY = "/api/authorizeAuthAttempt";
const EMULATOR = "http://127.0.0.1:5001/u-do-0/us-central1/authorizeAuthAttempt";
const DEVICE_KEY = "u_do_device";

/**
 * A stable-ish id for this browser, so the per-device count means something.
 *
 * Not an identifier we treat as trustworthy: anyone can clear it, and the
 * server counts by IP and email as well for exactly that reason. It exists to
 * catch the ordinary case, not a determined attacker.
 */
const deviceId = () => {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    // Private mode, blocked storage. The other two counters still apply.
    return "unknown-device";
  }
};

/** What the server's policy codes mean to a person trying to sign in. */
const POLICY_MESSAGE = {
  RATE_LIMITED: "Too many attempts from here. Wait about fifteen minutes and try again.",
  DISPOSABLE_EMAIL_BLOCKED: "That email provider isn't accepted. Use a different address.",
  DOMAIN_NOT_ALLOWED: "That email domain isn't accepted here.",
  INVALID_EMAIL: "Enter a valid email address.",
};

function post(url, data) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(3500),
  });
}

async function check(data, emulator) {
  // The local Firebase callable expects a data envelope. Never send emulator
  // attempts to production, even when the local server is down.
  if (emulator) return post(EMULATOR, { data });
  try {
    return await post(WORKER, data);
  } catch (error) {
    // Only retry a transport failure. An HTTP denial already counted the attempt.
    if (import.meta.env?.MODE === "app" || !globalThis.location?.hostname.endsWith(".vercel.app")) throw error;
    return post(PROXY, data);
  }
}

// Firebase Auth still enforces its own limits when this optional check is down.
export const authorizeAttempt = async ({ email, mode }) => {
  const emulator = import.meta.env?.VITE_USE_EMULATORS === "true";
  let data;
  try {
    const response = await check({ email, mode, deviceId: deviceId() }, emulator);
    data = await response.json();
    if (response.ok && (emulator ? data?.result?.ok : data?.ok) === true) return;
  } catch {
    console.warn("authorizeAttempt: the check could not be reached");
    return;
  }

  const policyCode = emulator ? data?.error?.details?.policyCode : data?.policyCode;
  if (policyCode) {
    const refusal = new Error(Object.hasOwn(POLICY_MESSAGE, policyCode)
      ? POLICY_MESSAGE[policyCode] : "That attempt was refused.");
    refusal.policyCode = policyCode;
    throw refusal;
  }

  if (emulator && data?.error?.status === "FAILED_PRECONDITION") {
    throw new Error(data.error.message || "That attempt was refused.");
  }
  console.warn("authorizeAttempt: the check returned no decision");
};
