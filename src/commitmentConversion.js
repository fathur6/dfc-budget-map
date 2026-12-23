import { active, addMonths, commitmentIsDue, dueDate, installment, paymentKey, spendingCategories, spendingReviewKey, categoryMonth, validMonth } from './budget.js'

function canMoveInstalment(entry, month, today) {
  if (!entry) return false
  if (month === today.slice(0, 7) && (entry.spendingTransferred || entry.status === 'recorded')) return true
  return entry.status === 'scheduled' && entry.due >= today && !entry.partial
    && (!entry.paymentMonth || entry.paymentMonth === month)
}

export function commitmentSpendingPlan(data, item, today) {
  const months = []
  if (item.spendingTransferFrom) return months
  const current = today.slice(0, 7)
  const last = item.end || '2100-12'
  if (item.start > current && canMoveInstalment(installment(data, item, current, today), current, today)) months.push(current)
  for (let month = item.start > current ? item.start : current; month <= last; month = addMonths(month, 1)) {
    const entry = installment(data, item, month, today)
    if (canMoveInstalment(entry, month, today)) months.push(month)
  }
  return months
}

function earliestTransferMonth(data, item, today, months) {
  const current = today.slice(0, 7)
  return months.length && active(item, current) && installment(data, item, current, today)
    ? current : months[0]
}

export function commitmentSpendingRange(data, item, today) {
  const months = commitmentSpendingPlan(data, item, today)
  return { min: earliestTransferMonth(data, item, today, months), max: months.at(-1) }
}

export function convertCommitmentToSpending(data, { itemId, start, category }, today) {
  const item = data.commitments.find(source => source.id === itemId)
  if (!item) throw new Error('This commitment is no longer available.')
  const months = commitmentSpendingPlan(data, item, today)
  if (!months.length || !validMonth(start) || start < earliestTransferMonth(data, item, today, months) || start > months.at(-1)) {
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

  const current = today.slice(0, 7)
  const currentKey = paymentKey(itemId, current)
  const sourcePayments = Object.keys(data.payments).filter(key => key.startsWith(itemId + ':'))
  if (start === current && !data.payments[currentKey]) sourcePayments.push(currentKey)
  for (const key of sourcePayments) {
    const payment = data.payments[key] ?? {}
    const [owner, month] = key.split(':')
    if (owner !== itemId) continue
    if (month < start || (!active(item, month) && !eligible.has(month))) {
      hasRetainedEntry = true
      continue
    }

    const spendingKey = paymentKey(id, month)
    const scheduled = commitmentIsDue(item, month)
    const entry = installment(data, item, month, today)
    if (eligible.has(month)) {
      if (!scheduled || entry.amount !== amount || entry.spendingTransferred || entry.status === 'recorded') {
        spending[spendingKey] = { spent: entry.amount, ...(entry.spendingTransferred && { transferred: true }) }
      }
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
    return item.start < start || hasRetainedEntry ? [{ ...item, spendingTransferFrom: start, spendingTargetId: id }] : []
  })
  const categories = [...data.categories, { id, name: item.name, category, start, end: item.end, spendingSchedule }]
  return { ...data, commitments, categories, payments, spending }
}

export function linkedSpendingTransfer(data, item) {
  if (!item.spendingTransferFrom) return null
  const matches = data.categories.filter(category => category.spendingSchedule?.budgetFrom === item.spendingTransferFrom
    && (item.spendingTargetId ? category.id === item.spendingTargetId : category.name === item.name))
  return matches.length === 1 ? matches[0] : null
}

export function spendingTransferEditRange(data, item, target, today) {
  const cutoff = item.spendingTransferFrom
  const { min: first } = commitmentSpendingRange(data, { ...item, spendingTransferFrom: undefined }, today)
  const min = first && first < cutoff ? first : cutoff
  let max = target.end || '2100-12'
  for (let month = target.start; month < max; month = addMonths(month, 1)) {
    const entry = categoryMonth(data, target, month)
    const reviewed = data.spendingConfirmations?.[month]
    if (entry.dailyTotal || (entry.spent != null && dueDate(month, target.spendingSchedule.day) < today)
      || entry.transferred || (reviewed && reviewed === spendingReviewKey(data, month))) {
      max = month > cutoff ? month : cutoff
      break
    }
  }
  return { min, max }
}

export function editCommitmentSpendingTransfer(data, { itemId, start }, today) {
  const item = data.commitments.find(source => source.id === itemId)
  const target = item && linkedSpendingTransfer(data, item)
  if (!target) throw new Error('The linked spending item could not be identified.')
  const cutoff = item.spendingTransferFrom
  const { min, max } = spendingTransferEditRange(data, item, target, today)
  if (!validMonth(start) || start < min || start > max) {
    throw new Error('Choose a month that keeps recorded spending in place.')
  }

  const schedule = target.spendingSchedule
  const payments = { ...data.payments }
  const spending = { ...data.spending }
  const original = { ...item, spendingTransferFrom: undefined }
  const movable = new Set(commitmentSpendingPlan(data, original, today))
  for (let month = start < cutoff ? start : cutoff; month < (start > cutoff ? start : cutoff); month = addMonths(month, 1)) {
    const paymentId = paymentKey(itemId, month)
    const spendingId = paymentKey(target.id, month)
    const existing = payments[paymentId]
    const originalDue = commitmentIsDue(original, month)
    if (start < cutoff) {
      const entry = installment(data, original, month, today)
      const amount = movable.has(month) ? entry.amount : null
      if (amount !== (commitmentIsDue(schedule, month) ? schedule.amount : null)
        || (amount != null && (entry.spendingTransferred || entry.status === 'recorded'))) {
        spending[spendingId] = { spent: amount, ...(amount != null && entry.spendingTransferred && { transferred: true }) }
      }
      if (amount != null) delete payments[paymentId]
      else if (entry) payments[paymentId] = { ...existing, oneOff: true, amount: entry.amount, day: existing?.day ?? item.day }
    } else {
      const amount = categoryMonth(data, target, month)?.spent ?? null
      if (existing && amount > 0) throw new Error('A commitment entry already exists for a month being moved. Review it before transferring.')
      if (!existing && (amount != null || originalDue)) {
        payments[paymentId] = { amount: amount ?? 0, ...(!originalDue && { oneOff: true }) }
      }
      delete spending[spendingId]
    }
  }

  // Preserve any gap the user created by editing the spending item's first month.
  if (start < cutoff) {
    for (let month = cutoff; month < target.start; month = addMonths(month, 1)) {
      if (commitmentIsDue(schedule, month)) spending[paymentKey(target.id, month)] = { spent: null }
    }
  }
  const targetStart = start < cutoff || start > target.start ? start : target.start
  return {
    ...data, payments, spending,
    commitments: data.commitments.map(source => source.id === itemId
      ? { ...source, spendingTransferFrom: start, spendingTargetId: target.id } : source),
    categories: data.categories.map(source => source.id === target.id
      ? { ...source, start: targetStart,
        spendingSchedule: { ...schedule, budgetFrom: start } } : source),
  }
}
