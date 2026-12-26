const WORKER = "https://udo-admin-api.udo-admin-worker.workers.dev/askAssistant";
const EMULATOR = "http://127.0.0.1:5001/u-do-0/us-central1/askAssistant";
const SIGN_IN = "Sign in to use the assistant.";

const messages = {
  "functions/unauthenticated": SIGN_IN,
  "functions/resource-exhausted": "The assistant is busy or you've used it a lot recently. Try again shortly.",
  "functions/failed-precondition": "The assistant isn't set up on this deployment yet.",
  "functions/invalid-argument": "That request was too large for the assistant.",
};

function failure(message) {
  return Object.assign(new Error(message), { assistant: true });
}

// This grant lives only in memory and applies to one Firebase sign-in. It
// covers follow-up reads in the same session, including multi-step requests.
export function createAssistant({ auth, announceLimit, emulator, app, origin }) {
  const endpoint = emulator ? EMULATOR : app ? WORKER
    : origin === "https://u-do-sigma.vercel.app" ? "/api/askAssistant" : null;
  const provider = emulator ? "Groq via the local Firebase emulator" : "Cloudflare Workers AI";
  let approvedUser;

  return async function ask(prompt) {
    const user = auth.currentUser;
    if (!user) {
      approvedUser = null;
      throw failure(SIGN_IN);
    }
    if (!endpoint) throw failure(messages["functions/failed-precondition"]);
    if (user !== approvedUser) {
      approvedUser = null;
      const accepted = window.confirm(
        "Allow " + provider + " to process AI requests for this account until reload or sign-out?\n\n" +
        "The assistant, quick capture and planner can send your prompts and workspace data, " +
        "including tasks, notes, schedules and financial records. Follow-up requests may include more data.\n\n" +
        "Choose OK to allow this or Cancel to send nothing."
      );
      if (!accepted) throw failure("Cancelled. No assistant data was sent.");
      approvedUser = user;
    }

    try {
      const token = await user.getIdToken();
      if (auth.currentUser !== user) throw failure(SIGN_IN);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(emulator ? { data: { prompt } } : { prompt, consent: true }),
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(120_000),
      });
      const data = await response.json();
      if (auth.currentUser !== user) throw failure(SIGN_IN);
      if (!response.ok || data?.error) {
        const error = emulator ? data?.error : data;
        const limit = emulator ? error?.details?.limit : error?.limit;
        const message = emulator ? error?.message : error?.error;
        if (limit && typeof message === "string" && message) {
          announceLimit(message);
          throw failure(message);
        }
        const code = emulator
          ? "functions/" + String(error?.status).toLowerCase().replaceAll("_", "-")
          : error?.code;
        if (Object.hasOwn(messages, code)) throw failure(messages[code]);
        throw new Error();
      }
      const text = emulator ? data?.result?.text : data?.text;
      if (typeof text !== "string") throw new Error();
      return text;
    } catch (error) {
      if (error?.assistant) throw error;
      throw failure("The assistant could not be reached. Try again in a moment.");
    }
  };
}

// Preserve the existing entry point for all four features. No model key is
// present in the client. Configure local dependencies only on first use.
let assistant;
export async function askGroq(prompt) {
  if (!assistant) {
    const [{ auth }, { announceLimit }] = await Promise.all([import("./firebase"), import("./planLimits")]);
    assistant ??= createAssistant({
      auth, announceLimit,
      emulator: import.meta.env.VITE_USE_EMULATORS === "true",
      app: import.meta.env.MODE === "app",
      origin: window.location.origin,
    });
  }
  return assistant(prompt);
}
