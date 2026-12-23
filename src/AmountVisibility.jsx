import { Fragment } from 'react'
import { money } from './budget.js'
import { amountsHidden, t } from './preferences.js'

export function AmountMask({ children }) {
  return <span className="amount-mask"><b>{children}</b></span>
}

export function Money({ value, prefix = '' }) {
  return value == null ? money(value) : <AmountMask>{prefix}{money(value)}</AmountMask>
}

export function amountLabel(value) {
  return amountsHidden() && value != null ? '••••' : money(value)
}

export function amountText(message, values) {
  return t(message).split(/(\{\w+\})/).map((part, index) =>
    <Fragment key={index}>{(part.startsWith('{') ? values[part.slice(1, -1)] ?? part : part)}</Fragment>)
}
