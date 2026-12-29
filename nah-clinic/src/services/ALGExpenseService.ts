import type { ALGDb, ALGExpense } from '../types/ALGTypes';
import { algInRange, type ALGRange } from './ALGMonitoringService';
import { algGenId, algNum } from '../utils/ALGUtils';
import { algIsValidDate, algWholeRupeeError } from '../utils/ALGValidate';

export const ALG_EXPENSE_CATEGORIES = ['Rent', 'Utilities', 'Medicines & stock', 'Salary', 'Supplies', 'Transport', 'Other'];
export interface ALGExpenseInput { date: string; category: string; description: string; amount: string; method: string }

export function algValidateExpense(i: ALGExpenseInput): Record<string, string> {
  const e: Record<string, string> = {}; const a = algNum(i.amount);
  if (!i.date) e.date = 'Choose the date.';
  else if (!algIsValidDate(i.date)) e.date = 'Enter a real date.';
  if (!i.category.trim()) e.category = 'Choose or type a category.';
  if (!i.amount || !Number.isFinite(a) || a <= 0) e.amount = 'Enter an amount greater than zero.';
  else { const w = algWholeRupeeError(a); if (w) e.amount = w; }
  return e;
}
export function algSaveExpense(db: ALGDb, i: ALGExpenseInput, editId?: string): ALGDb {
  const err = algValidateExpense(i); if (Object.keys(err).length) throw new Error(Object.values(err)[0]);
  const prev = editId ? db.expenses.find(x => x.id === editId) : undefined;
  if (editId && !prev) throw new Error('This expense no longer exists. It may have been deleted on another device.');
  const x: ALGExpense = { id: prev?.id ?? algGenId('ex'), date: i.date, category: i.category.trim(), description: i.description.trim(), amount: Math.round(algNum(i.amount)), method: i.method, createdAt: prev?.createdAt ?? new Date().toISOString() };
  return { ...db, expenses: prev ? db.expenses.map(e => (e.id === x.id ? x : e)) : [...db.expenses, x] };
}
export const algDeleteExpense = (db: ALGDb, id: string): ALGDb => ({ ...db, expenses: db.expenses.filter(e => e.id !== id) });
export const algExpensesIn = (db: ALGDb, r: ALGRange) => algInRange(db.expenses, r).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
export function algExpenseByCategory(list: ALGExpense[]): { category: string; amount: number; count: number }[] {
  const m = new Map<string, { category: string; amount: number; count: number }>();
  list.forEach(e => { const x = m.get(e.category) ?? { category: e.category, amount: 0, count: 0 }; x.amount += e.amount; x.count++; m.set(e.category, x); });
  return [...m.values()].sort((a, b) => b.amount - a.amount);
}
