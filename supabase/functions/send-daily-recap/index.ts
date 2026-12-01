// Daily owner recap (approval #14). Count-only email to the business's alert_email:
// no names, phone numbers or message text. Scheduled twice a day in UTC (see the migration)
// so it lands at 08:00 UK time all year; this function sends only in the 08:00 London hour
// and only once per calendar day (businesses.last_recap_sent_on).
//
// Body: {business_id, force?: true}. `force` skips the hour and once-a-day checks, for the
// one test send to the owner before the cron is trusted.
// One invocation per business, same as the other functions.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { sendEmail } from '../_shared/resend.ts'

// Optional function secret. Dashboard hosting is not settled (BUILD_PLAN blocker), so no link
// is hard-coded: without the secret the recap simply omits the link.
const DASHBOARD_URL = Deno.env.get('DASHBOARD_URL') || ''

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function londonParts(d: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)!.value
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: parseInt(get('hour')) }
}

async function count(supabase: any, businessId: string, filter: (q: any) => any): Promise<number> {
  const q = filter(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('business_id', businessId))
  const { count: n, error } = await q
  if (error) throw new Error(error.message)
  return n || 0
}

Deno.serve(async (req) => {
  try {
    const { business_id, force } = await req.json()
    if (!business_id) return jsonResponse({ error: 'business_id is required' }, 400)

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    const { data: business } = await supabase
      .from('businesses')
      .select('id, name, alert_email, status, last_recap_sent_on')
      .eq('id', business_id)
      .single()
    if (!business) return jsonResponse({ error: 'business not found' }, 404)
    if (business.status !== 'active') return jsonResponse({ skipped: true, reason: 'not active' })
    if (!business.alert_email) return jsonResponse({ skipped: true, reason: 'no alert email configured' })

    const now = new Date()
    const london = londonParts(now)
    if (!force) {
      if (london.hour !== 8) return jsonResponse({ skipped: true, reason: 'not the 08:00 London hour' })
      if (business.last_recap_sent_on === london.date) return jsonResponse({ skipped: true, reason: 'already sent today' })
    }

    const since = new Date(now.getTime() - 24 * 3600 * 1000).toISOString()
    const newLeads = await count(supabase, business_id, q => q.gte('google_created_at', since))
    const repliedNew = await count(supabase, business_id, q => q.gte('google_created_at', since).eq('responded', true))
    // Same rule as the dashboard's "Needs response": not responded, not archived.
    const waiting = await count(supabase, business_id, q => q.eq('responded', false).eq('archived', false))
    const noOutcome = await count(supabase, business_id, q => q.is('outcome', null).eq('archived', false))
    const tagged24h = await count(supabase, business_id, q => q.gte('outcome_set_at', since))
    const outcomes: Record<string, number> = {}
    for (const o of ['won', 'lost', 'needs_follow_up', 'spam']) {
      outcomes[o] = await count(supabase, business_id, q => q.eq('outcome', o))
    }

    const html = `
      <h2>Daily recap for ${business.name}</h2>
      <p>Last 24 hours:</p>
      <ul>
        <li>New leads: <strong>${newLeads}</strong> (replied to: ${repliedNew})</li>
        <li>Still waiting for a first reply (all open leads): <strong>${waiting}</strong></li>
        <li>Outcomes tagged: <strong>${tagged24h}</strong></li>
      </ul>
      <p>Open leads with no outcome yet: <strong>${noOutcome}</strong>.
         ${DASHBOARD_URL ? `<a href="${DASHBOARD_URL}">Open the dashboard</a>` : 'Open the dashboard'} and tap Won, Lost, Needs follow-up or Spam on each: one tap per lead.</p>
      <p style="color:#666">All time: won ${outcomes.won}, lost ${outcomes.lost}, needs follow-up ${outcomes.needs_follow_up}, spam ${outcomes.spam}.</p>
    `
    await sendEmail(business.alert_email, `Daily recap: ${newLeads} new, ${waiting} waiting, ${noOutcome} untagged`, html)
    if (!force) await supabase.from('businesses').update({ last_recap_sent_on: london.date }).eq('id', business_id)

    return jsonResponse({ sent: true, newLeads, waiting, noOutcome })
  } catch (err) {
    return jsonResponse({ error: String(err) }, 500)
  }
})
