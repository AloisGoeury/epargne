import type { SavingsProject } from "./types";

// Distribute whole cents using largest remainders so all shares add up to the envelope.
function splitCents(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map(weight => sum ? total * weight / sum : total / weights.length);
  const parts = exact.map(Math.floor);
  const order = exact.map((value, index) => ({ index, fraction: value - parts[index] }))
    .sort((a, b) => b.fraction - a.fraction);
  const remainder = total - parts.reduce((a, b) => a + b, 0);
  for (const { index } of order.slice(0, remainder)) parts[index]++;
  return parts;
}

export function parallelShares(projects: SavingsProject[], monthly: number) {
  const known = projects.flatMap(p => p.allocationWeight === undefined ? [] : [p.allocationWeight]);
  const defaultWeight = known.reduce((a, b) => a + b, 0) / known.length || 1;
  return splitCents(Math.max(0, Math.round(monthly * 100)), projects.map(p => p.allocationWeight ?? defaultWeight));
}

export function adjustShare(projects: SavingsProject[], monthly: number, index: number, amount: number) {
  const capacity = Math.max(0, Math.round(monthly * 100));
  if (!capacity || projects.length < 2) return projects;
  const share = Math.max(0, Math.min(capacity, Math.round(amount * 100)));
  const others = parallelShares(projects, monthly).filter((_, i) => i !== index);
  const weights = splitCents(capacity - share, others);
  weights.splice(index, 0, share);
  return projects.map((project, i) => ({ ...project, allocationWeight: weights[i] }));
}

// Jump between completion months. In a completion month only the unused
// cents flow onwards. A chain ending in a fully funded cycle releases the cash.
function forecastTransfers(projects: SavingsProject[], shares: number[], balances: number[]) {
  const remaining = [...balances];
  const ids = new Map(projects.map((project, i) => [project.id, i]));
  const destinations = projects.map(p => ids.get(p.transferTo ?? "") ?? -1);
  const months = remaining.map<number | null>(amount => amount ? null : 0);
  let nextPayments = remaining.map(() => 0);
  let elapsed = 0;
  function receiver(start: number) {
    let i = start;
    for (let hops = 0; i >= 0 && hops < projects.length; hops++) {
      if (remaining[i] > 0) return i;
      i = destinations[i];
    }
    return -1;
  }
  while (true) {
    const rates = remaining.map(() => 0);
    shares.forEach((amount, i) => {
      const target = receiver(i);
      if (target >= 0) rates[target] += amount;
    });
    const untilCompletion = Math.min(...rates.map((rate, i) => rate ? Math.ceil(remaining[i] / rate) : Infinity));
    if (!Number.isFinite(untilCompletion)) break;
    if (elapsed === 0 && untilCompletion > 1) nextPayments = [...rates];
    const skip = untilCompletion - 1;
    remaining.forEach((_, i) => { remaining[i] -= skip * rates[i]; });
    const before = [...remaining];
    rates.forEach((amount, i) => {
      let target = receiver(i);
      while (amount > 0 && target >= 0) {
        const payment = Math.min(amount, remaining[target]);
        remaining[target] -= payment;
        amount -= payment;
        if (amount > 0) target = receiver(target);
      }
    });
    elapsed += untilCompletion;
    if (elapsed === 1) nextPayments = before.map((value, i) => value - remaining[i]);
    remaining.forEach((value, i) => { if (!value && months[i] === null) months[i] = elapsed; });
  }
  return { months, nextPayments };
}

// Work in cents so the unused part of a final instalment goes to the next project.
export function planProjects(projects: SavingsProject[], monthly: number, today = new Date(), mode: "priority" | "parallel" = "priority") {
  const capacity = Math.max(0, Math.round(monthly * 100));
  const shares = mode === "parallel" ? parallelShares(projects, monthly) : null;
  const balances = projects.map(project => Math.max(0, Math.round(project.target * 100) - Math.round(project.reserved * 100)));
  const transfers = shares && projects.some(p => p.transferTo) ? forecastTransfers(projects, shares, balances) : null;
  let cumulative = 0;
  return projects.map((project, index) => {
    const remaining = balances[index];
    const share = shares?.[index] ?? capacity;
    const nextPayment = transfers?.nextPayments[index] ?? Math.min(remaining, shares ? share : Math.max(0, capacity - cumulative));
    cumulative += remaining;
    const toFund = shares ? remaining : cumulative;
    const baseline = remaining === 0 ? 0 : share ? Math.ceil(toFund / share) : null;
    const months = transfers ? transfers.months[index] : baseline;
    const alone = capacity ? Math.ceil(remaining / capacity) : null;
    const [year, month] = (project.deadline ?? "").split("-").map(Number);
    const horizon = year && month ? (year - today.getFullYear()) * 12 + month - 1 - today.getMonth() : null;
    const required = horizon !== null && horizon > 0 && remaining > 0 ? Math.ceil(toFund / horizon) / 100 : null;
    return { project, baseline, share: share / 100, remaining: remaining / 100, nextPayment: nextPayment / 100, months, horizon, required,
      delay: !shares && months !== null && alone !== null ? months - alone : 0 };
  });
}

// For a fixed envelope, moving a cent from B to A can only advance A and
// delay B: any money A would have received via B now reaches A directly.
// The smallest share meeting A's deadline therefore gives B its best chance.
export function suggestDeadlineSplit(rows: ReturnType<typeof planProjects>, first: number, second: number) {
  const a = rows[first];
  const b = rows[second];
  if (!a || !b || first === second || !a.horizon || !b.horizon || a.horizon <= 0 || b.horizon <= 0) return null;
  const firstDeadline = a.horizon;
  const secondDeadline = b.horizon;
  const projects = rows.map(r => r.project);
  const balances = rows.map(r => Math.round(r.remaining * 100));
  const current = rows.map(r => Math.round(r.share * 100));
  if (![...balances, ...current].every(Number.isSafeInteger) || !Number.isSafeInteger(balances[first] + balances[second])) return null;
  const currentPair = current[first] + current[second];
  const fixed = current.reduce((total, value) => total + value, 0) - currentPair;

  function forecast(pairBudget: number, firstShare: number, routes = projects) {
    const shares = [...current];
    shares[first] = firstShare;
    shares[second] = pairBudget - firstShare;
    const { months } = forecastTransfers(routes, shares, balances);
    return { shares, months };
  }

  function protectDeadline(pairBudget: number, protectedIndex: number, deadline: number, routes = projects) {
    const simulate = (share: number) => forecast(pairBudget, protectedIndex === first ? share : pairBudget - share, routes);
    let low = 0;
    let high = pairBudget;
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if ((simulate(mid).months[protectedIndex] ?? Infinity) <= deadline) high = mid;
      else low = mid + 1;
    }
    const candidate = simulate(low);
    return (candidate.months[protectedIndex] ?? Infinity) <= deadline ? candidate : null;
  }

  function tryBudget(pairBudget: number, preserveSplit = false) {
    const candidate = protectDeadline(pairBudget, first, firstDeadline);
    if (!candidate || (candidate.months[second] ?? Infinity) > secondDeadline) return null;
    if (!preserveSplit) return candidate;
    // Among feasible splits, stay as close as possible to the existing proportions.
    const fraction = currentPair ? current[first] / currentPair : 0.5;
    let low = candidate.shares[first];
    let high = Math.max(low, Math.round(pairBudget * fraction));
    while (low < high) {
      const mid = low + Math.ceil((high - low) / 2);
      if ((forecast(pairBudget, mid).months[second] ?? Infinity) <= secondDeadline) low = mid;
      else high = mid - 1;
    }
    return forecast(pairBudget, low);
  }

  let budget = currentPair;
  if (!tryBudget(budget)) {
    let low = budget + 1;
    let high = Math.ceil(balances[first] / firstDeadline) + Math.ceil(balances[second] / secondDeadline);
    while (low < high) {
      const mid = low + Math.floor((high - low) / 2);
      if (tryBudget(mid)) high = mid;
      else low = mid + 1;
    }
    budget = low;
  }
  const result = tryBudget(budget, true);
  const alternatives = budget > currentPair ? [first, second].map(protectedIndex => {
    const otherIndex = protectedIndex === first ? second : first;
    const routes = projects.map((project, i) => {
      if (i === protectedIndex) return { ...project, transferTo: projects[otherIndex].id };
      if (i === otherIndex && project.transferTo === projects[protectedIndex].id) return { ...project, transferTo: undefined };
      return project;
    });
    const deadline = protectedIndex === first ? firstDeadline : secondDeadline;
    return { protectedIndex, otherIndex, routes, split: protectDeadline(currentPair, protectedIndex, deadline, routes) };
  }) : [];
  return result && { ...result, alternatives, currentTotal: (currentPair + fixed) / 100, total: (budget + fixed) / 100, gap: (budget - currentPair) / 100 };
}
