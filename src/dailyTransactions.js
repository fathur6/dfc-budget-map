import { active, categoryMonth, paymentKey, validDate, validMonth } from './budget.js'
import { saveSavingsEntry, saveSavingsJar } from './savings.js'

export const quickCategories = [
  ['preset-food', 'Food', 'Food & household'],
  ['preset-petrol', 'Petrol', 'Transport'],
  ['preset-household', 'Household', 'Food & household'],
  ['preset-groceries', 'Groceries', 'Food & household'],
]

export const defaultTransactionShortcuts = quickCategories.map(([id]) => id)

export function transactionOptions(data, month) {
  const items = (data?.categories ?? []).filter(item => !month || active(item, month))
  return [
    ...quickCategories.map(([id, label, group]) => ({
      id, label, group,
      item: items.find(item => item.name.trim().toLowerCase() === label.toLowerCase()),
    })),
    ...items.map(item => ({ id: item.id, label: item.name, item })),
  ]
}

export function transactionHistory(data, month) {
  return data.categories.flatMap(item => (data.spending[paymentKey(item.id, month)]?.daily ?? [])
    .map(entry => ({ ...entry, item }))).sort((a, b) => b.date.localeCompare(a.date))
}

export function recordDailyTransaction(data, { category, date, month, amount, note, potId, covered }, today) {
  const option = transactionOptions(data, month).find(option => option.id === category)
  if (!option) throw new Error('Choose an active spending category.')
  if (!validMonth(month) || !validDate(date) || date > today) throw new Error('Enter a valid budget month and a transaction date of today or earlier.')
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999) throw new Error('Enter a positive amount with up to two decimal places.')
  if (typeof note !== 'string' || note.length > 65) throw new Error('Keep the transaction note within 65 characters.')

  const item = option.item ?? { id: crypto.randomUUID(), name: option.label, category: option.group, start: month, end: '' }
  const key = paymentKey(item.id, month)
  const previous = data.spending[key]
  const { base, allocationLeft, spent } = categoryMonth(data, item, month)
  if (covered && amount > allocationLeft) throw new Error('The amount exceeds the remaining spending allocation.')
  if (!covered && (spent ?? 0) + amount > 999999999) throw new Error('The monthly spending total is too large.')

  const id = crypto.randomUUID()
  const entry = { id, date, amount, ...(note && { note }), ...(potId && { potId }), ...(covered && { covered: true }) }
  const updated = potId
    ? saveSavingsEntry(data, potId, { id, date, amount, month, type: 'withdrawal', dailyExpense: true }, today)
    : data
  return {
    ...updated,
    categories: option.item ? data.categories : [...data.categories, item],
    spending: { ...data.spending, [key]: { spent: base, ...previous, daily: [...(previous?.daily ?? []), entry] } },
  }
}

export function removeDailyTransaction(data, item, month, id) {
  const key = paymentKey(item.id, month)
  const previous = data.spending[key]
  const entry = previous?.daily?.find(transaction => transaction.id === id)
  if (!entry) throw new Error('This transaction is no longer available.')
  const { daily, ...base } = previous
  const remaining = daily.filter(transaction => transaction.id !== id)
  const spending = { ...data.spending }
  if (remaining.length) spending[key] = { ...base, daily: remaining }
  else if (base.spent != null || item.spendingSchedule) spending[key] = base
  else delete spending[key]

  if (!entry.potId) return { ...data, spending }
  const jar = data.savingsJars.find(jar => jar.id === entry.potId)
  return { ...saveSavingsJar(data, { ...jar, entries: jar.entries.filter(withdrawal => withdrawal.id !== id) }), spending }
}
