import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyBudget, money, parseMoney, salaryChecklistMonth, todayInZone } from '../src/budget.js'
import { applyPreferences, readPreferences, savePreferences } from '../src/preferences.js'

test('legacy preferences keep their defaults and currency can change without changing the amount', t => {
  let stored = JSON.stringify({ language: 'ms', theme: 'light' })
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const document = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => stored, setItem: (_key, value) => { stored = value },
  } })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { dataset: {} } } })
  const legacy = { language: 'ms', theme: 'light', currency: 'MYR', timeZone: 'Asia/Kuala_Lumpur' }
  t.after(() => {
    applyPreferences(legacy)
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else delete globalThis.localStorage
    if (document) Object.defineProperty(globalThis, 'document', document)
    else delete globalThis.document
  })
  assert.deepEqual(readPreferences(), legacy)
  const amount = parseMoney('1234.56')
  assert.equal(money(amount), 'RM 1,234.56')

  const selected = { ...legacy, currency: 'JPY', timeZone: 'America/New_York' }
  savePreferences(selected)
  assert.deepEqual(readPreferences(), selected)
  assert.equal(money(amount), 'JPY 1,234.56')
  assert.equal(money(-amount), '−JPY 1,234.56')
  assert.equal(todayInZone(new Date('2026-12-01T01:00:00Z')), '2026-11-30')

  stored = JSON.stringify({ ...legacy, timeZone: 'Invalid/city', currency: 'invalid' })
  assert.deepEqual(readPreferences(), legacy)
})

test('the selected zone determines when the 21st budget cutoff and month boundary begin', () => {
  const instant = new Date('2026-11-20T16:01:00Z')
  const data = emptyBudget()
  assert.equal(todayInZone(instant, 'Asia/Kuala_Lumpur'), '2026-11-21')
  assert.equal(todayInZone(instant, 'America/New_York'), '2026-11-20')
  assert.equal(salaryChecklistMonth(data, '2026-11', todayInZone(instant, 'Asia/Kuala_Lumpur')), '2026-12')
  assert.equal(salaryChecklistMonth(data, '2026-11', todayInZone(instant, 'America/New_York')), '2026-11')
  const newYear = new Date('2026-12-31T16:01:00Z')
  assert.equal(todayInZone(newYear, 'Asia/Kuala_Lumpur'), '2027-01-01')
  assert.equal(todayInZone(newYear, 'UTC'), '2026-12-31')
})
