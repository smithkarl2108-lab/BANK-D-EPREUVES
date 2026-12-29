insert into public.document_activity_log
  (document_id,document_title,actor_id,actor_label,action,after_data,details)
select d.id,coalesce(d.title,'Épreuve sans titre'),null,'État initial du journal','baseline',to_jsonb(d),
       jsonb_build_object('note','Point de départ du journal de traçabilité. Les actions antérieures à sa mise en place ne sont pas reconstituées.')
from public.documents d
where not exists (select 1 from public.document_activity_log a where a.document_id=d.id and a.action='baseline');