import { Money, amountLabel, amountText } from './AmountVisibility.jsx'
import { useState } from 'react'
import { Car, Coffee, CookingPot, Fuel, HeartPulse, House, ReceiptText, ShoppingBag, ShoppingBasket, Utensils, Wallet } from 'lucide-react'
import { categoryMonth, dateLabel, moneyPrefix, monthLabel, parseMoney, paymentKey, validMonth } from './budget.js'
import { defaultTransactionShortcuts, recordDailyTransaction, removeDailyTransaction, transactionHistory, transactionOptions } from './dailyTransactions.js'
import { Modal } from './editors.jsx'
import { savingsBalance } from './savings.js'
import { t } from './preferences.js'

const optionLabel = option => option.group ? t(option.label) : option.label
const shortcutsFor = preferences => preferences.transactionShortcuts ?? defaultTransactionShortcuts
const defaultIcons = ['food', 'petrol', 'household', 'groceries']
const shortcutIcons = {
  food: ['Food', Utensils], petrol: ['Petrol', Fuel], household: ['Household', House],
  groceries: ['Groceries', ShoppingBasket], coffee: ['Coffee', Coffee], car: ['Car', Car],
  health: ['Health', HeartPulse], shopping: ['Shopping', ShoppingBag], bill: ['Bill', ReceiptText],
}
const iconsFor = preferences => defaultIcons.map((icon, index) => {
  const value = preferences.transactionShortcutIcons?.[index]
  return Object.hasOwn(shortcutIcons, value) ? value : icon
})

export function DailyTransactionSettings({ data, preferences, change, open }) {
  const options = transactionOptions(data)
  const shortcuts = shortcutsFor(preferences)
  const icons = iconsFor(preferences)

  function setShortcut(index, value) {
    const next = shortcuts.map((id, position) => position === index ? value : id === value ? shortcuts[index] : id)
    change({ ...preferences, transactionShortcuts: next })
  }

  return <section className="daily-settings" aria-labelledby="daily-settings-title">
    <h3 id="daily-settings-title">{t('Daily Transactions')}</h3>
    <label className="check-field">
      <input type="checkbox" role="switch" checked={Boolean(preferences.dailyTransactions)}
        onChange={event => change({ ...preferences, dailyTransactions: event.currentTarget.checked })} />
      {t('Enable Daily Transactions')}
    </label>
    {preferences.dailyTransactions && <>
      <fieldset className="daily-fieldset">
        <legend>{t('Quick categories')}</legend>
        <div className="form-grid">
          {shortcuts.map((id, index) => {
            const Icon = shortcutIcons[icons[index]][1]
            return <section className="daily-shortcut-setting" key={index}>
              <label className="field">
                <span>{t('Shortcut {number}', { number: index + 1 })}</span>
                <select value={options.some(option => option.id === id) ? id : defaultTransactionShortcuts[index]}
                  onChange={event => setShortcut(index, event.currentTarget.value)}>
                  {options.map(option => <option key={option.id} value={option.id}>{optionLabel(option)}</option>)}
                </select>
              </label>
              <label className="field">
                <span><Icon size={15} aria-hidden="true" /> {t('Shortcut {number} icon', { number: index + 1 })}</span>
                <select value={icons[index]} onChange={event => {
                  const value = event.currentTarget.value
                  change({ ...preferences, transactionShortcutIcons: icons.map((icon, position) => position === index ? value : icon) })
                }}>
                  {Object.entries(shortcutIcons).map(([key, [label]]) => <option key={key} value={key}>{t(label)}</option>)}
                </select>
              </label>
            </section>
          })}
        </div>
      </fieldset>
      {open && <button className="button secondary" type="button" onClick={open}>{t('Open quick entry')}</button>}
    </>}
  </section>
}

function calculate(expression) {
  const input = expression.replaceAll(' ', '').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-')
  if (!/^\d+(?:\.\d+)?(?:[+*/-]\d+(?:\.\d+)?)*$/.test(input)) return null
  const [head, ...terms] = input.match(/\d+(?:\.\d+)?|[+*/-]/g)
  let total = 0
  let term = Number(head)
  for (let index = 0; index < terms.length; index += 2) {
    const operator = terms[index]
    const next = Number(terms[index + 1])
    if (operator === '*') term *= next
    else if (operator === '/') term /= next
    else {
      total += term
      term = operator === '+' ? next : -next
    }
  }
  const cents = Math.round((total + term) * 100)
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 999999999 ? (cents / 100).toFixed(2) : null
}

function TransactionKeypad({ shortcuts, selected, selectCategory, pressKey }) {
  return <section className="daily-keypad" aria-label={t('Transaction keypad')}>
    <div className="daily-keys" role="group" aria-label={t('Calculator')}>
      {['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', '0', '.', '⌫', '+'].map(key =>
        <button key={key} type="button" className="button secondary" aria-label={key === '⌫' ? t('Backspace') : undefined}
          onClick={() => pressKey(key)}>{key}</button>)}
    </div>
    <div className="daily-quick-keys" role="group" aria-label={t('Quick categories')}>
      {shortcuts.map(({ option, icon }, index) => {
        const Icon = shortcutIcons[icon][1]
        return <button key={index} type="button" className="button secondary" aria-pressed={selected === option.id}
          onClick={() => selectCategory(option.id)}><Icon size={18} aria-hidden="true" /><span>{optionLabel(option)}</span></button>
      })}
    </div>
  </section>
}

export function DailyTransactionEditor({ data, today, viewedMonth, preferences, save, close }) {
  const [date, setDate] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selected, setSelected] = useState(shortcutsFor(preferences)[0])
  const [value, setValue] = useState('')
  const [usePot, setUsePot] = useState(false)
  const [potId, setPotId] = useState('')
  const [covered, setCovered] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [last, setLast] = useState(null)
  const [confirmRemove, setConfirmRemove] = useState('')
  const options = transactionOptions(data, month)
  const icons = iconsFor(preferences)
  const shortcuts = shortcutsFor(preferences).map((id, index) => ({
    option: options.find(option => option.id === id) ?? options[index],
    icon: icons[index],
  }))
  const category = options.find(option => option.id === selected) ?? shortcuts[0].option
  const pots = (data.savingsJars ?? []).filter(pot => !pot.archived)
  const pot = pots.find(pot => pot.id === potId)
  const calculated = calculate(value)
  const amount = parseMoney(value) ?? parseMoney(calculated)
  const spending = category.item ? categoryMonth(data, category.item, month) : null
  const allocation = spending?.allocationLeft ?? 0
  const coveredAmount = covered && allocation > 0
  const amountTooHigh = coveredAmount && amount > allocation
  const potBalance = pot && savingsBalance(pot, date)
  const potTooLow = usePot && pot && amount > potBalance
  const total = spending?.spent ?? 0
  const validAmount = amount > 0
  const history = transactionHistory(data, month)
  const latest = last && history.find(entry => entry.id === last.id)

  async function submit(event) {
    event.preventDefault()
    if (busy || !validAmount || amountTooHigh || potTooLow || (usePot && !pot)) return
    setBusy(true)
    setError('')
    try {
      const updated = recordDailyTransaction(data, {
        category: category.id, amount, date, month, note: note.trim(),
        potId: usePot ? pot.id : undefined, covered: coveredAmount,
      }, today)
      const item = category.item ?? updated.categories.at(-1)
      const record = updated.spending[paymentKey(item.id, month)].daily.at(-1)
      await save(updated)
      setLast({ id: record.id, amount })
      setValue('')
      setNote('')
      setCovered(false)
    } catch (failure) {
      setError(failure.message || 'The change could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function remove(entry) {
    setBusy(true)
    setError('')
    try {
      await save(removeDailyTransaction(data, entry.item, month, entry.id))
      setConfirmRemove('')
      if (last?.id === entry.id) setLast(null)
    } catch (failure) {
      setError(failure.message || 'The change could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  function selectCategory(id) {
    setSelected(id)
    setCovered(false)
  }

  return <Modal title={t('Add transaction')} close={close} busy={busy} className="daily-modal">
    <form className="editor daily-editor" onSubmit={submit}>
      <fieldset className="daily-fieldset" disabled={busy}>
        <div className="daily-entry-fields">
          <div className="field">
            <label htmlFor="daily-amount">{t('Amount')}</label>
            <div className="daily-amount">
              <div className="money-input"><span>{moneyPrefix()}</span><input id="daily-amount" inputMode="none"
                value={value} placeholder="0.00" maxLength={80} onChange={event => setValue(event.currentTarget.value)} data-initial-focus /></div>
              <button type="button" className="button secondary" disabled={!calculated} aria-label={t('Calculate amount')}
                onClick={() => setValue(calculated)}>=</button>
            </div>
          </div>
          <label className="field"><span>{t('Transaction date')}</span><input type="date" required max={today} value={date}
            onChange={event => {
              const next = event.currentTarget.value
              if (month === date.slice(0, 7) && validMonth(next.slice(0, 7))) setMonth(next.slice(0, 7))
              setDate(next)
              setCovered(false)
            }} /></label>
        </div>
        <TransactionKeypad shortcuts={shortcuts} selected={category.id} selectCategory={selectCategory}
          pressKey={key => setValue(current => key === '⌫' ? current.slice(0, -1) : (current + key).slice(0, 80))} />
        <label className="field"><span>{t('All categories')}</span>
          <select value={category.id} onChange={event => selectCategory(event.currentTarget.value)}>
            {options.map(option => <option key={option.id} value={option.id}>{optionLabel(option)}</option>)}
          </select>
        </label>
        <fieldset className="daily-fieldset">
          <legend>{t('Paid from')}</legend>
          <div className="daily-choices">
            <button className="button secondary" type="button" aria-pressed={!usePot} onClick={() => setUsePot(false)}>
              <Wallet size={16} aria-hidden="true" />{t('Cash')}</button>
            <button className="button secondary" type="button" aria-pressed={usePot} disabled={!pots.length} onClick={() => {
              setUsePot(true)
              if (!pot) setPotId(pots[0].id)
            }}><CookingPot size={16} aria-hidden="true" />{t('Pots')}</button>
          </div>
        </fieldset>
        {usePot && <label className="field"><span>{t('Choose a pot')}</span>
          <select value={potId} onChange={event => setPotId(event.currentTarget.value)}>
            {pots.map(item => <option key={item.id} value={item.id}>{item.name} · {amountLabel(savingsBalance(item, date))}</option>)}
          </select>
        </label>}
        {allocation > 0 && <label className="check-field">
          <input type="checkbox" checked={covered} onChange={event => setCovered(event.currentTarget.checked)} />
          {amountText('Use existing allocation · {amount} available', { amount: <Money value={allocation} /> })}
        </label>}
        <details className="daily-details">
          <summary>{t('Budget month and note')}</summary>
          <label className="field"><span>{t('Budget month')}</span><input type="month" required value={month}
            onChange={event => { setMonth(event.currentTarget.value); setCovered(false) }} /></label>
          {viewedMonth !== month && <button type="button" className="link-button" onClick={() => { setMonth(viewedMonth); setCovered(false) }}>
            {t('Use {month} budget', { month: monthLabel(viewedMonth, 'long') })}</button>}
          <label className="field"><span>{t('Note (optional)')}</span><input value={note} maxLength={65}
            onChange={event => setNote(event.currentTarget.value)} /></label>
        </details>
        <div className="daily-impact" aria-live="polite">
          <div><span>{optionLabel(category)} {validMonth(month) && <>· {monthLabel(month)}</>}</span>
            <strong><Money value={total} /> {validAmount && !coveredAmount && <>→ <Money value={total + amount} /></>}</strong></div>
          {coveredAmount && !amountTooHigh && <div><span>{t('Allocation left')}</span><strong><Money value={allocation - (amount ?? 0)} /></strong></div>}
          {usePot && pot && !potTooLow && <div><span>{t('{pot} left', { pot: pot.name })}</span><strong><Money value={potBalance - (amount ?? 0)} /></strong></div>}
        </div>
        {(amountTooHigh || potTooLow || error) && <p className="form-error" role="alert">{t(error || (amountTooHigh
          ? 'The amount exceeds the remaining spending allocation.' : 'This transaction would make the pot balance negative.'))}</p>}
        <button type="submit" disabled={!validAmount || amountTooHigh || potTooLow || !validMonth(month)} className="button primary">
          {busy ? t('Saving…') : t('Save transaction')}</button>
        {latest && <div className="daily-saved"><span role="status">{amountText('{amount} recorded.', { amount: <Money value={last.amount} /> })}</span>
          <button type="button" className="button secondary" onClick={() => remove(latest)}>{t('Undo')}</button></div>}
        {history.length > 0 && <details className="daily-details">
          <summary>{t('Transactions for {month}', { month: monthLabel(month, 'long') })}</summary>
          <ul className="daily-history">{history.map(entry => <li key={entry.id}>
            <div><strong>{entry.item.name}</strong><small>{dateLabel(entry.date)} · {entry.potId
              ? data.savingsJars?.find(pot => pot.id === entry.potId)?.name : t('Cash')}{entry.note && ' · ' + entry.note}</small></div>
            <strong><Money value={entry.amount} /></strong>
            <button type="button" className="button secondary" onClick={() => confirmRemove === entry.id
              ? remove(entry) : setConfirmRemove(entry.id)}>{t(confirmRemove === entry.id ? 'Confirm remove' : 'Remove')}</button>
          </li>)}</ul>
        </details>}
      </fieldset>
    </form>
  </Modal>
}
