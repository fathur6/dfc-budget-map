import assert from 'node:assert/strict'
import test from 'node:test'
import { readBackup } from '../src/backup.js'
import { categoryMonth, emptyBudget, monthSummary, projectClosingCash, projectCommitment } from '../src/budget.js'
import { recordDailyTransaction, removeDailyTransaction, transactionHistory } from '../src/dailyTransactions.js'
import { projectSavingsSupport, savingsBalance, savingsFlow } from '../src/savings.js'
import { spendingChecklist } from '../src/transfers.js'

const month = '2027-01'
const today = '2027-01-08'
const item = { id: 'food', name: 'Food', category: 'Food & household', start: month, end: '' }
const pot = { id: 'pot', name: 'Groceries pot', bank: 'Example Bank', account: '', purpose: '', goal: 50000,
  startMonth: month, reserve: 0, monthlyAmount: 0, archived: false, simulatorEnabled: true, plans: {},
  entries: [{ id: 'opening', type: 'opening', amount: 25000, date: '2027-01-01' }] }
const input = { category: item.id, month, date: today, amount: 2450, note: 'Lunch' }
const initial = () => ({ ...emptyBudget(), income: 20000, openingCash: { month, amount: 10000 },
  categories: [item], savingsJars: [pot] })

test('adds daily spending once across cash and pots, with a linked withdrawal and no synthetic cash inflow', () => {
  const start = initial()
  const cash = recordDailyTransaction(start, input, today)
  const next = recordDailyTransaction(cash, { ...input, potId: pot.id }, today)
  assert.equal(transactionHistory(next, month).length, 2)
  assert.equal(categoryMonth(next, item, month).spent, 4900)
  assert.equal(savingsBalance(next.savingsJars[0], today), 22550)
  assert.equal(savingsFlow(next.savingsJars, month, today), 0)
  assert.deepEqual(spendingChecklist(next, month), [])
  const summary = monthSummary(next, month, today)
  assert.equal(summary.spent, 4900)
  assert.equal(summary.potFundedSpending, 2450)
  assert.deepEqual(projectClosingCash(next, [month], [summary], today).balances, [27550])
  const projection = projectCommitment(next, { start: month, duration: 1, amount: 17000 }, today)
  assert.equal(projection.months[0].balance, -1900)
  assert.deepEqual(projectSavingsSupport(next.savingsJars, projection.months, today).after.impacts, [])
  assert.deepEqual(readBackup(JSON.stringify({ format: 'dfc-budget-map', version: 1, budget: next })), next)

  const entry = transactionHistory(next, month).find(transaction => transaction.potId === pot.id)
  assert.deepEqual(removeDailyTransaction(next, item, month, entry.id), cash)
  assert.equal(start.savingsJars[0].entries.length, 1)
})

test('consumes a monthly allocation without adding the expense to it a second time', () => {
  const start = { ...initial(), spending: { 'food:2027-01': { spent: 4000 } } }
  const next = recordDailyTransaction(start, { ...input, covered: true }, today)
  assert.equal(monthSummary(next, month, today).spent, 4000)
  assert.equal(categoryMonth(next, item, month).allocationLeft, 1550)
  assert.equal(spendingChecklist(next, month)[0].remaining, 1550)
  assert.throws(() => recordDailyTransaction(next, { ...input, covered: true }, today), /remaining spending allocation/)
  assert.throws(() => recordDailyTransaction(next, { ...input, potId: pot.id, amount: 25001 }, today), /pot balance negative/)
})

test('creates a default category only once and keeps a selected budget month separate from the actual date', () => {
  const next = recordDailyTransaction(initial(), { ...input, category: 'preset-petrol', date: '2026-12-24' }, today)
  const again = recordDailyTransaction(next, { ...input, category: 'preset-petrol' }, today)
  assert.equal(again.categories.filter(item => item.name === 'Petrol').length, 1)
  assert.equal(monthSummary(again, month, today).spent, 4900)
  assert.equal(monthSummary(again, '2026-12', today).spent, 0)
  assert.throws(() => recordDailyTransaction(again, { ...input, date: '2027-01-09' }, today), /today or earlier/)
})
