-- ============================================================================
-- Qalqan — новые аккаунты только через Google.
-- Почту при регистрации по паролю сейчас подтвердить нечем (нет SMTP), поэтому выдуманный адрес
-- прошёл бы. Google сам подтверждает, что аккаунт существует. Уже созданные аккаунты входят как раньше.
-- Вернуть регистрацию по почте (после подключения SMTP и «Confirm email»):
--   drop trigger if exists fs_google_only_signup on auth.users;
-- ============================================================================
begin;

create or replace function public.fs_block_email_signup() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.raw_app_meta_data ->> 'provider', 'email') = 'email' then
    raise exception 'email_signup_disabled' using errcode = 'P0001';
  end if;
  return new;
end $$;

revoke execute on function public.fs_block_email_signup() from public, anon, authenticated;

drop trigger if exists fs_google_only_signup on auth.users;
create trigger fs_google_only_signup before insert on auth.users
  for each row execute function public.fs_block_email_signup();

commit;
