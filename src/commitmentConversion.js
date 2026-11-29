import { active, addMonths, commitmentIsDue, installment, paymentKey, spendingCategories, validMonth } from './budget.js'

export function commitmentSpendingPlan(data, item, today) {
  const months = []
  if (item.spendingTransferFrom) return months
  const current = today.slice(0, 7)
  const last = item.end || '2100-12'
  for (let month = item.start > current ? item.start : current; month <= last; month = addMonths(month, 1)) {
    const entry = installment(data, item, month, today)
    if (entry && entry.status === 'scheduled' && entry.due >= today && !entry.partial
      && (!entry.paymentMonth || entry.paymentMonth === month)) months.push(month)
  }
  return months
}

export function convertCommitmentToSpending(data, { itemId, start, category }, today) {
  const item = data.commitments.find(source => source.id === itemId)
  if (!item) throw new Error('This commitment is no longer available.')
  const months = commitmentSpendingPlan(data, item, today)
  if (!months.length || !validMonth(start) || start < months[0] || start > months.at(-1)) {
    throw new Error('Choose a start month with an upcoming instalment to transfer.')
  }
  if (!spendingCategories.includes(category)) throw new Error('Choose a spending category.')

  const eligible = new Set(months)
  const id = crypto.randomUUID()
  const { start: scheduledStart, amount, day, frequency, scheduleFrom } = item
  const spendingSchedule = {
    start: scheduledStart, budgetFrom: start, amount, day,
    ...(frequency && { frequency }), ...(scheduleFrom && { scheduleFrom }),
  }
  const payments = { ...data.payments }
  const spending = { ...data.spending }
  let hasRetainedEntry = false

  for (const [key, payment] of Object.entries(data.payments)) {
    const [owner, month] = key.split(':')
    if (owner !== itemId) continue
    if (month < start || !active(item, month)) {
      hasRetainedEntry = true
      continue
    }

    const spendingKey = paymentKey(id, month)
    const scheduled = commitmentIsDue(item, month)
    const entry = installment(data, item, month, today)
    if (eligible.has(month)) {
      if (!scheduled || entry.amount !== amount) spending[spendingKey] = { spent: entry.amount }
      delete payments[key]
    } else if (entry) {
      payments[key] = { ...payment, amount: entry.amount, day: payment.day ?? day, oneOff: true }
      spending[spendingKey] = { spent: null }
      hasRetainedEntry = true
    } else {
      delete payments[key]
    }
  }

  const commitments = data.commitments.flatMap(source => {
    if (source.id !== itemId) return [source]
    return item.start < start || hasRetainedEntry ? [{ ...item, spendingTransferFrom: start }] : []
  })
  const categories = [...data.categories, { id, name: item.name, category, start, end: item.end, spendingSchedule }]
  return { ...data, commitments, categories, payments, spending }
}
