create table if not exists public.document_activity_log (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  document_title text not null,
  actor_id uuid,
  actor_label text not null default 'Compte inconnu',
  action text not null,
  before_data jsonb,
  after_data jsonb,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists document_activity_log_document_created_idx
  on public.document_activity_log(document_id, created_at desc);
create index if not exists document_activity_log_created_idx
  on public.document_activity_log(created_at desc);
alter table public.document_activity_log enable row level security;
revoke all on public.document_activity_log from public, anon, authenticated;
grant select, insert on public.document_activity_log to service_role;

create or replace function private.capture_document_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_title text;
  v_label text := 'Compte inconnu';
begin
  if v_actor is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;
  select coalesce(nullif(p.display_name,''), nullif(p.username,''), 'Utilisateur')
    into v_label from public.profiles p where p.id = v_actor;
  if tg_op = 'INSERT' then
    v_title := coalesce(new.title, 'Épreuve sans titre');
    insert into public.document_activity_log(document_id,document_title,actor_id,actor_label,action,after_data)
    values(new.id,v_title,v_actor,coalesce(v_label,'Utilisateur'),'created',to_jsonb(new));
    return new;
  elsif tg_op = 'UPDATE' then
    v_title := coalesce(new.title, old.title, 'Épreuve sans titre');
    insert into public.document_activity_log(document_id,document_title,actor_id,actor_label,action,before_data,after_data)
    values(new.id,v_title,v_actor,coalesce(v_label,'Utilisateur'),'updated',to_jsonb(old),to_jsonb(new));
    return new;
  else
    v_title := coalesce(old.title, 'Épreuve sans titre');
    insert into public.document_activity_log(document_id,document_title,actor_id,actor_label,action,before_data)
    values(old.id,v_title,v_actor,coalesce(v_label,'Utilisateur'),'deleted',to_jsonb(old));
    return old;
  end if;
end;
$$;
drop trigger if exists documents_activity_audit on public.documents;
create trigger documents_activity_audit
after insert or update or delete on public.documents
for each row execute function private.capture_document_activity();
