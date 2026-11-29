import { useMemo, useState } from "react";
import { planProjects, suggestDeadlineSplit } from "../../projectPlan";
import { useI18n } from "../../i18n";
import type { SavingsProject } from "../../types";

type Props = {
  rows: ReturnType<typeof planProjects>;
  date: (months: number) => string;
  apply: (monthly: number, projects: SavingsProject[]) => void;
};

export function DeadlineSuggestion({ rows, date, apply }: Props) {
  const { t, formatCurrencyPrecise: money } = useI18n();
  const [chosen, setChosen] = useState<string[]>([]);
  const active = rows.filter(r => r.remaining > 0);
  const dated = active.filter(r => r.horizon !== null);
  const first = dated.find(r => r.project.id === chosen[0]) ?? dated[0];
  const others = dated.filter(r => r !== first);
  const second = others.find(r => r.project.id === chosen[1]) ?? others[0];
  const firstIndex = rows.indexOf(first);
  const secondIndex = rows.indexOf(second);
  const proposal = useMemo(() => suggestDeadlineSplit(rows, firstIndex, secondIndex), [rows, firstIndex, secondIndex]);
  if (active.length < 2) return null;
  const matchesPlan = (shares: number[], routes?: SavingsProject[]) => rows.every((r, i) =>
    Math.round(r.share * 100) === shares[i] && (!routes || r.project.transferTo === routes[i].transferTo));
  const applyShares = (monthly: number, shares: number[], routes?: SavingsProject[]) => apply(monthly,
    rows.map((r, i) => ({ ...(routes?.[i] ?? r.project), allocationWeight: shares[i] })));
  const applied = proposal && matchesPlan(proposal.shares);
  return <section className="panel deadline-suggestion">
    <h2>{t("plan.deadlines")}</h2>
    {dated.length > 2 && <div className="form-grid">{[first, second].map((row, i) =>
      <label className="field" key={i}><span>{t("plan.compareProject", { n: i + 1 })}</span>
        <select value={row.project.id} onChange={e => setChosen(i === 0 ? [e.target.value, second.project.id] : [first.project.id, e.target.value])}>
          {(i === 0 ? dated : others).map(r => <option key={r.project.id} value={r.project.id}>{r.project.label}</option>)}
        </select>
      </label>)}</div>}
    {!second ? <p>{t("plan.needDates")}</p> : !proposal ? <p>{t("plan.needFuture")}</p> : <>
      {proposal.alternatives.length > 0 && <>
        <h3>{t("plan.keepBudget", { amount: money(proposal.currentTotal) })}</h3>
        <div className="deadline-options">{proposal.alternatives.map(({ protectedIndex, otherIndex, split, routes }) => {
          const protectedRow = rows[protectedIndex];
          const other = rows[otherIndex];
          const otherMonths = split?.months[otherIndex];
          return <section key={protectedRow.project.id}>
            <h4>{t("plan.protect", { name: protectedRow.project.label, date: date(protectedRow.horizon!) })}</h4>
            {split ? <>
              <p>{t("plan.suggestedTransfer", { from: protectedRow.project.label, to: other.project.label })}</p>
              <dl>{[protectedIndex, otherIndex].map(i => <div key={rows[i].project.id}>
                <dt>{rows[i].project.label}</dt>
                <dd>{t("plan.perMonth", { amount: money(split.shares[i] / 100) })} · {split.months[i] === null ? t("plan.paused") : date(split.months[i]!)}</dd>
              </div>)}</dl>
              <p>{otherMonths == null ? t("plan.noLeftover", { name: other.project.label }) :
                otherMonths <= other.horizon! ? t("plan.bothOnTime") : t("plan.pushedBack", { name: other.project.label, months: otherMonths - other.horizon!, date: date(other.horizon!) })}</p>
              <button type="button" className="action-button compact" disabled={matchesPlan(split.shares, routes)}
                onClick={() => applyShares(proposal.currentTotal, split.shares, routes)}>{t(matchesPlan(split.shares, routes) ? "plan.splitApplied" : "plan.applyOption")}</button>
            </> : <p>{t("plan.cannotProtect")}</p>}
          </section>;
        })}</div>
        <h3>{t("plan.bothDates")}</h3>
      </>}
      <p>{proposal.gap ? t("plan.shortfall", { gap: money(proposal.gap), total: money(proposal.total) }) : t("plan.fits", { total: money(proposal.total) })}</p>
      <div className="goal-results">{[firstIndex, secondIndex].map(i => <div key={rows[i].project.id}>
        <span>{rows[i].project.label}</span><strong>{t("plan.perMonth", { amount: money(proposal.shares[i] / 100) })}</strong>
        <small>{t("plan.forecastBy", { date: date(proposal.months[i]!), deadline: date(rows[i].horizon!) })}</small>
      </div>)}</div>
      {rows.length > 2 && <p className="field-help">{t("plan.otherShares")}</p>}
      <button type="button" className="action-button compact" disabled={Boolean(applied)} onClick={() => applyShares(proposal.total, proposal.shares)}>
        {applied ? t("plan.splitApplied") : proposal.gap ? t("plan.applyBudget", { total: money(proposal.total) }) : t("plan.applySplit")}
      </button>
    </>}
  </section>;
}
