import { Money, amountText } from './AmountVisibility.jsx'
import { t } from './preferences.js'
import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { addMonths, monthLabel, nextMonthChange } from './budget.js'
import { Modal } from './editors.jsx'
import { savingsFlow } from './savings.js'
import { demoInsightFacts, monthlyInsightContext, monthlyInsightFacts, validInsightPlan } from './insights.js'

const unavailable = 'DeepSeek is temporarily unavailable. The dashboard summary is shown below.'
const responseMessages = {
  not_configured: 'DeepSeek is not enabled for this deployment. The dashboard summary is shown below.',
  sign_in_required: 'Sign in again to use DeepSeek.',
  try_again: 'Please wait a moment before requesting another explanation.',
}

function factText(fact) {
  const month = monthLabel(fact.month, 'long')
  if (fact.type === 'income_missing') return t('Enter income to calculate the monthly result for {month}.', { month })
  if (fact.type === 'spending_missing') return t('No spending is entered for {month}. Empty spending cells count as zero.', { month })
  if (fact.type === 'moved_to_later_month') {
    const destination = fact.destination ? monthLabel(fact.destination, 'long') : t('later months')
    return amountText('{amount} originally due in {month} was allocated to {destination}.', { amount: <Money value={fact.amount} />, month, destination })
  }
  if (fact.type === 'upcoming_shortfall') {
    return <><strong>{month} {t("forecast ·")} <Money value={fact.amount} /> {t("shortfall.")}</strong> {t("Based on the entered figures.")}</>
  }
}

function FundingResult({ funding }) {
  const { beforeLoans, loanProceeds, balance } = funding
  const before = beforeLoans == null ? '—' : beforeLoans === 0 ? t('Break-even')
    : amountText(beforeLoans < 0 ? '{amount} shortfall' : '{amount} surplus', { amount: <Money value={Math.abs(beforeLoans)} /> })
  return <div className="funding-results">
    <div className={'funding-primary' + (beforeLoans < 0 ? ' deficit' : '')}>
      <span>{t("Before loan proceeds")}</span>
      <strong>{before}</strong>
      {beforeLoans == null && <small>{factText(funding)}</small>}
    </div>
    {loanProceeds > 0 && <div className="funding-secondary">
      <span>{t("After loan proceeds")}</span>
      <strong><Money value={balance} prefix={balance > 0 ? '+' : ''} /></strong>
      <small>{t("Includes")} <Money value={loanProceeds} /> {t("in loan proceeds.")}</small>
    </div>}
  </div>
}

function NextMonthChange({ month, current, next }) {
  if (!next) return null
  const change = nextMonthChange(current, next)
  if (!change) return null
  return <div className="next-month-change">
    <h3>{t("What changes in")} {monthLabel(month, 'long')}?</h3>
    <p>{change.total > 0 ? <>{t("The monthly result improves by ")}<Money value={change.total} /></>
      : change.total < 0 ? <>{t("The monthly result falls by ")}<Money value={-change.total} /></> : t("The monthly result stays the same")}.</p>
    {change.drivers.length > 0 && <ul>{change.drivers.map(driver => <li key={driver.label}>
      {t(driver.label)} · <Money value={Math.abs(driver.change)} /> {driver.change < 0 ? t("lower") : t("higher")}
    </li>)}</ul>}
    {(!current.spendingConfirmed || !next.spendingConfirmed) && <p className="forecast-incomplete">{t("Spending is unconfirmed for one or both months.")}</p>}
  </div>
}

function reviewLabel(fact) {
  if (fact.type === 'moved_to_later_month') return t('View transfers')
  if (fact.type === 'upcoming_shortfall') return t('Review ') + monthLabel(fact.month)
  if (fact.type === 'spending_missing') return t('Review monthly spending')
  return t('Review income and loan proceeds')
}

function CoachingNotes({ narrative, context, nextMonth }) {
  const { stressBalance, threeMonthHeadroom } = context ?? {}
  return <section className="coaching-notes next-month-change" aria-label={t("DeepSeek analysis")}>
    <h3>{t("DeepSeek analysis")}</h3>
    <dl>
      <div><dt>{t("What this means")}</dt><dd>{narrative.diagnosis}</dd></div>
      <div><dt>{t("What to do first")}</dt><dd>{narrative.nextStep}</dd></div>
      <div><dt>{t("Saving and emergency readiness")}</dt><dd>{narrative.outlook}</dd></div>
    </dl>
    {stressBalance != null && <p className="coaching-scenario">{amountText("If spending stays at this month’s level, {month} would have {result} before loan proceeds.", {
      month: monthLabel(nextMonth, 'long'),
      result: stressBalance === 0 ? t("a break-even result")
        : amountText(stressBalance < 0 ? 'a shortfall of {amount}' : 'a surplus of {amount}', { amount: <Money value={Math.abs(stressBalance)} /> }),
    })}</p>}
    {threeMonthHeadroom != null && <p className="coaching-scenario">
      {amountText("If the entered figures hold, the next three months have {amount} of combined headroom before loan proceeds and savings transfers.", { amount: <Money value={threeMonthHeadroom} /> })}
    </p>}
  </section>
}

export function OverviewInsights({ savingsJars = [], today, language, months, summaries, month, current, supabase, signedIn, chooseMonth, open, navigate }) {
  const [confirm, setConfirm] = useState(false)
  const [run, setRun] = useState(null)
  const controller = useRef(null)
  useEffect(() => () => controller.current?.abort(), [])

  const monthFacts = monthlyInsightFacts(months, summaries, month, current)
  const facts = run?.demo ? demoInsightFacts : monthFacts
  const plan = run?.plan
  const [funding, ...details] = facts
  const focused = details.find(fact => fact.type === plan?.lead)
  const ordered = focused ? [focused, ...details.filter(fact => fact !== focused)] : details
  const review = facts.find(fact => fact.type === plan?.review)
  const transfers = facts.find(fact => fact.type === 'moved_to_later_month')
  const selectedIndex = months.indexOf(month)
  const selected = summaries[selectedIndex]
  const savingsAnchor = month < current ? month : current
  const savingStreak = savingsJars.length > 0 && [1, 2, 3]
    .every(offset => savingsFlow(savingsJars, addMonths(savingsAnchor, -offset), today) < 0)
  const context = monthlyInsightContext(summaries, selectedIndex, savingStreak)

  function reviewFact(fact) {
    if (fact.type === 'moved_to_later_month') open({ type: 'commitment-breakdown', month: fact.month })
    else if (fact.type === 'upcoming_shortfall') chooseMonth(fact.month)
    else if (fact.type === 'spending_missing') navigate('spending')
    else open({ type: 'income', month: fact.month })
  }

  async function explain(demo) {
    if (controller.current) return
    const abort = new AbortController()
    controller.current = abort
    setConfirm(false)
    setRun({ demo, pending: true })
    try {
      const { data, error } = await supabase.auth.getSession()
      if (error || !data.session?.access_token) {
        setRun({ demo, message: 'Sign in again to use DeepSeek.' })
        return
      }
      const types = (demo ? demoInsightFacts : monthFacts).map(fact => fact.type)
      const response = await fetch('/api/insights', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + data.session.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ types, language, signals: demo ? ['spending_unconfirmed'] : context.signals }),
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(32000)]),
      })
      const result = await response.json()
      if (response.ok && validInsightPlan(result, types)) {
        setRun({ demo, plan: result, ...(!result.narrative && { message: unavailable }) })
        return
      }
      const message = Object.hasOwn(responseMessages, result?.error) ? responseMessages[result.error] : unavailable
      setRun({ demo, message })
    } catch {
      if (!abort.signal.aborted) setRun({ demo, message: unavailable })
    } finally {
      controller.current = null
    }
  }

  return <section className="panel map-panel overview-insights" aria-labelledby="overview-insights-title">
    <div className="panel-heading">
      <div>
        <div className="section-title"><Sparkles size={19} /><h2 id="overview-insights-title">{t("Monthly insights")}</h2></div>
        <p>{run?.demo ? t("Fictional demo · November 2026") : monthLabel(month, 'long')}{plan && t(" · Prioritized by DeepSeek")}</p>
      </div>
      <div className="overview-insights-actions">
        {run?.demo && <button type="button" className="button secondary" disabled={run.pending} onClick={() => setRun(null)}>{t("Back to my month")}</button>}
        {signedIn && !plan && <button type="button" className="button secondary" disabled={run?.pending}
          onClick={() => setConfirm(true)}>{run?.pending ? t("Generating…") : t("Explain this month")}</button>}
      </div>
    </div>
    <div className="overview-insights-content" aria-live="polite">
      {run?.message && <p className="overview-insights-message">{t(run.message)}</p>}
      <FundingResult funding={funding} />
      {!run?.demo && selected.count > 0 && <p className="allocation-count"><strong>{selected.paidCount} {t("of")} {selected.count}</strong> {t("payments allocated to")} {monthLabel(month)} {t("marked paid.")}</p>}
      {ordered.length > 0 && <ul className="insight-facts">
        {ordered.map(fact => <li key={fact.type}>
          {factText(fact)}
          {!run?.demo && fact === transfers && review !== transfers && <> <button type="button" className="link-button" onClick={() => reviewFact(fact)}>{t("View transfers")}</button></>}
        </li>)}
      </ul>}
      {!run?.demo && review && <div className="overview-insights-actions">
        <button className="button secondary" type="button" onClick={() => reviewFact(review)}>{reviewLabel(review)}</button>
      </div>}
      {plan?.narrative && <CoachingNotes narrative={plan.narrative} context={run.demo ? null : context} nextMonth={months[selectedIndex + 1]} />}
      {!run?.demo && <NextMonthChange month={months[selectedIndex + 1]} current={selected} next={summaries[selectedIndex + 1]} />}
    </div>
    {confirm && <Modal title={t("Explain this month with DeepSeek")} close={() => setConfirm(false)}>
      <div className="editor overview-insights-dialog">
        <p>{t("DeepSeek receives general patterns such as a shortfall or payments moved to a later month. Budget Map inserts your dates and amounts here.")}</p>
        <footer className="modal-actions">
          <button type="button" className="button secondary" onClick={() => explain(true)}>{t("Try with demo data")}</button>
          <button type="button" className="button primary" onClick={() => explain(false)}>{t("Explain my month")}</button>
        </footer>
      </div>
    </Modal>}
  </section>
}
