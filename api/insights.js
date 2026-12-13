import { languages } from '../src/preferences.js'
import { insightNarrativeFields, insightSignals, insightTypes, validInsightNarrative, validInsightPlan, validInsightSignals, validInsightTypes } from '../src/insights.js'

const cooldownMs = 15_000
const lastRequest = new Map()

function json(payload, status = 200, headers = {}) {
  return Response.json(payload, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  })
}

const prompt = `You prioritize verified cash-flow facts for a monthly household budget dashboard.
Return only a JSON object with the keys "lead" and "review". Each value must be a supplied fact ID.
Example JSON: {"lead":"loan_covers_shortfall","review":"moved_to_later_month"}.
"lead" is the fact that best explains this month's position. A shortfall before borrowing
matters more than the positive result after borrowing. Missing income takes precedence.
"review" is the most useful fact to inspect next. Consider future shortfalls, transfers and missing spending.
You may choose the same ID twice if it is clearly the priority or the only fact.`

const coachingPrompt = `You are a practical household budgeting coach writing for DFC Budget Map.
Use the supplied budget patterns as evidence. Return one JSON object only.
Use the supplied fact IDs for lead and review. Write the narrative in the requested language, with no Markdown.
Each narrative field should contain one or two thoughtful sentences. Do not put numbers, currency amounts, dates, invented facts, financial products or guarantees in the narrative. Budget Map displays its own calculated figures.
diagnosis: interpret the month, explaining what the strongest signal implies for near-term decisions. Missing income or spending means the plan is incomplete. A surplus created by borrowing is not savings capacity. Do not assume a spending drop is a genuine saving.
nextStep: give one practical priority and why it matters. During a shortfall, review essentials, unpaid commitments and discretionary costs first. When income or spending is missing, ask the user to verify those entries before setting a savings target.
outlook: give a supportive next move for emergency readiness. During a shortfall, suggest protecting essential spending and resuming manageable saving when cash flow allows. With repeated saving or projected headroom, recognize progress and suggest testing a small regular saving against a tighter month or planning for annual costs. Savings Jar activity is not proof of an adequate emergency fund. Forecast patterns are conditional and are not bank balances. Never recommend skipping bills, taking a loan or moving money out of earmarked savings.
Example JSON: {"lead":"shortfall_before_loan","review":"moved_to_later_month","narrative":{"diagnosis":"The timing of bills is stretching the budget, and moving a bill forward leaves less room next month.","nextStep":"Check essential bills and the payments carried forward before making a new commitment.","outlook":"Once essentials are covered, start with a manageable contribution to an emergency reserve."}}`

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })

    const authorization = request.headers.get('authorization')
    if (!/^Bearer [A-Za-z0-9._-]+$/.test(authorization ?? '')) {
      return json({ error: 'sign_in_required' }, 401)
    }

    const manual = Boolean(process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_PUBLISHABLE_KEY)
    const authUrl = manual ? process.env.VITE_SUPABASE_URL : process.env.NEXT_PUBLIC_SUPABASE_URL
    const authKey = manual ? process.env.VITE_SUPABASE_PUBLISHABLE_KEY : process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
    const deepseekKey = process.env.DEEPSEEK_API_KEY?.trim()
    if (!authUrl || !authKey || !deepseekKey) return json({ error: 'not_configured' }, 503)

    const contentLength = request.headers.get('content-length')
    if (Number(contentLength) > 1024) return json({ error: 'invalid_facts' }, 400)
    const body = await request.text().then(raw => raw.length <= 1024 ? JSON.parse(raw) : null).catch(() => null)
    const { types, signals, language } = body ?? {}
    const coaching = signals !== undefined || language !== undefined
    const languageName = languages.find(([code]) => code === language)?.[1]
    if (!validInsightTypes(types) || (coaching && (!languageName || !validInsightSignals(signals)))) {
      return json({ error: 'invalid_facts' }, 400)
    }
    const facts = Object.fromEntries(types.map(type => [type, insightTypes[type]]))
    const context = coaching ? { facts, language: languageName, signals: signals.map(signal => insightSignals[signal]) } : facts

    let user
    try {
      const auth = await fetch(new URL('/auth/v1/user', authUrl), {
        headers: { apikey: authKey, authorization },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      if (auth.status === 401 || auth.status === 403) return json({ error: 'sign_in_required' }, 401)
      if (!auth.ok) return json({ error: 'auth_unavailable' }, 503)
      user = await auth.json()
    } catch {
      return json({ error: 'auth_unavailable' }, 503)
    }
    if (!user?.id || user.is_anonymous) return json({ error: 'sign_in_required' }, 401)

    const now = Date.now()
    for (const [id, previous] of lastRequest) {
      if (now - previous >= cooldownMs) lastRequest.delete(id)
    }
    if (lastRequest.has(user.id)) return json({ error: 'try_again' }, 429, { 'Retry-After': String(cooldownMs / 1000) })
    lastRequest.set(user.id, now)

    try {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + deepseekKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'deepseek-flash',
          thinking: { type: 'disabled' },
          max_tokens: coaching ? 1000 : 128,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: coaching ? coachingPrompt : prompt },
            { role: 'user', content: JSON.stringify(context) },
          ],
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(coaching ? 22000 : 10000),
      })
      if (!response.ok) return json({ error: 'provider_unavailable' }, 502)
      const completion = (await response.json()).choices?.[0]
      if (completion?.finish_reason !== 'stop') return json({ error: 'provider_unavailable' }, 502)
      const plan = JSON.parse(completion.message.content)
      if (!validInsightPlan(plan, types)) return json({ error: 'provider_unavailable' }, 502)
      const narrative = validInsightNarrative(plan.narrative)
        ? Object.fromEntries(insightNarrativeFields.map(field => [field, plan.narrative[field].trim()])) : null
      return json({ lead: plan.lead, review: plan.review, ...(coaching && narrative && { narrative }) })
    } catch {
      return json({ error: 'provider_unavailable' }, 502)
    }
  },
}
