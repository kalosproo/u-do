// How a document is stored, changed and searched, in the same JSON shape Firestore's REST API uses, so
// nothing that reads or writes U.Do's data had to change. Pure functions: the server runs them on its
// database and the app runs the same ones on its offline copy (src/services/offline.js).

export const ROOT = "projects/u-do-0/databases/(default)/documents";

/** A refusal the caller is told about, with the status Firestore would have used. */
export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const must = (valid, message, status = 400) => {
  if (!valid) throw new Refusal(status, message);
};
const has = (object, key) => Object.hasOwn(object, key);
const mapFields = value => value?.mapValue ? value.mapValue.fields ?? {} : null;

/** "2026-12-26T09:30:00.5+05:30" as UTC with six decimals, so two times compare as text. */
export function timestamp(input) {
  const [, whole, fraction = "", zone] =
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:\d\d)$/.exec(input) ?? [];
  const at = Date.parse(whole + zone);
  must(!Number.isNaN(at), "Invalid timestamp.");
  return new Date(at).toISOString().slice(0, 19) + "." + fraction.padEnd(6, "0").slice(0, 6) + "Z";
}

const goodName = name => name !== "" && !/^__.*__$/s.test(name);
const typed = type => value => {
  must(typeof value === type, `Expected a ${type}.`);
  return value;
};
const cleaners = {
  nullValue: () => null,
  booleanValue: typed("boolean"),
  integerValue: value => {
    must(/^-?\d{1,19}$/.test(value), "Invalid integer.");
    return String(value);
  },
  doubleValue: value => {
    must(typeof value === "number" || ["NaN", "Infinity", "-Infinity", "-0"].includes(value), "Invalid number.");
    return value;
  },
  timestampValue: timestamp,
  stringValue: typed("string"),
  bytesValue: typed("string"),
  referenceValue: typed("string"),
  geoPointValue: ({ latitude = 0, longitude = 0 }) =>
    ({ latitude: typed("number")(latitude), longitude: typed("number")(longitude) }),
  arrayValue: ({ values }, depth) => {
    must(values === undefined || Array.isArray(values), "Invalid list.");
    return values?.length ? { values: values.map(value => cleanValue(value, depth + 1)) } : {};
  },
  mapValue: ({ fields }, depth) => {
    const clean = cleanFields(fields, depth + 1);
    return Object.keys(clean).length ? { fields: clean } : {};
  },
};

/** Rebuilds a value from the kinds that exist, so nothing malformed is ever stored. */
function cleanValue(value, depth) {
  must(depth <= 20, "Too deeply nested.");
  must(value && typeof value === "object", "Invalid value.");
  const [kind, ...more] = Object.keys(value);
  must(!more.length && has(cleaners, kind) && (value[kind] !== null || kind === "nullValue"), "Invalid value.");
  return { [kind]: cleaners[kind](value[kind], depth) };
}
export function cleanFields(fields = {}, depth = 0) {
  must(fields && typeof fields === "object" && !Array.isArray(fields), "Invalid fields.");
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => {
    must(goodName(name), "Invalid field name.");
    return [name, cleanValue(value, depth)];
  }));
}

/** "projects/…/documents/users/a/tasks/b" as "users/a/tasks/b". */
export function pathOf(name) {
  must(typeof name === "string" && name.startsWith(ROOT + "/"), "Invalid document name.");
  const path = name.slice(ROOT.length + 1);
  const parts = path.split("/");
  must(parts.length % 2 === 0 && parts.every(part => goodName(part) && part !== "." && part !== "..") && path.length <= 1500,
    "Invalid document name.");
  return path;
}

/** The path and action in a Firestore address: "…/documents/users/a:runQuery" is users/a and runQuery. */
export function locate(pathname) {
  const start = pathname.replaceAll("%28", "(").replaceAll("%29", ")").split("/" + ROOT)[1];
  must(start !== undefined, "Invalid address.");
  const [, path, action = "get"] = /^\/?(.*?)(?::(\w+))?$/.exec(start);
  return { path: path.split("/").map(decodeURIComponent).join("/"), action };
}

/** "logs.`2026-12-26`" as ["logs", "2026-12-26"]. */
export function segments(path) {
  must(typeof path === "string" && path !== "", "Invalid field path.");
  const names = [];
  const next = /(?:`((?:[^`\\]|\\.)+)`|([^.`\\]+))(\.|$)/sy;
  for (let more = true; more;) {
    const found = next.exec(path);
    must(found, "Invalid field path.");
    names.push(found[1]?.replace(/\\(.)/gs, "$1") ?? found[2]);
    more = found[3] === ".";
  }
  must(names.every(goodName), "Invalid field path.");
  return names;
}

const valueAt = (fields, names) => names.reduce((inside, name, index) => {
  const map = index ? mapFields(inside) : inside;
  return map && has(map, name) ? map[name] : undefined;
}, fields);

/** A copy of `fields` with one path set, or removed when `value` is undefined. */
function withValue(fields, [name, ...rest], value) {
  if (!rest.length) {
    if (value !== undefined) return { ...fields, [name]: value };
    const { [name]: _gone, ...others } = fields;
    return others;
  }
  const inside = has(fields, name) ? mapFields(fields[name]) : null;
  if (!inside && value === undefined) return fields;
  const changed = withValue(inside ?? {}, rest, value);
  return { ...fields, [name]: { mapValue: Object.keys(changed).length ? { fields: changed } : {} } };
}

const isNumber = value => value?.integerValue !== undefined || value?.doubleValue !== undefined;
const toNumber = value => Number(value.integerValue ?? value.doubleValue);

function transformed(current, transform, time) {
  // Firestore's own server time is in whole milliseconds.
  if (transform.setToServerValue === "REQUEST_TIME") return { timestampValue: timestamp(time.slice(0, 23) + "Z") };
  const by = transform.increment && cleanValue(transform.increment, 0);
  must(isNumber(by), "Unsupported change.");
  if (!isNumber(current)) return by;
  const sum = toNumber(current) + toNumber(by);
  return current.integerValue !== undefined && by.integerValue !== undefined
    ? { integerValue: String(sum) } : { doubleValue: sum };
}

/** What a document looks like after one write: { fields, results }, or fields null when it is gone. */
export function applyWrite(before, write, time) {
  if (write.delete !== undefined) return { fields: null, results: [] };
  if (write.verify !== undefined) return { fields: before?.fields ?? null, results: [] };
  must(write.update, "Unsupported write.");
  const sent = cleanFields(write.update.fields);
  let fields = sent;
  if (write.updateMask) {
    fields = before?.fields ?? {};
    for (const path of write.updateMask.fieldPaths ?? []) {
      const names = segments(path);
      fields = withValue(fields, names, valueAt(sent, names));
    }
  }
  const results = (write.updateTransforms ?? []).map(transform => {
    const names = segments(transform.fieldPath);
    const value = transformed(valueAt(fields, names), transform, time);
    fields = withValue(fields, names, value);
    return value;
  });
  return { fields, results };
}

/** Throws unless the document is in the state the write was based on. */
export function checkPrecondition(before, { exists, updateTime } = {}) {
  must(exists !== true || before, "No document to update.", 404);
  must(exists !== false || !before, "The document already exists.", 409);
  must(updateTime === undefined || before?.updateTime === timestamp(updateTime),
    "The document has changed since it was read.", before ? 400 : 404);
}

const kinds = ["nullValue", "booleanValue", "integerValue", "timestampValue", "stringValue", "bytesValue",
  "referenceValue", "geoPointValue", "arrayValue", "mapValue"];
const kindOf = value => value.doubleValue !== undefined ? kinds.indexOf("integerValue") : kinds.indexOf(Object.keys(value)[0]);
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export function compare(a, b) {
  const kind = kindOf(a);
  if (kind !== kindOf(b)) return kind - kindOf(b);
  if (isNumber(a)) {
    const [x, y] = [toNumber(a), toNumber(b)];
    return Number.isNaN(x) || Number.isNaN(y) ? order(!Number.isNaN(x), !Number.isNaN(y)) : order(x, y);
  }
  const [x, y] = [a[kinds[kind]], b[kinds[kind]]];
  // shortcut: lists and maps get a fixed order but not Firestore's, fix if something ever sorts by one.
  return typeof x === "object" ? order(JSON.stringify(x), JSON.stringify(y)) : order(x, y);
}

const operators = {
  EQUAL: difference => difference === 0,
  LESS_THAN: difference => difference < 0,
  LESS_THAN_OR_EQUAL: difference => difference <= 0,
  GREATER_THAN: difference => difference > 0,
  GREATER_THAN_OR_EQUAL: difference => difference >= 0,
};
const reader = path => {
  if (path === "__name__") return doc => ({ referenceValue: doc.name });
  const names = segments(path);
  return doc => valueAt(doc.fields, names);
};
function test(filter) {
  if (filter.compositeFilter) {
    const { op, filters } = filter.compositeFilter;
    must(["AND", "OR"].includes(op) && Array.isArray(filters) && filters.length, "Unsupported filter.");
    const tests = filters.map(test);
    return doc => op === "AND" ? tests.every(passes => passes(doc)) : tests.some(passes => passes(doc));
  }
  const { field, op, value } = filter.fieldFilter ?? {};
  must(has(operators, String(op)), "Unsupported filter.");
  const read = reader(field?.fieldPath);
  const wanted = cleanValue(value, 0);
  return doc => {
    const found = read(doc);
    return found !== undefined && kindOf(found) === kindOf(wanted) && operators[op](compare(found, wanted));
  };
}
/** The single conditions that every result has to meet. */
export const required = filter => filter?.compositeFilter
  ? filter.compositeFilter.op === "AND" ? filter.compositeFilter.filters.flatMap(required) : []
  : filter?.fieldFilter ? [filter.fieldFilter] : [];

/** The order results come in, with the ones Firestore adds by itself spelled out. */
export function orders(query) {
  const wanted = (query.orderBy ?? []).map(({ field, direction }) =>
    ({ path: field?.fieldPath, down: direction === "DESCENDING" }));
  if (!wanted.length) {
    const range = required(query.where).find(({ op }) => op !== "EQUAL");
    if (range) wanted.push({ path: range.field?.fieldPath, down: false });
  }
  if (!wanted.some(({ path }) => path === "__name__")) wanted.push({ path: "__name__", down: wanted.at(-1)?.down ?? false });
  return wanted;
}

/**
 * Runs a Firestore "structured query" over documents. `inOrder` says they already arrive in the order
 * asked for, so reading stops as soon as there are enough.
 */
export function runQuery(docs, query, inOrder = false) {
  must(!query.offset && !query.findNearest, "Unsupported query.");
  const limit = query.limit?.value ?? query.limit ?? Infinity;
  must(limit === Infinity || (Number.isInteger(limit) && limit >= 0), "Invalid limit.");
  const passes = query.where ? test(query.where) : () => true;
  const sort = orders(query).map(({ path, down }) => ({ read: reader(path), sign: down ? -1 : 1 }));
  const edge = cursor => {
    if (!cursor) return null;
    const values = cursor.values?.map(value => cleanValue(value, 0));
    must(values?.length && values.length <= sort.length, "Invalid cursor.");
    return { before: cursor.before === true, values };
  };
  const [start, end] = [edge(query.startAt), edge(query.endAt)];
  const against = (keys, { values }) => {
    for (const [index, value] of values.entries()) {
      const difference = sort[index].sign * compare(keys[index], value);
      if (difference) return difference;
    }
    return 0;
  };
  const found = [];
  if (limit) {
    for (const doc of docs) {
      if (!passes(doc)) continue;
      const keys = sort.map(({ read }) => read(doc));
      if (keys.includes(undefined)) continue;
      if (start && against(keys, start) < (start.before ? 0 : 1)) continue;
      if (end && against(keys, end) > (end.before ? -1 : 0)) continue;
      found.push({ doc, keys });
      if (inOrder && found.length === limit) break;
    }
  }
  if (!inOrder) found.sort((a, b) => against(a.keys, { values: b.keys }));
  const select = query.select?.fields?.map(({ fieldPath }) => fieldPath).filter(path => path !== "__name__").map(segments);
  return found.slice(0, limit).map(({ doc }) => select ? {
    ...doc,
    fields: select.reduce((fields, names) => {
      const value = valueAt(doc.fields, names);
      return value === undefined ? fields : withValue(fields, names, value);
    }, {}),
  } : doc);
}

/** How many a "count" question found, in the shape Firestore answers it. */
export function countAnswer(aggregation, count) {
  const { aggregations } = aggregation;
  must(Array.isArray(aggregations) && aggregations.length && aggregations.every(one => one.count), "Unsupported count.");
  return Object.fromEntries(aggregations.map(({ alias }, index) =>
    [alias || "field_" + (index + 1), { integerValue: String(count) }]));
}
