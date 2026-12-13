import assert from 'node:assert/strict'
import test from 'node:test'
import { readBackup } from '../src/backup.js'
import { categoryMonth, emptyBudget, installment, monthSummary, paymentKey } from '../src/budget.js'
import { commitmentSpendingPlan, convertCommitmentToSpending, editCommitmentSpendingTransfer } from '../src/commitmentConversion.js'
import { convertSpendingToCommitment } from '../src/spendingConversion.js'
import { commitmentChecklist, spendingChecklist } from '../src/transfers.js'

const today = '2026-11-25'
const item = { id: 'subscription', name: 'Storage plan', category: 'Subscriptions',
  start: '2026-10', end: '2027-04', amount: 5600, day: 15 }
const convert = (budget, start, date = today) =>
  convertCommitmentToSpending(budget, { itemId: item.id, start, category: 'Subscriptions' }, date)

test('moves only regular upcoming instalments and keeps cash flow and arrears intact', () => {
  const budget = {
    ...emptyBudget(), income: 100000, commitments: [item],
    payments: {
      'subscription:2026-10': { status: 'paid', paidDate: '2026-10-12' },
      'subscription:2026-11': { amount: 5600, partial: { paid: 1000, month: '2026-12', settled: false } },
      'subscription:2027-01': { status: 'paid', amount: 6100, paymentMonth: '2026-11', paidDate: today },
      'subscription:2027-02': { amount: 6800 },
      'subscription:2027-03': { paymentMonth: '2027-04' },
    },
  }
  assert.deepEqual(commitmentSpendingPlan(budget, item, today), ['2026-12', '2027-02', '2027-04'])
  assert.throws(() => convert(budget, '2026-10'), /upcoming instalment/)
  const converted = convert(budget, '2026-12')
  const [spending] = converted.categories
  const [history] = converted.commitments

  for (const month of ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05']) {
    assert.equal(monthSummary(converted, month, today).balance, monthSummary(budget, month, today).balance, month)
  }
  assert.equal(installment(converted, history, '2026-12', today), null)
  assert.equal(installment(converted, history, '2027-01', today).status, 'paid')
  assert.equal(installment(converted, history, '2027-03', today).paymentMonth, '2027-04')
  assert.deepEqual(commitmentChecklist(converted, '2026-12', today).map(row => row.remaining), [4600])
  assert.equal(spendingChecklist(converted, '2026-12')[0].amount, 5600)
  assert.equal(spendingChecklist(converted, '2027-01').length, 0)
  assert.equal(categoryMonth(converted, spending, '2027-02').spent, 6800)
  assert.equal(categoryMonth(converted, spending, '2027-05'), null)
  assert.throws(() => convert(converted, '2027-02'), /upcoming instalment/)
  assert.deepEqual(readBackup(JSON.stringify({ format: 'dfc-budget-map', version: 1, budget: converted })), converted)
})

test('keeps yearly renewal months and an open-ended schedule without generating monthly records', () => {
  const yearly = { ...item, start: '2027-02', end: '', frequency: 'yearly', scheduleFrom: '2027-02-15' }
  const budget = { ...emptyBudget(), commitments: [yearly] }
  const converted = convert(budget, '2027-02')
  const [spending] = converted.categories
  assert.deepEqual(converted.commitments, [])
  assert.deepEqual(converted.spending, {})
  assert.equal(categoryMonth(converted, spending, '2027-03').spent, null)
  assert.equal(categoryMonth(converted, spending, '2033-02').spent, 5600)
  assert.equal(categoryMonth(converted, spending, '2033-12').spent, null)
  assert.equal(spendingChecklist(converted, '2033-02')[0].amount, 5600)
})

test('keeps earlier upcoming instalments in commitments when choosing a later start month', () => {
  const budget = { ...emptyBudget(), commitments: [{ ...item, start: '2026-12' }] }
  const converted = convert(budget, '2027-02')
  const [spending] = converted.categories
  const [history] = converted.commitments
  assert.equal(installment(converted, history, '2027-01', today).amount, 5600)
  assert.equal(installment(converted, history, '2027-02', today), null)
  assert.equal(categoryMonth(converted, spending, '2027-01'), null)
  assert.equal(categoryMonth(converted, spending, '2027-02').spent, 5600)
})

test('retains original payments and derived spending when later moving a spending schedule back', () => {
  const future = { ...item, start: '2026-12' }
  const budget = {
    ...emptyBudget(), income: 100000, commitments: [future],
    payments: { 'subscription:2027-02': { status: 'paid', amount: 5600, paidDate: today, paymentMonth: '2026-11' } },
  }
  const converted = convert(budget, future.start)
  const [spending] = converted.categories
  const again = convertSpendingToCommitment(converted, { itemId: spending.id, start: '2026-12',
    amount: 5600, day: 15, category: 'Subscriptions' }, '2027-01-25')

  for (const month of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04']) {
    assert.equal(monthSummary(again, month, '2027-01-25').balance,
      monthSummary(converted, month, '2027-01-25').balance, month)
  }
  assert.deepEqual(again.categories, [])
  assert.equal(again.payments[paymentKey(future.id, '2027-02')].paidDate, today)
})

test('edits a legacy transfer beyond the visible months in either direction without duplicating cash flow', () => {
  const original = { ...emptyBudget(), income: 100000, commitments: [{ ...item, end: '' }],
    payments: {
      'subscription:2027-01': { status: 'paid', paymentMonth: '2026-11', paidDate: today, amount: 5600 },
      'subscription:2027-02': { amount: 6250 },
    } }
  const far = convert(original, '2028-12')
  delete far.commitments[0].spendingTargetId
  const early = editCommitmentSpendingTransfer(far, { itemId: item.id, start: '2026-12' }, today)
  const later = editCommitmentSpendingTransfer(early, { itemId: item.id, start: '2027-04' }, today)
  const id = far.categories[0].id
  assert.equal(early.categories[0].id, id)
  assert.equal(later.categories[0].start, '2027-04')
  assert.equal(later.payments['subscription:2027-02'].amount, 6250)
  assert.equal(later.payments['subscription:2027-01'].paidDate, today)
  for (const month of ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2028-12']) {
    assert.equal(monthSummary(early, month, today).balance, monthSummary(far, month, today).balance, month)
    assert.equal(monthSummary(later, month, today).balance, monthSummary(early, month, today).balance, month)
  }
  assert.deepEqual(readBackup(JSON.stringify({ format: 'dfc-budget-map', version: 1, budget: later })), later)
})

test('preserves a spending transfer already marked complete when editing the month', () => {
  const converted = convert({ ...emptyBudget(), commitments: [item] }, '2026-12')
  const key = paymentKey(converted.categories[0].id, '2027-01')
  converted.spending[key] = { spent: 5600, transferred: true }
  assert.throws(() => editCommitmentSpendingTransfer(converted, { itemId: item.id, start: '2027-02' }, today),
    /keeps recorded spending/)
  const revised = editCommitmentSpendingTransfer(converted, { itemId: item.id, start: '2027-01' }, today)
  assert.deepEqual(revised.spending[key], converted.spending[key])
})

test('moves a current-month payment sourced from spending back as transferred without losing its amount', () => {
  const source = { id: 'cloud', name: 'Cloud', category: 'Subscriptions', start: '2026-10', end: '' }
  const initial = { ...emptyBudget(), income: 100000, categories: [source],
    spending: { 'cloud:2026-10': { spent: 5000, transferred: true }, 'cloud:2026-11': { spent: 5000, transferred: true } } }
  const asCommitment = convertSpendingToCommitment(initial, {
    itemId: source.id, start: '2026-11', amount: 5000, day: 15, category: 'Subscriptions',
  }, today)
  const [commitment] = asCommitment.commitments
  const restored = convertCommitmentToSpending(asCommitment, {
    itemId: commitment.id, start: '2026-11', category: 'Subscriptions',
  }, today)
  assert.deepEqual(restored.commitments, [])
  assert.equal(restored.categories.length, 2)
  assert.equal(spendingChecklist(restored, '2026-11')[0].transferred, true)
  for (const month of ['2026-10', '2026-11', '2026-12']) {
    assert.equal(monthSummary(restored, month, today).balance, monthSummary(asCommitment, month, today).balance)
  }
})

test('permits a current-month start while retaining an overdue current instalment without an explicit payment record', () => {
  const original = { ...emptyBudget(), income: 100000, commitments: [item] }
  const converted = convert(original, '2026-11')
  assert.equal(categoryMonth(converted, converted.categories[0], '2026-11').spent, null)
  assert.equal(installment(converted, converted.commitments[0], '2026-11', today).status, 'missed')
  for (const month of ['2026-11', '2026-12']) {
    assert.equal(monthSummary(converted, month, today).balance, monthSummary(original, month, today).balance)
  }
})
