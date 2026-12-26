import { applyWrite, checkPrecondition, pathOf, Refusal, ROOT, runQuery, timestamp } from "../../worker/documents.js";

// The Android app opens and saves with no internet. This keeps the account's data as the server last sent
// it, plus the changes still waiting to be sent, and answers from the two when the server can't be reached.

const now = () => timestamp(new Date().toISOString());
const above = path => path.slice(0, path.lastIndexOf("/"));
const target = write => pathOf(write.update?.name ?? write.delete ?? write.verify);

/** Nothing is wrong with the request, the server just can't be reached. */
export const unreachable = answer => !answer || answer.status === 429 || answer.status >= 500;

/** Sending one of these twice would count twice or be refused, so it carries an id the server remembers. */
export const onlyOnce = writes => writes.some(({ updateTransforms = [], currentDocument }) =>
  currentDocument?.exists === false || updateTransforms.some(change => change.increment));

// Claiming a username, or anything decided from what was just read, can't wait for the internet.
const canWait = writes => writes.every(write => write.verify === undefined && !write.currentDocument?.updateTime &&
  (write.currentDocument?.exists !== false || target(write).startsWith("users/")));

function change(docs, write, time) {
  const path = target(write);
  const before = docs.get(path) ?? null;
  const { fields } = applyWrite(before, write, time);
  docs.set(path, fields && { name: ROOT + "/" + path, fields, createTime: before?.createTime ?? time, updateTime: time });
}

/**
 * `disk` keeps one record per account: load(uid) and save(record). `send(uid, path, action, request)` asks
 * the server, and gives { status, data }, or null when it couldn't be reached. So does the result, with
 * `local` when it came from this phone.
 */
export function offlineCopy(disk, send) {
  const accounts = new Map();
  let line = Promise.resolve();
  let learned = 0;
  let quietUntil = 0;
  let saving;

  // docs: path → document, or null when the server said there is none. lists: collections it has sent.
  // shortcut: the copy only grows, clear old entries if one ever passes about 20 MB.
  const open = uid => {
    if (!accounts.has(uid)) accounts.set(uid, disk.load(uid).catch(() => null).then(kept =>
      ({ uid, docs: new Map(kept?.docs), lists: new Set(kept?.lists), queue: kept?.queue ?? [] })));
    return accounts.get(uid);
  };
  const save = ({ uid, docs, lists, queue }) => {
    clearTimeout(saving);
    return disk.save({ uid, docs: [...docs], lists: [...lists], queue });
  };
  const saveSoon = account => {
    clearTimeout(saving);
    saving = setTimeout(() => save(account).catch(() => {}), 1000);
  };

  async function reach(account, path, action, request) {
    const answer = await send(account.uid, path, action, request);
    quietUntil = unreachable(answer) ? Date.now() + 5000 : 0;
    return answer;
  }

  function sent(account, writes) {
    learned++;
    for (const write of writes) {
      // Part of a document we never had would look like the whole of it.
      if (write.updateMask && !account.docs.has(target(write)) && !account.lists.has(above(target(write)))) continue;
      change(account.docs, write, now());
    }
  }

  /** Sends what is waiting, oldest first. True when nothing is left. */
  async function flush(account) {
    while (account.queue.length) {
      const request = account.queue[0];
      const answer = await reach(account, "", "commit", request);
      if (unreachable(answer) || answer.status === 401) return false;
      if (answer.status === 200) sent(account, request.writes);
      else console.warn("A change made offline was refused:", answer.data?.error?.message);
      account.queue.shift();
      await save(account).catch(() => {});
    }
    return true;
  }
  const inLine = job => {
    const done = line.then(job);
    line = done.catch(() => {});
    return done;
  };

  function current({ docs, queue }) {
    const view = new Map(docs);
    const time = now();
    for (const { writes } of queue) for (const write of writes) change(view, write, time);
    return view;
  }

  function local(account, path, action, request) {
    const view = current(account);
    const readTime = now();
    let data;
    if (action === "batchGet") {
      if (!request.documents.every(name => view.has(pathOf(name)))) return null;
      data = request.documents.map(name => {
        const found = view.get(pathOf(name));
        return found ? { found, readTime } : { missing: name, readTime };
      });
    } else {
      const parent = collection(path, request);
      if (action !== "runQuery" || !account.lists.has(parent)) return null;
      const found = runQuery(within(view, parent), request.structuredQuery);
      data = found.length ? found.map(document => ({ document, readTime })) : [{ readTime }];
    }
    return { status: 200, data, local: true };
  }
  const collection = (path, request) => (path ? path + "/" : "") + request.structuredQuery?.from[0].collectionId;
  const within = (docs, parent) => [...docs].filter(([path, doc]) => doc && above(path) === parent).map(([, doc]) => doc);

  function remember({ docs, lists }, path, action, request, data) {
    if (action === "batchGet") {
      for (const { found, missing } of data) docs.set(pathOf(found?.name ?? missing), found ?? null);
      return;
    }
    if (action !== "runQuery" || request.structuredQuery.select) return;
    const parent = collection(path, request);
    const found = data.flatMap(row => row.document ?? []);
    const names = new Set(found.map(doc => doc.name));
    for (const doc of found) docs.set(pathOf(doc.name), doc);
    lists.add(parent);
    // Anything else that would have been an answer is gone from the server.
    for (let gone; gone !== 0;) {
      const extra = runQuery(within(docs, parent), request.structuredQuery).filter(doc => !names.has(doc.name));
      for (const doc of extra) docs.set(pathOf(doc.name), null);
      gone = extra.length;
    }
  }

  async function read(account, path, action, request) {
    // A read never misses a change that was made just before it.
    const upToDate = await inLine(() => Date.now() >= quietUntil && flush(account));
    const kept = () => local(account, path, action, request);
    const early = (!upToDate && account.queue.length) || Date.now() < quietUntil ? kept() : null;
    if (early) return early;
    const before = learned;
    const answer = await reach(account, path, action, request);
    if (unreachable(answer)) return kept();
    if (answer.status === 200 && learned === before) {
      remember(account, path, action, request, answer.data);
      saveSoon(account);
    }
    return answer;
  }

  const write = (account, request) => inLine(async () => {
    const { writes } = request;
    const answer = Date.now() >= quietUntil && await flush(account) && await reach(account, "", "commit", request);
    if (answer && !unreachable(answer)) {
      if (answer.status === 200) {
        sent(account, writes);
        saveSoon(account);
      }
      return answer;
    }
    if (!canWait(writes)) return null;
    const view = current(account);
    try {
      for (const one of writes) {
        if (view.has(target(one))) checkPrecondition(view.get(target(one)), one.currentDocument);
        change(view, one, now());
      }
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      return { status: error.status, data: { error: { message: error.message } }, local: true };
    }
    account.queue.push(request);
    try {
      await save(account);
    } catch {
      // Not kept, so don't say it is saved.
      account.queue.pop();
      return null;
    }
    const time = now();
    return { status: 200, data: { writeResults: writes.map(() => ({ updateTime: time })), commitTime: time }, local: true };
  });

  return {
    async ask(uid, path, action, request) {
      const account = await open(uid);
      return action === "commit" ? write(account, request) : read(account, path, action, request);
    },
    /** For when the internet comes back. True when something was waiting and has now been sent. */
    async sendWaiting(uid) {
      const account = await open(uid);
      if (!account.queue.length) return false;
      quietUntil = 0;
      return inLine(() => flush(account));
    },
  };
}
