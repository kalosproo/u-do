import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiArrowDown, FiEdit2, FiTrash2, FiUpload, FiX } from "react-icons/fi";
import { isPaleTone, seriesTone } from "../utils/chartSeries";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "../config/financeCategories";
import { useAuth } from "../hooks/useAuth";
import { useAuthGuard } from "../hooks/useAuthGuard";
import { useTheme } from "../hooks/useTheme";
import { formatDayLabel, formatRelativeDay, formatShortDate, todayKey } from "../utils/dateKeys";
import {
  amountMinorOf,
  buildExpense,
  expensesToCSV,
  inMonth,
  monthPrefix,
  monthlyTotals,
  netBalance,
  sortByDateDesc,
  spendByCategory,
  totalIncome,
  totalSpend,
} from "../utils/financeReport";
import { formatMoney, fromMinor, parseMinor, readCurrency, sumMinor } from "../utils/money";
import { saveFile } from "../utils/saveFile";
import {
  addExpense as addExpenseRecord,
  clearExpenses,
  editExpense,
  fetchExpenses,
  removeExpense as removeExpenseRecord,
} from "../services/finance";
import { requireRoom } from "../services/planLimits";
import ClearDataButton from "../components/ClearDataButton";
import PageMenu, { PageMenuLabel } from "../components/PageMenu";
import "../styles/finance.css";

const RANGES = [
  ["month", "This month"],
  ["all", "All time"],
];

const CHART_MODES = [
  ["pie", "Category split"],
  ["bars", "Income vs spend"],
];

/**
 * Every figure on this page is in minor units, so the formatter shows exactly
 * what is stored. It used to be `Math.round(value)`, which printed ₹12.50 as
 * ₹13 and left four ₹0.50 rows reading ₹1 each under a total of ₹2.
 */
const money = (minor) => formatMoney(minor);

/** History shows a page at a time; a year of spending should not render at once. */
const PAGE_SIZE = 12;

const signed = (minor) => `${minor > 0 ? "+" : minor < 0 ? "−" : ""}${money(Math.abs(minor))}`;

const entryCount = (n) => `${n} ${n === 1 ? "entry" : "entries"}`;

const TYPES = [
  ["expense", "Expense"],
  ["income", "Income"],
];

/** "Yesterday" while that is quicker to read than the date, "14 Sep" after. */
const dayTitle = (date) => {
  const relative = formatRelativeDay(date);
  return /\d/.test(relative) ? formatShortDate(date) : relative;
};

function TypeToggle({ value, onChange }) {
  return (
    <div className="money-type" role="group" aria-label="Type">
      {TYPES.map(([key, label]) => (
        <button
          key={key}
          type="button"
          className={value === key ? "active" : ""}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * The money as one river: what came in, past each category, to what is left.
 * Its width is the income, or the spending when that is larger; then a mark
 * shows how far the income reached.
 */
function River({ rows, income, spend, selected, onSelect, fresh }) {
  const { palette } = useTheme();
  const total = Math.max(income, spend);
  const left = income - spend;
  const before = (index) => sumMinor(rows.slice(0, index).map((row) => row.amountMinor)) / total;

  return (
    <div className="river-wrap">
      {/* The key under the river has the same buttons with their names, so
          this copy stays out of the tab order and the accessibility tree. */}
      <div className={`river ${selected === "all" ? "" : "is-filtered"}`} aria-hidden="true">
        {rows.map((row, index) => (
          <button
            // A new key makes the part that just grew flow in again.
            key={fresh?.category === row.category ? fresh.id : row.category}
            type="button"
            tabIndex={-1}
            title={`${row.category} ${money(row.amountMinor)}`}
            className={[
              "river-part",
              isPaleTone(index, palette) ? "is-pale" : "",
              selected === row.category ? "is-on" : "",
              fresh?.category === row.category ? "is-fresh" : "",
            ].join(" ")}
            style={{
              "--amount": row.amountMinor,
              "--tone": seriesTone(index),
              "--share": row.amountMinor / total,
              "--from": before(index),
            }}
            onClick={() => onSelect(row.category)}
          >
            <span className="river-label">
              <strong>{row.category}</strong>
              <span>{money(row.amountMinor)}</span>
            </span>
          </button>
        ))}
        {left > 0 ? (
          <div className="river-part is-left" style={{ "--amount": left, "--share": left / total, "--from": before(rows.length) }}>
            <span className="river-label">
              <strong>Left</strong>
              <span>{money(left)}</span>
            </span>
          </div>
        ) : null}
      </div>
      {income > 0 && left < 0 ? (
        <p className={`river-mark ${income / total > 0.5 ? "is-late" : ""}`} style={{ "--at": income / total }}>
          Income ran out here
        </p>
      ) : null}
    </div>
  );
}

/** Six months, each a pale length of income with the spending drawn along it. */
function MonthRivers({ months }) {
  const widest = Math.max(...months.map((row) => Math.max(row.income, row.spend)));

  return (
    <ul className="months">
      {months.map((row) => (
        <li key={row.prefix} className="month-row">
          <strong className="month-name">{row.month}</strong>
          <span className="month-bar" aria-hidden="true">
            <i className="is-income" style={{ width: `${(row.income / widest) * 100}%` }} />
            <i className="is-spend" style={{ width: `${(row.spend / widest) * 100}%` }} />
          </span>
          <span className="month-figures">
            <span className="amount-in">
              {money(row.income)} <small>income</small>
            </span>
            <span>
              {money(row.spend)} <small>spent</small>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Finance() {
  const { user, loading: authLoading } = useAuth();
  const requireUser = useAuthGuard();

  const [expenses, setExpenses] = useState([]);
  const [loaded, setLoaded] = useState(false);
  // Where the message belongs, so it shows beside the thing it is about.
  const [status, setStatus] = useState({ at: "", text: "" });
  const [freshId, setFreshId] = useState("");

  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [type, setType] = useState("expense");
  const [date, setDate] = useState(todayKey());

  const [range, setRange] = useState("month");
  const [chartMode, setChartMode] = useState("pie");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null);
  const [visibleRows, setVisibleRows] = useState(PAGE_SIZE);

  const amountRef = useRef(null);
  const historyRef = useRef(null);

  const categories = useMemo(
    () => (type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES),
    [type]
  );

  // A new filter means a new list, so paging starts from the top again.
  const applyFilter = (setter) => (value) => {
    setter(value);
    setVisibleRows(PAGE_SIZE);
  };

  const loadExpenses = useCallback(async () => {
    if (!user) return;
    setExpenses(await fetchExpenses(user.uid));
    setLoaded(true);
  }, [user]);

  // Deferred a tick: loading sets state, and React warns about doing that
  // synchronously inside an effect. Every page in the app loads this way.
  useEffect(() => {
    const timer = setTimeout(loadExpenses, 0);
    return () => clearTimeout(timer);
  }, [loadExpenses]);

  /* ----------------------------------------------------------- derived data */

  const scoped = useMemo(
    () => (range === "month" ? inMonth(expenses, monthPrefix()) : expenses),
    [expenses, range]
  );

  const history = useMemo(() => {
    const term = search.trim().toLowerCase();

    return sortByDateDesc(
      scoped.filter((entry) => {
        if (categoryFilter !== "all" && entry.category !== categoryFilter) return false;
        if (!term) return true;
        return `${entry.title} ${entry.category}`.toLowerCase().includes(term);
      })
    );
  }, [categoryFilter, scoped, search]);

  const categoryRows = useMemo(() => spendByCategory(scoped), [scoped]);
  const monthlySeries = useMemo(() => monthlyTotals(expenses, 6), [expenses]);

  const knownCategories = useMemo(
    () => [...new Set(expenses.map((entry) => entry.category).filter(Boolean))].sort(),
    [expenses]
  );

  // Totals come from the whole day, even when paging cuts the day in two.
  const days = useMemo(() => {
    const byDate = new Map();
    history.forEach((entry) => byDate.set(entry.date, [...(byDate.get(entry.date) || []), entry]));

    const shown = [];
    let room = visibleRows;
    for (const [date, entries] of byDate) {
      if (room <= 0) break;
      shown.push({ date, total: netBalance(entries), count: entries.length, entries: entries.slice(0, room) });
      room -= entries.length;
    }
    return shown;
  }, [history, visibleRows]);

  /* ---------------------------------------------------------------- writes */

  const say = (at, text) => setStatus({ at, text });

  const resetForm = () => {
    setTitle("");
    setAmount("");
    setCategory("");
    setType("expense");
    setDate(todayKey());
  };

  const addExpense = async (event) => {
    event.preventDefault();

    const currentUser = requireUser();
    if (!currentUser) return;

    if (!title.trim() || !amount || !category) {
      say("add", "Add a title, an amount and a category first.");
      return;
    }

    // buildExpense is the only thing that decides what a valid amount is now.
    // Every caller used to check for itself, and the weakest check won.
    let expense;

    try {
      requireRoom("financeEntriesPerMonth");
      expense = buildExpense({ title, amount, type, category, date });
    } catch (error) {
      say("add", error.message);
      return;
    }

    resetForm();

    const { list, error } = await addExpenseRecord(currentUser.uid, expense, expenses);

    setExpenses(list);
    setFreshId(expense.id);
    // Ready for the next one, but never by raising a phone's keyboard.
    if (window.matchMedia("(pointer: fine)").matches) amountRef.current?.focus();
    say("add", error ? "Saved on this device. It will sync when you're back online." : "");
  };

  const saveEdit = async () => {
    const currentUser = requireUser();
    if (!currentUser || !editing) return;

    const currency = readCurrency(editing);
    const amountMinor = parseMinor(editing.amount, currency);

    if (!editing.title.trim() || amountMinor === null || amountMinor <= 0) {
      say("edit", "A transaction needs a title and an amount above zero.");
      return;
    }

    const changes = {
      title: editing.title.trim(),
      amountMinor,
      currency,
      type: editing.type,
      category: editing.category,
      date: editing.date,
    };

    try {
      setExpenses(await editExpense(currentUser.uid, editing.id, changes, expenses));
      setEditing(null);
      say("", "");
    } catch (error) {
      say("edit", error?.message || "Couldn't save that change.");
    }
  };

  const removeExpense = async (entry) => {
    const currentUser = requireUser();
    if (!currentUser) return;

    if (!window.confirm(`Delete "${entry.title}"? This can't be undone.`)) return;

    try {
      setExpenses(await removeExpenseRecord(currentUser.uid, entry.id, expenses));
      say("", "");
    } catch (error) {
      say("history", error?.message || "Couldn't delete that. It still exists on the server.");
    }
  };

  const downloadCSV = () => {
    const csv = expensesToCSV(history);

    if (!csv) {
      say("history", "Nothing to export in this view.");
      return;
    }

    saveFile(`u-do-finance-${todayKey()}.csv`, csv, "text/csv;charset=utf-8;").catch(() => say("history", "Couldn't save the file. Try again."));
  };

  /* ------------------------------------------------------------------- view */

  const loading = authLoading || (Boolean(user) && !loaded);
  const rangeLabel = range === "month" ? "this month" : "all time";
  const income = totalIncome(scoped);
  const spend = totalSpend(scoped);
  const balance = income - spend;
  const figure = money(Math.abs(balance));
  const hasMonths = monthlySeries.some((row) => row.income || row.spend);
  const toneOf = new Map(categoryRows.map((row, index) => [row.category, seriesTone(index)]));

  const pickCategory = (name) =>
    applyFilter(setCategoryFilter)(categoryFilter === name ? "all" : name);

  const note = (at) =>
    status.text && status.at === at ? (
      <p className="money-note" role="alert">
        {status.text}
      </p>
    ) : null;

  return (
    <section className="page finance-page settle" aria-busy={loading}>
      <header className="page-head">
        <h1 className="page-title">Finance</h1>

        <div className="toolbar">
          {RANGES.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`chip ${range === value ? "active" : ""}`}
              aria-pressed={range === value}
              onClick={() => applyFilter(setRange)(value)}
            >
              {label}
            </button>
          ))}
          <PageMenu label="Finance actions">
            <PageMenuLabel>Danger zone</PageMenuLabel>
            <ClearDataButton
              label="Clear finance"
              noun="transactions"
              count={expenses.length}
              clear={clearExpenses}
              onCleared={loadExpenses}
            />
          </PageMenu>
        </div>
      </header>

      <div className="money-lead">
        {/* The figure shrinks to fit rather than wrap, so it needs its own length. */}
        <p className="money-left" style={{ "--len": figure.length }}>
          <strong key={loading ? "loading" : figure}>{loading ? "\u00a0" : figure}</strong>{" "}
          <span>
            {balance < 0 ? "overspent" : "left"}
            {range === "month" ? " this month" : ", all time"}
          </span>
        </p>

        <dl className="money-sides">
          <div>
            <dt>Income</dt>
            <dd>{loading ? "\u00a0" : money(income)}</dd>
            <dd className="money-count">{loading ? "\u00a0" : entryCount(scoped.filter((e) => e.type === "income").length)}</dd>
          </div>
          <div>
            <dt>Spent</dt>
            <dd>{loading ? "\u00a0" : money(spend)}</dd>
            <dd className="money-count">{loading ? "\u00a0" : entryCount(scoped.filter((e) => e.type !== "income").length)}</dd>
          </div>
        </dl>
      </div>

      <section className="panel money-flow" aria-labelledby="money-flow-title">
        <svg className="river-banks" aria-hidden="true" focusable="false">
          <clipPath id="river-banks" clipPathUnits="objectBoundingBox">
            <path d="M0 .13C.12 .02 .22 0 .34 .07S.58 .17 .7 .08 .9 0 1 .06V.9C.88 1 .78 1 .66 .94S.42 .86 .3 .94 .1 1 0 .92Z" />
          </clipPath>
        </svg>
        <div className="panel-head">
          <h2 className="panel-title" id="money-flow-title">
            {chartMode === "pie" ? "Where it went" : "Last 6 months"}
          </h2>
          <div className="toolbar">
            {CHART_MODES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`chip ${chartMode === value ? "active" : ""}`}
                aria-pressed={chartMode === value}
                onClick={() => setChartMode(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="river is-still" />
        ) : !expenses.length ? (
          <>
            <div className="river is-still" aria-hidden="true">
              <span>Biggest category</span>
              <span>The next</span>
              <span>Small things</span>
              <span>What&rsquo;s left</span>
            </div>
            <p className="money-hint">
              Your income is the whole width, and each category takes its share. Add your first transaction to
              start it.
            </p>
          </>
        ) : chartMode === "bars" ? (
          hasMonths ? (
            <MonthRivers months={monthlySeries} />
          ) : (
            <p className="empty">No transactions in the last 6 months.</p>
          )
        ) : income || spend ? (
          <>
            <River
              key={range}
              rows={categoryRows}
              income={income}
              spend={spend}
              selected={categoryFilter}
              onSelect={pickCategory}
              fresh={expenses.find((entry) => entry.id === freshId)}
            />

            {categoryRows.length ? (
              <ul className="river-key">
                {categoryRows.map((row) => (
                  <li key={row.category}>
                    <button
                      type="button"
                      aria-pressed={categoryFilter === row.category}
                      title={`Show only ${row.category} in history`}
                      onClick={() => pickCategory(row.category)}
                    >
                      <i style={{ background: toneOf.get(row.category) }} />
                      {row.category} <span>{money(row.amountMinor)}</span>
                    </button>
                  </li>
                ))}
                {categoryFilter !== "all" ? (
                  <li>
                    <button
                      type="button"
                      className="river-jump"
                      onClick={() => historyRef.current?.scrollIntoView({ block: "start" })}
                    >
                      See {entryCount(history.length)} in history <FiArrowDown />
                    </button>
                  </li>
                ) : null}
              </ul>
            ) : (
              <p className="money-hint">No spending recorded {rangeLabel}.</p>
            )}
          </>
        ) : (
          <p className="empty">Nothing in or out {rangeLabel} yet.</p>
        )}
      </section>

      <form className="panel money-add" onSubmit={addExpense} noValidate aria-label="Add transaction">
        <TypeToggle
          value={type}
          onChange={(next) => {
            setType(next);
            setCategory("");
          }}
        />

        <label className="money-amount">
          <span aria-hidden="true">₹</span>
          <input
            ref={amountRef}
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            aria-label="Amount in rupees"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
          />
        </label>

        <input
          className="money-what"
          aria-label="Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={type === "income" ? "Where from?" : "What was it?"}
        />

        <fieldset className="money-words">
          <legend className="sr-only">Category</legend>
          {categories.map((item) => (
            <label key={item}>
              <input
                type="radio"
                name="money-category"
                className="sr-only"
                value={item}
                checked={category === item}
                onChange={() => setCategory(item)}
              />
              <span>{item}</span>
            </label>
          ))}
        </fieldset>

        <input
          className="money-date"
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />

        <button type="submit" className="btn btn-primary">
          {type === "income" ? "Add income" : "Add expense"}
        </button>

        {note("add")}
      </form>

      <section className="panel money-history" ref={historyRef} aria-labelledby="money-history-title">
        <div className="panel-head">
          <h2 className="panel-title" id="money-history-title">
            History
          </h2>
          {history.length ? (
            <span className="panel-note">
              {Math.min(visibleRows, history.length)} of {history.length} shown
            </span>
          ) : null}
          <button type="button" className="btn btn-sm" onClick={downloadCSV}>
            <FiUpload /> Export
          </button>

          {expenses.length ? (
            <div className="history-filters">
              <input
                type="search"
                aria-label="Search title or category"
                placeholder="Search"
                value={search}
                onChange={(e) => applyFilter(setSearch)(e.target.value)}
              />
              <select
                aria-label="Category"
                value={categoryFilter}
                onChange={(e) => applyFilter(setCategoryFilter)(e.target.value)}
              >
                <option value="all">All categories</option>
                {knownCategories.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>

        {note("history")}

        {days.map((day) => (
          <section key={day.date} className={`day ${day.count === 1 ? "is-single" : ""}`}>
            <header className="day-head">
              <h3 title={formatDayLabel(day.date)}>{dayTitle(day.date)}</h3>
              <span className="day-total" title="Total for the day">
                {signed(day.total)}
              </span>
            </header>

            <ul>
              {day.entries.map((entry) => (
                <li key={entry.id} className={`entry ${entry.id === freshId ? "is-fresh" : ""}`}>
                  <span className="entry-title">{entry.title}</span>
                  <span className="entry-category">
                    <i style={entry.type === "income" ? undefined : { background: toneOf.get(entry.category) }} />
                    {entry.category}
                  </span>
                  <span className={`entry-amount ${entry.type === "income" ? "amount-in" : ""}`}>
                    {entry.type === "income" ? "+" : "−"}
                    {money(amountMinorOf(entry))}
                  </span>
                  <span className="entry-actions">
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={`Edit ${entry.title}`}
                      onClick={() =>
                        setEditing({
                          ...entry,
                          amount: String(fromMinor(amountMinorOf(entry), readCurrency(entry))),
                        })
                      }
                    >
                      <FiEdit2 />
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      aria-label={`Delete ${entry.title}`}
                      onClick={() => removeExpense(entry)}
                    >
                      <FiTrash2 />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {history.length > visibleRows ? (
          <button
            type="button"
            className="btn money-more"
            onClick={() => setVisibleRows((rows) => rows + PAGE_SIZE)}
          >
            Show {Math.min(PAGE_SIZE, history.length - visibleRows)} more
          </button>
        ) : null}

        {loading ? (
          <div className="day-ghosts" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        ) : !expenses.length ? (
          <div className="day is-still">
            <span className="day-head">The day</span>
            <span className="entry">
              <span className="entry-title">What you bought</span>
              <span className="entry-category">Its category</span>
              <span className="entry-amount">The amount</span>
            </span>
          </div>
        ) : !history.length ? (
          <p className="empty">
            {scoped.length ? "Nothing matches those filters." : `No transactions ${rangeLabel}.`}
          </p>
        ) : null}
      </section>

      {editing ? (
        <div
          className="modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Edit transaction"
          onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
        >
          <section className="modal-card">
            <div className="modal-head">
              <h2 className="panel-title">Edit transaction</h2>
              {/* Focus lands inside the dialog without opening a phone's keyboard. */}
              <button
                type="button"
                className="btn-icon"
                autoFocus
                onClick={() => setEditing(null)}
                aria-label="Close"
              >
                <FiX />
              </button>
            </div>

            <TypeToggle value={editing.type} onChange={(next) => setEditing({ ...editing, type: next })} />

            <label className="money-amount">
              <span aria-hidden="true">₹</span>
              <input
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                aria-label="Amount in rupees"
                value={editing.amount}
                onChange={(e) => setEditing({ ...editing, amount: e.target.value })}
              />
            </label>

            <label className="field">
              <span>Title</span>
              <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </label>

            <div className="money-edit-pair">
              <label className="field">
                <span>Category</span>
                <select
                  value={editing.category}
                  onChange={(e) => setEditing({ ...editing, category: e.target.value })}
                >
                  {/* Its own category first: one from the assistant or the other type is in neither list. */}
                  {[
                    ...new Set([
                      editing.category,
                      ...(editing.type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES),
                    ]),
                  ].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Date</span>
                <input
                  type="date"
                  value={editing.date}
                  onChange={(e) => setEditing({ ...editing, date: e.target.value })}
                />
              </label>
            </div>

            {note("edit")}

            <div className="modal-actions">
              <button type="button" className="btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={saveEdit}>
                Save changes
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}

export default Finance;
