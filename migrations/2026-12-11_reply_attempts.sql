-- Record every Google reply attempt (owner approval #12 in QP Operations, plan item 67).
-- No message text, no phone numbers: lead id, type, age at send, sender function, result, Google error code.
-- Written only by the Edge Functions (service role). Owners can read their own business's rows.
--
-- Rollback: drop view lead_reply_status; drop table reply_attempts;

create table if not exists reply_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references businesses(id),
  lead_id uuid not null references leads(id) on delete cascade,
  lead_type text,
  lead_age_hours integer,
  sender text not null check (sender in ('send-reply','auto-reply','send-followups','missed-call-handler','chat-reply')),
  result text not null check (result in ('ok','refused')),
  error_code text,
  attempted_at timestamptz not null default now()
);
create index if not exists reply_attempts_lead_idx on reply_attempts (lead_id, attempted_at desc);

alter table reply_attempts enable row level security;
create policy reply_attempts_member_read on reply_attempts for select
  using (business_id in (select business_id from business_members where user_id = auth.uid()));

-- A lead is "Google will not accept replies" when its most recent attempt was refused.
-- (A later successful attempt clears the label.)
create or replace view lead_reply_status with (security_invoker = true) as
select distinct on (lead_id) lead_id, business_id, result as last_result, error_code as last_error_code, attempted_at
from reply_attempts
order by lead_id, attempted_at desc;
