import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { accountBalance, latestMonthlySalary } from "../../calculations";
import { accountProjectionRate, accountRateSource, compoundDcaSimulation, projectAccountGoal, recentWeightedMonthlyDeposit } from "../../goalCalculations";
import { useI18n } from "../../i18n";
import { updateAccount } from "../../services/modelService";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { ViewHeader } from "../../shared/components/ViewHeader";
import type { Account, SavingsModel } from "../../types";

type Props = { model: SavingsModel; setModel: (model: SavingsModel) => void; onSave: () => void };

const goalDate = (months: number, locale: string) => {
  const today = new Date();
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" })
    .format(new Date(today.getFullYear(), today.getMonth() + months, 1));
};

export function GoalsView({ model, setModel, onSave }: Props) {
  const { t, language, formatCurrency, formatPercent } = useI18n();
  const [accountId, setAccountId] = useState(model.accounts[0]?.id ?? "");
  const investments = model.accounts.filter((item) => item.type !== "cash");
  const [simulationAccountId, setSimulationAccountId] = useState(investments[0]?.id ?? "");
  const [monthlyDca, setMonthlyDca] = useState<number | null>(null);
  const [annualRate, setAnnualRate] = useState<number | null>(null);
  const [horizon, setHorizon] = useState(25);
  const [showAddGoal, setShowAddGoal] = useState(false);
  const [newGoalAccountId, setNewGoalAccountId] = useState(model.accounts[0]?.id ?? "");
  const [newGoalLabel, setNewGoalLabel] = useState("");
  const [newGoalTarget, setNewGoalTarget] = useState<number | null>(null);
  const [observationMonth, setObservationMonth] = useState(() => {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  });
  const [observationValue, setObservationValue] = useState<number | null>(null);
  const [invalidObservation, setInvalidObservation] = useState(false);
  const account = model.accounts.find((item) => item.id === accountId) ?? model.accounts[0];
  const simulationAccount = investments.find((item) => item.id === simulationAccountId) ?? investments[0];
  const newGoalAccount = model.accounts.find((item) => item.id === newGoalAccountId) ?? account;

  useEffect(() => {
    if (account && account.id !== accountId) setAccountId(account.id);
    if (simulationAccount && simulationAccount.id !== simulationAccountId) setSimulationAccountId(simulationAccount.id);
  }, [account, accountId, simulationAccount, simulationAccountId]);

  useEffect(() => {
    setMonthlyDca(null);
    setAnnualRate(null);
  }, [simulationAccount?.id]);

  useEffect(() => {
    setObservationValue(null);
    setInvalidObservation(false);
  }, [account?.id]);

  const changeAccount = (id: string, updater: (item: Account) => Account) => setModel(updateAccount(model, id, updater));
  const selectedMode = account?.projectionRateMode ?? (account?.type === "cash" ? "fixed" : "observed");
  const rateSource = account ? accountRateSource(account) : "missing";
  const observedRate = account ? accountProjectionRate({ ...account, projectionRateMode: "observed" }) : null;
  const suggestedTarget = newGoalAccount ? Math.max(1000, Math.ceil(accountBalance(newGoalAccount) / 1000) * 1000 + 1000) : 1000;
  const addGoal = () => {
    if (!newGoalAccount) return;
    const target = Math.max(1, newGoalTarget ?? suggestedTarget);
    changeAccount(newGoalAccount.id, (item) => ({ ...item, goals: [...(item.goals ?? []), {
      id: globalThis.crypto?.randomUUID?.() ?? `goal-${Date.now()}`,
      label: newGoalLabel.trim() || `${item.name} — ${formatCurrency(target)}`,
      target,
    }] }));
    setAccountId(newGoalAccount.id);
    setNewGoalLabel("");
    setNewGoalTarget(null);
    setShowAddGoal(false);
  };
  const monthlyDeposit = account ? recentWeightedMonthlyDeposit(account) : 0;
  const observations = (account?.actualBalances ?? [])
    .flatMap((row) => row.months.map((value, index) => ({ year: row.year, monthIndex: index, value })))
    .filter((row) => row.value > 0 && row.year * 12 + row.monthIndex <= new Date().getFullYear() * 12 + new Date().getMonth())
    .sort((a, b) => b.year - a.year || b.monthIndex - a.monthIndex);
  const saveObservation = () => {
    if (!account) return;
    const [year, month] = observationMonth.split("-").map(Number);
    const now = new Date();
    const value = observationValue ?? account.currentValue ?? accountBalance(account);
    if (!year || !month || month < 1 || month > 12 || year * 12 + month > now.getFullYear() * 12 + now.getMonth() + 1 || !Number.isFinite(value) || value <= 0) {
      setInvalidObservation(true);
      return;
    }
    changeAccount(account.id, (item) => ({
      ...item,
      currentValue: year === now.getFullYear() && month === now.getMonth() + 1 ? value : item.currentValue,
      actualBalances: (item.actualBalances ?? []).some((row) => row.year === year)
        ? (item.actualBalances ?? []).map((row) => row.year === year ? { ...row, months: row.months.map((amount, index) => index === month - 1 ? value : amount) } : row)
        : [...(item.actualBalances ?? []), { year, months: Array.from({ length: 12 }, (_, index) => index === month - 1 ? value : 0), interest: 0 }],
    }));
    setInvalidObservation(false);
    setObservationValue(null);
  };
  const simulationRate = annualRate ?? (simulationAccount ? accountProjectionRate(simulationAccount) ?? 0 : 0);
  const simulationDca = monthlyDca ?? (simulationAccount ? Math.max(0, recentWeightedMonthlyDeposit(simulationAccount)) : 0);
  const salary = latestMonthlySalary(model);
  const simulation = simulationAccount
    ? compoundDcaSimulation(accountBalance(simulationAccount), simulationDca, simulationRate, salary, horizon)
    : null;

  return (
    <main className="view">
      <ViewHeader eyebrow={t("goals.eyebrow")} title={t("goals.title")} actions={<div className="goal-header-actions"><button className="goal-add-trigger" aria-label={t("goals.add")} title={t("goals.add")} onClick={() => { setNewGoalAccountId(account?.id ?? model.accounts[0]?.id ?? ""); setNewGoalTarget(null); setShowAddGoal((value) => !value); }} type="button"><Plus size={20} aria-hidden="true" /></button><button className="action-button" onClick={onSave} type="button">{t("goals.save")}</button></div>} />
      {showAddGoal && newGoalAccount ? (
        <section className="panel goal-create-panel">
          <h2>{t("goals.add")}</h2>
          <div className="form-grid three">
            <label className="field"><span>{t("goals.addChoice")}</span><select className="select" value={newGoalAccount.id} onChange={(event) => { setNewGoalAccountId(event.target.value); setNewGoalTarget(null); }}>{model.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            <label className="field"><span>{t("goals.name")}</span><input value={newGoalLabel} placeholder={`${newGoalAccount.name} — ${formatCurrency(newGoalTarget ?? suggestedTarget)}`} onChange={(event) => setNewGoalLabel(event.target.value)} /></label>
            <label className="field"><span>{t("goals.target")}</span><DecimalInput value={newGoalTarget ?? suggestedTarget} onCommit={(value) => setNewGoalTarget(Math.max(1, value))} /></label>
          </div>
          <div className="goal-create-actions"><button className="action-button compact" onClick={addGoal} type="button">{t("goals.create")}</button><button className="link-button" onClick={() => setShowAddGoal(false)} type="button">{t("actions.cancel")}</button></div>
        </section>
      ) : null}
      {account ? (
        <section className="panel goal-panel">
          <div className="event-head">
            <h2>{account.name}</h2>
            <select className="select" aria-label={t("goals.simulatorAccount")} value={account.id} onChange={(event) => setAccountId(event.target.value)}>
              {model.accounts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <div className="form-grid three">
            <label className="field">
              <span>{t("goals.rateMode")}</span>
              <select className="select" value={selectedMode} onChange={(event) => changeAccount(account.id, (item) => ({ ...item, projectionRateMode: event.target.value as "fixed" | "observed" }))}>
                <option value="fixed">{t("goals.fixed")}</option>
                <option value="observed">{t("goals.observed")}</option>
              </select>
            </label>
            {selectedMode === "fixed" ? (
              <label className="field">
                <span>{t("goals.fixedRate")}</span>
                <DecimalInput value={(account.expectedReturn ?? 0) * 100} onCommit={(value) => changeAccount(account.id, (item) => ({ ...item, expectedReturn: Math.max(-99, Math.min(100, value)) / 100 }))} />
              </label>
            ) : (
              <div className="goal-assumption">
                <span>{t("goals.observedRate")}</span>
                <strong>{observedRate === null ? "—" : formatPercent(observedRate)}</strong>
              </div>
            )}
            <div className="goal-assumption">
              <span>{t("goals.deposit")}</span>
              <strong>{formatCurrency(monthlyDeposit)}</strong>
            </div>
          </div>
          {selectedMode === "observed" && observedRate === null ? <p className="goal-warning">{t("goals.missingHistory")}</p> : null}
          {selectedMode === "observed" && rateSource === "currentValue" ? <p className="goal-warning"><strong>{t("goals.currentValueEstimate")}</strong> — {t("goals.currentValueEstimateHelp")}</p> : null}
          <p className="field-help">{t("goals.depositHelp")} {t("goals.rateHelp")}</p>
          {selectedMode === "observed" ? (
            <section className="goal-observations">
              <h3>{t("goals.observations")}</h3>
              <p className="field-help">{t("goals.observationHelp")}</p>
              <div className="form-grid three">
                <label className="field"><span>{t("goals.observationMonth")}</span><input type="month" value={observationMonth} max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`} onChange={(event) => setObservationMonth(event.target.value)} /></label>
                <label className="field"><span>{t("goals.observationValue")}</span><DecimalInput value={observationValue ?? account.currentValue ?? accountBalance(account)} onCommit={(value) => setObservationValue(value)} /></label>
                <button className="action-button compact goal-observation-add" type="button" onClick={saveObservation}>{t("goals.addObservation")}</button>
              </div>
              {invalidObservation ? <p className="goal-warning">{t("goals.invalidObservation")}</p> : null}
              <div className="goal-observation-list">
                {observations.map((row) => <div key={`${row.year}-${row.monthIndex}`}>
                  <span>{goalDate((row.year - new Date().getFullYear()) * 12 + row.monthIndex - new Date().getMonth(), language === "fr" ? "fr-FR" : "en-US")}</span>
                  <strong>{formatCurrency(row.value)}</strong>
                  <button className="link-button danger" type="button" onClick={() => changeAccount(account.id, (item) => ({ ...item, actualBalances: (item.actualBalances ?? []).map((entry) => entry.year === row.year ? { ...entry, months: entry.months.map((value, index) => index === row.monthIndex ? 0 : value) } : entry) }))}>{t("actions.delete")}</button>
                </div>)}
              </div>
            </section>
          ) : null}
          <div className="event-head goal-heading">
            <h2>{t("goals.eyebrow")}</h2>
          </div>
          {(account.goals ?? []).length === 0 ? <p className="field-help">{t("goals.empty")}</p> : null}
          <div className="goal-list">
            {(account.goals ?? []).map((goal) => {
              const forecast = projectAccountGoal(account, goal.target);
              const progress = goal.target > 0 ? Math.max(0, Math.min(100, accountBalance(account) / goal.target * 100)) : 0;
              return (
                <section className="goal-item" key={goal.id}>
                  <div className="event-head">
                    <strong>{goal.label}</strong>
                    <button className="link-button danger" type="button" onClick={() => changeAccount(account.id, (item) => ({ ...item, goals: (item.goals ?? []).filter((value) => value.id !== goal.id) }))}>{t("actions.delete")}</button>
                  </div>
                  <div className="form-grid">
                    <label className="field"><span>{t("goals.name")}</span><input value={goal.label} onChange={(event) => changeAccount(account.id, (item) => ({ ...item, goals: (item.goals ?? []).map((value) => value.id === goal.id ? { ...value, label: event.target.value } : value) }))} /></label>
                    <label className="field"><span>{t("goals.target")}</span><DecimalInput value={goal.target} onCommit={(value) => changeAccount(account.id, (item) => ({ ...item, goals: (item.goals ?? []).map((entry) => entry.id === goal.id ? { ...entry, target: Math.max(1, value) } : entry) }))} /></label>
                  </div>
                  <div className="goal-progress-label"><span>{t("goals.progress")}</span><strong>{formatCurrency(accountBalance(account))} / {formatCurrency(goal.target)} ({Math.round(progress)} %)</strong></div>
                  <div className="progress-track small"><div style={{ width: `${progress}%` }} /></div>
                  <p className="goal-forecast"><span>{t("goals.expectedDate")}</span><strong>{forecast.months === 0 ? t("goals.reached") : forecast.months === null ? t("goals.unreachable") : goalDate(forecast.months, language === "fr" ? "fr-FR" : "en-US")}</strong></p>
                </section>
              );
            })}
          </div>
          <p className="field-help">{t("goals.estimateHelp")}</p>
        </section>
      ) : <p>{t("goals.empty")}</p>}

      {simulationAccount && simulation ? (
        <section className="panel goal-panel">
          <div className="event-head"><h2>{t("goals.simulator")}</h2><select className="select" aria-label={t("goals.simulatorAccount")} value={simulationAccount.id} onChange={(event) => setSimulationAccountId(event.target.value)}>{investments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
          <p className="field-help">{simulationAccount.name} · {formatCurrency(accountBalance(simulationAccount))}</p>
          <div className="form-grid three">
            <label className="field"><span>{t("goals.simulatedDca")}</span><DecimalInput value={simulationDca} onCommit={(value) => setMonthlyDca(Math.max(0, value))} /></label>
            <label className="field"><span>{t("goals.simulatedRate")}</span><DecimalInput value={simulationRate * 100} onCommit={(value) => setAnnualRate(Math.max(-99, Math.min(100, value)) / 100)} /></label>
            <label className="field"><span>{t("goals.horizon")}</span><DecimalInput value={horizon} inputMode="numeric" onCommit={(value) => setHorizon(Math.max(1, Math.min(100, Math.round(value))))} /></label>
          </div>
          {accountProjectionRate(simulationAccount) === null && annualRate === null ? <p className="goal-warning">{t("goals.missingHistory")}</p> : null}
          <div className="goal-results">
            <div><span>{t("goals.dcaCrossing")}</span><strong>{simulation.dcaCrossing === null ? t("goals.noCrossing") : `${simulation.dcaCrossing} ${language === "fr" ? "ans" : "years"}`}</strong></div>
            <div><span>{t("goals.salaryCrossing")}</span><strong>{salary <= 0 ? t("goals.noSalary") : simulation.salaryCrossing === null ? t("goals.noCrossing") : `${simulation.salaryCrossing} ${language === "fr" ? "ans" : "years"}`}</strong></div>
            <div><span>{t("goals.salaryTarget")}</span><strong>{salary <= 0 ? t("goals.noSalary") : simulation.capitalForSalary === null ? t("goals.positiveRate") : formatCurrency(simulation.capitalForSalary)}</strong></div>
            <div><span>{t("goals.requiredDca")}</span><strong>{salary <= 0 ? t("goals.noSalary") : simulation.requiredMonthlyDca === null ? t("goals.positiveRate") : formatCurrency(simulation.requiredMonthlyDca)}</strong></div>
          </div>
          <div className="goal-chart">
            <ResponsiveContainer width="100%" height={310}>
              <LineChart data={simulation.rows}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="year" />
                <YAxis tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} width={55} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Line dataKey="capital" name={t("goals.chartCapital")} stroke="#2563eb" strokeWidth={2} dot={false} />
                <Line dataKey="contributions" name={t("goals.chartContributions")} stroke="#f59e0b" strokeWidth={2} dot={false} />
                <Line dataKey="gains" name={t("goals.chartGains")} stroke="#059669" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="field-help">{t("goals.simulatorHelp")}</p>
        </section>
      ) : null}
    </main>
  );
}
