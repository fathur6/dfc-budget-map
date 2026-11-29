import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyBudget, spendingItemTrend } from '../src/budget.js'

const months = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03']
const item = { id: 'groceries', name: 'Groceries', start: '2026-10', end: '' }
const trend = (amounts, selected = item) => {
  const spending = Object.fromEntries(months.flatMap((month, index) => amounts[index] == null
    ? [] : [[item.id + ':' + month, { spent: amounts[index] }]]))
  return spendingItemTrend({ ...emptyBudget(), spending }, selected, months)
}

test('computes each change from the preceding month and assigns spending trend colours', () => {
  const entries = trend([20000, 23000, 21275, 21275, 0, 10000])
  assert.deepEqual(entries.map(({ amount, direction, change }) => [amount, direction, change]), [
    [20000, 'neutral', null], [23000, 'up', .15], [21275, 'down', -.075],
    [21275, 'neutral', 0], [0, 'down', -1], [10000, 'up', null],
  ])
  assert.deepEqual(entries.map(entry => entry.month), months)
})

test('distinguishes months without data from zero and ignores spending outside active dates', () => {
  const entries = trend([12000, null, 0, 0, 16000, 11000], { ...item, end: '2027-02' })
  assert.deepEqual(entries.map(({ amount, direction, change }) => [amount, direction, change]), [
    [12000, 'neutral', null], [null, 'neutral', null], [0, 'neutral', null],
    [0, 'neutral', 0], [16000, 'up', null], [null, 'neutral', null],
  ])
})
