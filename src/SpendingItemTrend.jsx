import { AmountMask, Money, amountLabel } from './AmountVisibility.jsx'
import { BarChart3 } from 'lucide-react'
import { money, monthLabel, spendingItemTrend } from './budget.js'
import { appLocale, t } from './preferences.js'

export function SpendingItemTrend({ data, item, months }) {
  const entries = spendingItemTrend(data, item, months)
  const limit = Math.max(400, ...entries.map(entry => entry.amount ?? 0)) * 1.1
  const unit = 10 ** Math.floor(Math.log10(limit / 4))
  const step = Math.ceil(limit / 4 / unit) * unit
  const scale = step * 4
  const height = amount => amount / scale * 100
  const path = entries.map(({ amount }, index) => {
    if (amount == null) return ''
    const command = entries[index - 1]?.amount == null ? 'M' : 'L'
    return command + (index * 100 + 50) + ',' + (100 - height(amount))
  }).join(' ')
  const percent = new Intl.NumberFormat(appLocale(), { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 })
  const smallPercent = new Intl.NumberFormat(appLocale(), { style: 'percent', signDisplay: 'exceptZero', maximumSignificantDigits: 2 })

  return <figure className="spending-item-trend">
    <figcaption>
      <div className="section-title"><BarChart3 size={17} aria-hidden="true" /><h3>{t('Six-month spending trend')}</h3></div>
      <p>{t('Change compared with the previous month.')}</p>
    </figcaption>
    <div className="breakdown-chart-scroll" role="region" aria-label={t('Six-month spending trend')} tabIndex={0}>
      <div className="breakdown-plot item-trend-plot">
        {[4, 3, 2, 1, 0].map(tick => <div key={tick} className="breakdown-axis"
          style={{ top: (4 - tick) * 25 + '%' }} aria-hidden="true">
          <span><AmountMask>{money(tick * step).replace(/\.00$/, '')}</AmountMask></span>
        </div>)}
        <div className="breakdown-columns">
          {entries.map(({ month, amount, direction, change }) => {
            const accessibleAmount = amount == null ? t('No spending recorded') : amountLabel(amount)
            const label = change == null ? (direction === 'up' ? t('From 0') : '')
              : (change !== 0 && Math.abs(change) < .001 ? smallPercent : percent).format(change)
            const barHeight = height(amount ?? 0)
            return <div key={month} className={'item-trend-month ' + direction} role="img"
              aria-label={[monthLabel(month, 'long'), accessibleAmount, label].filter(Boolean).join(', ')}
              title={[monthLabel(month, 'long'), amount == null ? accessibleAmount : money(amount), label].filter(Boolean).join(' · ')}>
              {amount != null && <>
                <span className="breakdown-stack chart-rounded-top item-trend-bar" aria-hidden="true" style={{ height: barHeight + '%' }} />
                <span className="breakdown-point" aria-hidden="true" style={{ top: (100 - barHeight) + '%' }} />
              </>}
              {label && <span className="item-trend-change" aria-hidden="true"
                style={{ bottom: 'calc(' + barHeight + '% ' + (barHeight >= 24 ? '- 23px' : '+ 6px') + ')' }}>{label}</span>}
              <span className="breakdown-month-label item-trend-month-label" aria-hidden="true">{monthLabel(month)}
                <strong><Money value={amount} /></strong></span>
            </div>
          })}
        </div>
        <svg className="breakdown-trend-line" viewBox={`0 0 ${entries.length * 100} 100`} preserveAspectRatio="none" aria-hidden="true">
          <path d={path} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </div>
  </figure>
}
