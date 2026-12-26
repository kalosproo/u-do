// Shared by the browser and the Worker. Only these five fields can reach storage.
export function scrubReport(raw, uid) {
  function clean(value, limit) {
    if (typeof value !== "string") return "";
    return (uid ? value.replaceAll(uid, "[account]") : value)
      .replace(/(https?:\/\/[^\s?#)]+)[?#][^\s)]*/gi, "$1")
      .replace(/\bBearer\s+[^\s,;)]+/gi, "Bearer [secret]")
      .replace(/\b(?:password|token|api[_-]?key|secret)\s*[:=]\s*[^\s,;)]+/gi, "[secret]")
      .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, "[token]")
      .replace(/[\w.%+-]{1,128}@[\w.-]+/g, "[email]")
      .replace(/\d{6,}/g, "[number]")
      .slice(0, limit);
  }
  const message = clean(raw?.message, 300).trim();
  if (!message) return null;
  return {
    message,
    stack: clean(raw.stack, 3000),
    source: clean(raw.source, 40) || "unknown",
    route: clean(raw.route, 200).split(/[?#]/)[0] || "/",
    userAgent: clean(raw.userAgent, 200),
  };
}
