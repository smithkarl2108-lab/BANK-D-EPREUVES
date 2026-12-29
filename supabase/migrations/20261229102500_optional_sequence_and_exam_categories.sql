alter table public.documents
  add column if not exists exam_category text not null default 'entrainement',
  add column if not exists exam_category_label text,
  add column if not exists sequence_label text;

alter table public.documents
  drop constraint if exists documents_exam_category_check;
alter table public.documents
  add constraint documents_exam_category_check
  check (exam_category in ('officiel','blanc','entrainement','autre'));

create or replace function public.submit_exam_document_multi_series_v2(
 p_title text,
 p_description text,
 p_document_type public.document_type,
 p_class_id uuid,
 p_series_id uuid,
 p_series_ids uuid[],
 p_offering_id uuid,
 p_subject_id uuid,
 p_exam_year smallint,
 p_sequence_number smallint,
 p_storage_path text,
 p_original_name text,
 p_mime_type text,
 p_file_size bigint,
 p_sha256 text,
 p_extra_class_ids jsonb default '[]'::jsonb,
 p_sequence_label text default null,
 p_exam_category text default 'entrainement',
 p_exam_category_label text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
 v_uid uuid := auth.uid();
 v_doc uuid;
 v_category text := coalesce(nullif(trim(p_exam_category),''),'entrainement');
 v_sequence_label text := nullif(trim(coalesce(p_sequence_label,'')),'');
 v_category_label text := nullif(trim(coalesce(p_exam_category_label,'')),'');
begin
 if v_uid is null or not coalesce((select private.is_staff()),false) then
  raise exception 'Accès réservé aux enseignants et administrateurs connectés.';
 end if;
 if v_category not in ('officiel','blanc','entrainement','autre') then
  raise exception 'Nature de l’épreuve invalide.';
 end if;
 if v_sequence_label is not null and length(v_sequence_label)>100 then
  raise exception 'La précision de séquence est trop longue.';
 end if;
 if v_category_label is not null and length(v_category_label)>120 then
  raise exception 'La précision de la nature de l’épreuve est trop longue.';
 end if;
 if p_sequence_number is not null and p_sequence_number not between 1 and 5 then
  raise exception 'La séquence doit être comprise entre 1 et 5.';
 end if;

 v_doc := public.submit_exam_document_multi_series(
  p_title,p_description,p_document_type,p_class_id,p_series_id,p_series_ids,
  p_offering_id,p_subject_id,p_exam_year,p_sequence_number,p_storage_path,
  p_original_name,p_mime_type,p_file_size,p_sha256,p_extra_class_ids
 );

 update public.documents
 set sequence_label = v_sequence_label,
     exam_category = v_category,
     exam_category_label = case when v_category='autre' then v_category_label else null end
 where id = v_doc and uploader_id = v_uid;

 return v_doc;
end;
$function$;

revoke all on function public.submit_exam_document_multi_series_v2(text,text,public.document_type,uuid,uuid,uuid[],uuid,uuid,smallint,smallint,text,text,text,bigint,text,jsonb,text,text,text) from public, anon;
grant execute on function public.submit_exam_document_multi_series_v2(text,text,public.document_type,uuid,uuid,uuid[],uuid,uuid,smallint,smallint,text,text,text,bigint,text,jsonb,text,text,text) to authenticated, service_role;
