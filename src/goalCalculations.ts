import { accountBalance, sum } from "./calculations";
import type { Account } from "./types";

const monthNumber = (year: number, monthIndex: number) => year * 12 + monthIndex;
const currentMonth = (today: Date) => monthNumber(today.getFullYear(), today.getMonth());
const validRate = (rate: number) => Number.isFinite(rate) && rate > -1;

// Dated month-end observations give a weighted average of interval returns.
export const observedAnnualReturn = (account: Account, today = new Date()): number | null => {
  const observations = (account.actualBalances ?? [])
    .flatMap((row) => row.months.map((value, monthIndex) => ({ key: monthNumber(row.year, monthIndex), value })))
    .filter(({ key, value }) => key <= currentMonth(today) && Number.isFinite(value) && value > 0)
    .sort((a, b) => a.key - b.key);

  let weightedMonthlyReturn = 0;
  let weight = 0;
  for (let i = 1; i < observations.length; i += 1) {
    const first = observations[i - 1];
    const last = observations[i];
    const months = last.key - first.key;
    if (months <= 0) continue;
    const flows = account.entries.flatMap((row) => row.months.map((value, monthIndex) => ({ key: monthNumber(row.year, monthIndex), value })))
      .filter(({ key }) => key > first.key && key <= last.key);
    const deposits = sum(flows.map((flow) => flow.value));
    // Modified Dietz approximation: contributions are assumed to arrive halfway
    // through the observation interval, so they are not counted as market gains.
    const exposure = first.value + deposits / 2;
    if (exposure <= 0) continue;
    const intervalReturn = (last.value - first.value - deposits) / exposure;
    if (intervalReturn <= -1) continue;
    const monthlyEquivalent = Math.pow(1 + intervalReturn, 1 / months) - 1;
    if (!validRate(monthlyEquivalent)) continue;
    const intervalWeight = exposure * months;
    weightedMonthlyReturn += monthlyEquivalent * intervalWeight;
    weight += intervalWeight;
  }
  if (weight <= 0) return null;
  const meanMonthly = weightedMonthlyReturn / weight;
  return validRate(meanMonthly) ? Math.pow(1 + meanMonthly, 12) - 1 : null;
};

// With only a current valuation, infer a single approximate annualized return
// over the deposit history. This is not a series of observed monthly returns:
// currentValue is assumed to be up to date as of `today`.
export const currentValueAnnualReturn = (account: Account, today = new Date()): number | null => {
  if (account.currentValue === undefined || !Number.isFinite(account.currentValue) || account.currentValue <= 0) return null;
  const last = currentMonth(today);
  const flows = account.entries
    .flatMap((row) => row.months.map((value, monthIndex) => ({ key: monthNumber(row.year, monthIndex), value })))
    .filter(({ key, value }) => key <= last && Number.isFinite(value) && value !== 0)
    .sort((a, b) => a.key - b.key);
  if (!flows.length || flows[0].value <= 0 || account.startBalance < 0) return null;
  const months = last - flows[0].key + 1;
  if (months <= 0) return null;
  const deposits = sum(flows.map(({ value }) => value));
  // Modified Dietz approximation over the entire holding period, with flows
  // at mid-month. Earlier deposits have longer exposure to market fluctuations.
  const exposure = account.startBalance + sum(flows.map(({ key, value }) => value * (last - key + 0.5) / months));
  if (exposure <= 0) return null;
  const periodReturn = (account.currentValue - account.startBalance - deposits) / exposure;
  if (periodReturn <= -1) return null;
  const rate = Math.pow(1 + periodReturn, 12 / months) - 1;
  return validRate(rate) ? rate : null;
};

export const accountRateSource = (account: Account, today = new Date()): "fixed" | "observations" | "currentValue" | "missing" => {
  if ((account.projectionRateMode ?? (account.type === "cash" ? "fixed" : "observed")) === "fixed") return "fixed";
  if (observedAnnualReturn(account, today) !== null) return "observations";
  return currentValueAnnualReturn(account, today) !== null ? "currentValue" : "missing";
};

export const accountProjectionRate = (account: Account, today = new Date()): number | null => {
  const mode = account.projectionRateMode ?? (account.type === "cash" ? "fixed" : "observed");
  if (mode === "observed") return observedAnnualReturn(account, today) ?? currentValueAnnualReturn(account, today);
  const rate = account.expectedReturn ?? 0;
  return validRate(rate) ? rate : null;
};

export const recentWeightedMonthlyDeposit = (account: Account, today = new Date()) => {
  const deposits = account.entries.flatMap((row) => row.months.map((value, monthIndex) => ({ key: monthNumber(row.year, monthIndex), value })))
    .filter(({ key, value }) => key <= currentMonth(today) && Number.isFinite(value));
  const active = deposits.filter(({ value }) => value !== 0);
  if (!active.length) return 0;
  const last = Math.max(...active.map(({ key }) => key));
  const first = Math.max(last - 5, Math.min(...active.map(({ key }) => key)));
  const byMonth = new Map(deposits.map(({ key, value }) => [key, value]));
  let weightedTotal = 0;
  let totalWeight = 0;
  for (let key = first; key <= last; key += 1) {
    const weight = key - first + 1;
    weightedTotal += (byMonth.get(key) ?? 0) * weight;
    totalWeight += weight;
  }
  return weightedTotal / totalWeight;
};

export const monthlyGrowthRate = (annualRate: number) => Math.pow(1 + annualRate, 1 / 12) - 1;

export const projectAccountGoal = (account: Account, target: number, today = new Date(), maxMonths = 1200) => {
  const balance = accountBalance(account);
  const deposit = recentWeightedMonthlyDeposit(account, today);
  const rate = accountProjectionRate(account, today);
  if (balance >= target) return { months: 0, value: balance, deposit, rate };
  if (rate === null || !Number.isFinite(target) || target <= 0) return { months: null, value: balance, deposit, rate };
  const monthlyRate = monthlyGrowthRate(rate);
  let value = balance;
  for (let months = 1; months <= maxMonths; months += 1) {
    value = value * (1 + monthlyRate) + deposit;
    if (value >= target) return { months, value, deposit, rate };
    if (!Number.isFinite(value)) break;
  }
  return { months: null, value: balance, deposit, rate };
};

export const compoundDcaSimulation = (capital: number, monthlyDca: number, annualRate: number, salaryMonthly: number, years: number) => {
  const monthlyRate = validRate(annualRate) ? monthlyGrowthRate(annualRate) : 0;
  const salaryAnnual = Math.max(0, salaryMonthly) * 12;
  const dcaAnnual = Math.max(0, monthlyDca) * 12;
  const rows = [{ year: 0, capital, contributions: 0, gains: 0, annualGains: 0 }];
  let value = Math.max(0, capital);
  let cumulativeContributions = 0;
  let dcaCrossing: number | null = null;
  let salaryCrossing: number | null = null;
  for (let year = 1; year <= years; year += 1) {
    let annualGains = 0;
    for (let month = 0; month < 12; month += 1) {
      const gain = value * monthlyRate;
      annualGains += gain;
      value += gain + Math.max(0, monthlyDca);
      cumulativeContributions += Math.max(0, monthlyDca);
    }
    rows.push({ year, capital: value, contributions: cumulativeContributions, gains: value - capital - cumulativeContributions, annualGains });
    if (annualRate > 0 && dcaAnnual > 0 && dcaCrossing === null && annualGains >= dcaAnnual) dcaCrossing = year;
    if (annualRate > 0 && salaryAnnual > 0 && salaryCrossing === null && annualGains >= salaryAnnual) salaryCrossing = year;
  }
  const capitalForSalary = annualRate > 0 ? salaryAnnual / annualRate : null;
  const months = years * 12;
  const annuity = monthlyRate === 0 ? months : (Math.pow(1 + monthlyRate, months) - 1) / monthlyRate;
  const requiredMonthlyDca = capitalForSalary !== null && annuity > 0
    ? Math.max(0, (capitalForSalary - capital * Math.pow(1 + monthlyRate, months)) / annuity)
    : null;
  return { rows, dcaCrossing, salaryCrossing, capitalForSalary, requiredMonthlyDca, salaryAnnual, dcaAnnual };
};
