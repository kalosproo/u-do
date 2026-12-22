import { formatMoney } from "../utils/money";

/**
 * Six months of money, in above the line and out below it, on one scale. Plain
 * markup: two bars a month does not need a charts library.
 */
export function CashFlowChart({ data }) {
  const topIn = Math.max(...data.map((row) => row.income), 1);
  const topOut = Math.max(...data.map((row) => row.spend), 1);

  return (
    <div className="tides" style={{ "--in": topIn, "--out": topOut }}>
      <div className="tides-key" aria-hidden="true">
        <span className="tides-half">In</span>
        <span className="tides-half">Out</span>
        <small>&nbsp;</small>
      </div>
      <ol>
        {data.map((row) => (
          <li key={row.prefix} tabIndex={0}>
            <span className="tides-half"><i style={{ height: `${(row.income / topIn) * 100}%` }} /></span>
            <span className="tides-half"><i className="is-out" style={{ height: `${(row.spend / topOut) * 100}%` }} /></span>
            <small>{row.month}</small>
            <span className="tides-tip">{formatMoney(row.income)} in, {formatMoney(row.spend)} out</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
