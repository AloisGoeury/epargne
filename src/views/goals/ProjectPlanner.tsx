import { useState, type FormEvent } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { budgetAvailableForSavings, budgetIncome } from "../../calculations";
import { adjustShare, planProjects } from "../../projectPlan";
import { useI18n } from "../../i18n";
import { DecimalInput } from "../../shared/components/DecimalInput";
import { DeadlineSuggestion } from "./DeadlineSuggestion";
import { ViewHeader } from "../../shared/components/ViewHeader";
import type { SavingsModel, SavingsProject } from "../../types";

type Props = { model: SavingsModel; setModel: (model: SavingsModel) => void; onSave: () => void };

function ProjectForm({ initial, onSubmit, onCancel }: {
  initial?: SavingsProject; onSubmit: (project: SavingsProject) => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const [label, setLabel] = useState(initial?.label ?? "");
  const [target, setTarget] = useState(initial ? String(initial.target) : "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    onSubmit({ ...initial, id: initial?.id ?? crypto.randomUUID(), label: label.trim(), target: Number(target),
      reserved: Number(fields.get("reserved")), deadline: String(fields.get("deadline")) || undefined });
  }
  return <form className="panel goal-create-panel" onSubmit={submit}>
    <h2>{t(initial ? "plan.edit" : "goals.add")}</h2>
    {!initial && <div className="project-presets">{[["MacBook Pro", 5000], [t("plan.home"), 20000]].map(([name, amount]) =>
      <button type="button" className="project-preset" key={name} onClick={() => { setLabel(String(name)); setTarget(String(amount)); }}>{name} · {Number(amount).toLocaleString()} €</button>
    )}</div>}
    <div className="form-grid">
      <label className="field"><span>{t("goals.name")}</span><input autoFocus required pattern=".*\S.*" value={label} onChange={e => setLabel(e.target.value)} /></label>
      <label className="field"><span>{t("plan.target")}</span><input required type="number" min=".01" step=".01" value={target} onChange={e => setTarget(e.target.value)} /></label>
      <label className="field"><span>{t("plan.reserved")}</span><input type="number" min="0" max={target || undefined} step=".01" name="reserved" defaultValue={initial?.reserved ?? 0} /></label>
      <label className="field"><span>{t("plan.deadline")}</span><input type="month" name="deadline" defaultValue={initial?.deadline} /></label>
    </div>
    <div className="goal-create-actions"><button className="action-button" type="submit">{t(initial ? "plan.apply" : "goals.create")}</button><button className="link-button" type="button" onClick={onCancel}>{t("actions.cancel")}</button></div>
  </form>;
}

export function ProjectPlanner({ model, setModel, onSave }: Props) {
  const { t, language, formatCurrency: money, formatCurrencyPrecise } = useI18n();
  const [editor, setEditor] = useState<string | null>(null);
  const plan = model.projectPlan ?? { projects: [] };
  const available = Math.max(0, budgetAvailableForSavings(model));
  const monthly = plan.monthly ?? Math.max(0, Math.min(available, model.budget.targetSavings ?? available));
  const today = new Date();
  const parallel = plan.mode === "parallel";
  const rows = planProjects(plan.projects, monthly, today, plan.mode);
  const update = (projects: SavingsProject[]) => setModel({ ...model, projectPlan: { ...plan, projects } });
  function move(index: number, offset: number) {
    const projects = [...plan.projects];
    projects.splice(index + offset, 0, ...projects.splice(index, 1));
    update(projects);
  }
  function date(months: number) {
    const value = new Date(today.getFullYear(), today.getMonth() + months, 1);
    return Number.isFinite(value.getTime()) ? value.toLocaleDateString(language, { month: "long", year: "numeric" }) : t("plan.beyond");
  }
  return <>
    <ViewHeader eyebrow={t("nav.goals")} title={t("plan.title")} actions={<button className="action-button" onClick={onSave}>{t("goals.save")}</button>} />
    <section className="panel project-budget">
      <div><h2>{t("plan.budget")}</h2><div className="project-modes" role="group" aria-label={t("plan.mode")}>
        {(["priority", "parallel"] as const).map(mode => <button key={mode} type="button" aria-pressed={mode === (plan.mode ?? "priority")}
          onClick={() => setModel({ ...model, projectPlan: { ...plan, mode } })}>{t(mode === "priority" ? "plan.sequential" : "plan.parallel")}</button>)}
      </div><p>{t(parallel ? "plan.parallelMethod" : "plan.method")}</p></div>
      <label className="field"><span>{t("plan.monthly")}</span><DecimalInput value={monthly} onCommit={value => setModel({ ...model, projectPlan: { ...plan, monthly: Math.max(0, value) } })} /></label>
      <p className="project-budget-note">{budgetIncome(model) > 0 ? t("plan.available", { amount: money(available) }) : t("plan.unknown")}
        {budgetIncome(model) > 0 && monthly > available && <strong> {t("plan.over", { amount: money(monthly - available) })}</strong>}</p>
    </section>
    <div className="event-head project-heading"><h2>{t(parallel ? "plan.split" : "plan.projects")}</h2><button className="action-button compact" onClick={() => setEditor("new")}><Plus size={16}/>{t("goals.add")}</button></div>
    {editor && <ProjectForm key={editor} initial={plan.projects.find(p => p.id === editor)} onCancel={() => setEditor(null)} onSubmit={project => {
      update(editor === "new" ? [...plan.projects, project] : plan.projects.map(p => p.id === editor ? project : p));
      setEditor(null);
    }} />}
    {parallel && rows.length > 0 && <section className="panel project-split" aria-label={t("plan.split")}>
      {rows.map(({ project, share, months, baseline }, index) => {
        const disabled = rows.length === 1 || monthly <= 0;
        const change = (amount: number) => update(adjustShare(plan.projects, monthly, index, amount));
        const label = t("plan.share", { name: project.label });
        return <div className="project-split-row" key={project.id}>
          <div><strong>{project.label}</strong><small>{months === null ? t("plan.paused") : months === 0 ? t("plan.funded") : date(months)}</small></div>
          <input type="range" aria-label={label} aria-valuetext={formatCurrencyPrecise(share)} min="0" max={monthly} step="0.01" value={share} disabled={disabled}
            onChange={e => change(e.currentTarget.valueAsNumber)} />
          <label className="project-share-input"><input type="number" aria-label={label} min="0" max={monthly} step="0.01" value={share} disabled={disabled}
            onChange={e => change(e.currentTarget.valueAsNumber || 0)} /><span>€</span></label>
          {rows.length > 1 && <label className="field project-transfer"><span>{t("plan.transfer", { name: project.label })}</span>
            <select value={project.transferTo ?? ""} onChange={e => update(plan.projects.map(p => p.id === project.id ? { ...p, transferTo: e.target.value || undefined } : p))}>
              <option value="">{t("plan.release")}</option>
              {plan.projects.filter(p => p.id !== project.id).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select></label>}
          {plan.projects.some(p => p.transferTo === project.id) && <p className="project-comparison" aria-live="polite">{
            months === null ? t("plan.noTransferDate") : baseline === null ? t("plan.newDate", { date: date(months) }) :
            t("plan.compare", { before: date(baseline), after: date(months), gain: baseline - months })
          }</p>}
        </div>;
      })}
    </section>}
    {parallel && <DeadlineSuggestion rows={rows} date={date} apply={(amount, projects) => setModel({ ...model, projectPlan: { ...plan, monthly: amount, projects } })} />}
    {!rows.length && !editor && <p className="panel project-empty">{t("plan.empty")}</p>}
    <div className="goal-list">{rows.map(({ project, share, remaining, nextPayment, months, horizon, required, delay }, index) => {
      const late = horizon !== null && remaining > 0 && (months === null || months > horizon);
      const status = !remaining ? "plan.funded" : late ? "plan.late" : months === null ? "plan.paused" : horizon !== null ? "plan.onTime" : "plan.forecast";
      return <article className="panel project-card" key={project.id}>
        <div className="event-head"><div>{!parallel && <small>{t("plan.priority", { n: index + 1 })}</small>}<h3>{project.label}</h3></div>
          <span className={'project-status ' + (late || months === null ? 'attention' : '')}>{t(status)}</span></div>
        <div className="goal-progress-label"><span>{t("plan.setAside")}</span><strong>{money(project.reserved)} / {money(project.target)}</strong></div>
        <div className="progress-track small"><div style={{ width: Math.min(100, project.reserved / project.target * 100) + "%" }} /></div>
        <div className="goal-results"><div><span>{t("plan.next")}</span><strong>{money(nextPayment)}</strong></div>
          <div><span>{t("plan.ready")}</span><strong>{months === null ? "—" : date(months)}</strong></div></div>
        {horizon !== null && <p>{t("plan.by", { date: date(horizon) })}</p>}
        {delay > 0 && <p>{t("plan.delay", { months: delay })}</p>}
        {late && required !== null && !(parallel && rows.filter(r => r.remaining > 0 && r.horizon !== null && r.horizon > 0).length === 2 && horizon !== null && horizon > 0) && <p className="goal-warning">{t(parallel && plan.projects.some(p => p.transferTo === project.id) ? "plan.fixedDeadline" : parallel ? "plan.adjustShare" : "plan.adjust", { amount: formatCurrencyPrecise(required), gap: formatCurrencyPrecise(required - (parallel ? share : monthly)) })}</p>}
        {late && horizon !== null && horizon <= 0 && <p className="goal-warning">{t("plan.expired", { amount: money(remaining) })}</p>}
        {remaining > 0 && months === null && <p>{t(parallel && monthly > 0 ? "plan.zeroShare" : "plan.zero")}</p>}
        {remaining > 0 && horizon === null && <p className="field-help">{t("plan.setDate")}</p>}
        <div className="project-actions">
          {!parallel && rows.length > 1 && <><button aria-label={t("plan.up", { name: project.label })} disabled={!index} onClick={() => move(index,-1)}><ArrowUp size={16}/></button>
          <button aria-label={t("plan.down", { name: project.label })} disabled={index === rows.length - 1} onClick={() => move(index,1)}><ArrowDown size={16}/></button></>}
          <button className="link-button" onClick={() => setEditor(project.id)}>{t("plan.edit")}</button>
          <button className="link-button danger" onClick={() => { update(plan.projects.filter(p => p.id !== project.id).map(p => p.transferTo === project.id ? { ...p, transferTo: undefined } : p)); if (editor === project.id) setEditor(null); }}>{t("actions.delete")}</button>
        </div>
      </article>;
    })}</div>
  </>;
}
