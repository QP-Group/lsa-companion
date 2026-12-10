-- One-tap lead outcomes + daily owner recap (owner approval #14 in QP Operations, 30 Nov 2026).
--
-- 1. leads.outcome: won / lost / needs_follow_up / spam, or NULL (not tagged yet).
--    leads.outcome_set_at: when it was last set. Purely local: sync never touches these.
-- 2. Schedule send-daily-recap once a day at 08:00 UK time. pg_cron runs in UTC, so two jobs
--    (07:00 UTC in summer, 08:00 UTC in winter) both fire; the function itself only sends in the
--    08:00 Europe/London hour and only once per day, so exactly one recap goes out.
--
-- Rollback:
--   select cron.unschedule('lsa-daily-recap-0700'); select cron.unschedule('lsa-daily-recap-0800');
--   alter table leads drop column outcome, drop column outcome_set_at;

alter table leads add column if not exists outcome text
  check (outcome in ('won', 'lost', 'needs_follow_up', 'spam'));
alter table leads add column if not exists outcome_set_at timestamptz;

alter table businesses add column if not exists last_recap_sent_on date;

select cron.schedule('lsa-daily-recap-0700', '0 7 * * *', $$select dispatch_edge_function('send-daily-recap');$$);
select cron.schedule('lsa-daily-recap-0800', '0 8 * * *', $$select dispatch_edge_function('send-daily-recap');$$);
