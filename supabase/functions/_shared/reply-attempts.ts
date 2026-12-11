// Records the outcome of every appendLeadConversation call (approval #12, plan item 67).
// Stores NO message text: only lead id, lead type, lead age, which function sent it,
// OK/refused and Google's error code. Never throws: a logging failure must not stop a reply.

// deno-lint-ignore no-explicit-any
export function googleErrorCode(detail: any): string | null {
  const pf = detail?.responses?.[0]?.partialFailureError
  const e = pf?.details?.[0]?.errors?.[0]?.errorCode
  if (e && typeof e === 'object') {
    const [k, v] = Object.entries(e)[0] ?? []
    if (k) return `${k}:${v}`.slice(0, 120)
  }
  if (pf?.message) return String(pf.status ?? pf.code ?? 'PARTIAL_FAILURE').slice(0, 120)
  if (detail?.error) return String(detail.error.status ?? detail.error.code ?? 'ERROR').slice(0, 120)
  return null
}

export async function recordReplyAttempt(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  a: {
    business_id: string
    lead_id: string
    lead_type: string | null
    lead_created_at: string | null
    sender: string
    ok: boolean
    detail?: unknown
  },
): Promise<void> {
  try {
    const ageHours = a.lead_created_at
      ? Math.max(0, Math.round((Date.now() - new Date(a.lead_created_at).getTime()) / 3600_000))
      : null
    await supabase.from('reply_attempts').insert({
      business_id: a.business_id,
      lead_id: a.lead_id,
      lead_type: a.lead_type,
      lead_age_hours: ageHours,
      sender: a.sender,
      result: a.ok ? 'ok' : 'refused',
      error_code: a.ok ? null : googleErrorCode(a.detail),
    })
  } catch (err) {
    console.error('reply_attempts insert failed', String(err))
  }
}
