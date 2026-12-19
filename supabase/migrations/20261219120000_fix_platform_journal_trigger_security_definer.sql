-- =============================================================================
-- Fix deferred journal balance trigger running as `authenticated` at COMMIT
--
-- `platform_finance_journal_lines_balanced` is a DEFERRABLE INITIALLY DEFERRED
-- constraint trigger on `public.platform_finance_journal_lines`. In PostgreSQL /
-- PostgREST, deferred constraint triggers fire at COMMIT time after the
-- `SECURITY DEFINER` RPC has returned, so `current_user` is back to
-- `authenticated`. Because `authenticated` has no privileges on
-- `public.platform_finance_journals` or `public.platform_finance_journal_lines`,
-- `app.assert_platform_journal_balanced()` must run with `SECURITY DEFINER`.
-- =============================================================================

set search_path = public, extensions, pg_temp;

create or replace function app.assert_platform_journal_balanced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_jid     uuid;
  v_debits  bigint;
  v_credits bigint;
  v_count   integer;
begin
  v_jid := case when tg_op = 'DELETE' then old.journal_id else new.journal_id end;
  if not exists (select 1 from public.platform_finance_journals j where j.id = v_jid) then
    return null;
  end if;

  select
    coalesce(sum(l.debit_minor), 0)::bigint,
    coalesce(sum(l.credit_minor), 0)::bigint,
    count(*)::integer
    into v_debits, v_credits, v_count
    from public.platform_finance_journal_lines l
   where l.journal_id = v_jid;

  if v_count < 2 or v_debits <= 0 or v_debits <> v_credits then
    raise exception 'Accounting entry % is out of balance (debits %, credits %).', v_jid, v_debits, v_credits
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke all on function app.assert_platform_journal_balanced() from public, anon, authenticated;
