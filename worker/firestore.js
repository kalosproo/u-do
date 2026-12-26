export const project = "u-do-0";
const base = "https://firestore.googleapis.com/v1/projects/" + project + "/databases/(default)/documents";
const operators = { "==": "EQUAL", ">=": "GREATER_THAN_OR_EQUAL", "<": "LESS_THAN" };

// Implement only the read operations used by computeOverview. No caller-supplied queries.
export function firestore(token, send = fetch) {
  async function read(path, body) {
    const response = await send(base + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!body && response.status === 404) return null;
    if (!response.ok) {
      const error = new Error("Firestore read unavailable");
      if (response.status === 403) error.code = "permission-denied";
      throw error;
    }
    return response.json();
  }

  function collection(collectionId, filters = []) {
    return {
      where(fieldPath, operator, input) {
        const value = input instanceof Date ? { timestampValue: input.toISOString() } : { stringValue: input };
        const fieldFilter = { field: { fieldPath }, op: operators[operator], value };
        return collection(collectionId, [...filters, { fieldFilter }]);
      },
      count() {
        return { async get() {
          const structuredQuery = { from: [{ collectionId }] };
          if (filters.length) structuredQuery.where = filters.length === 1
            ? filters[0] : { compositeFilter: { op: "AND", filters } };
          const rows = await read(":runAggregationQuery", {
            structuredAggregationQuery: { structuredQuery, aggregations: [{ alias: "total", count: {} }] },
          });
          const raw = rows.find(row => row.result)?.result?.aggregateFields?.total?.integerValue;
          if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error("Missing count");
          return { data: () => ({ count: Number(raw) }) };
        } };
      },
      doc(id) {
        return { async get() {
          const doc = await read("/" + collectionId + "/" + id);
          const price = doc?.fields?.priceMinor;
          return { exists: !!doc, data: () => ({
            priceMinor: price?.integerValue != null ? Number(price.integerValue) : price?.doubleValue,
            currency: doc?.fields?.currency?.stringValue,
          }) };
        } };
      },
    };
  }
  return { collection };
}
