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
 p_exam_category_label text default null,
 p_correction_storage_path text default null,
 p_correction_original_name text default null,
 p_correction_mime_type text default null,
 p_correction_file_size bigint default null,
 p_correction_sha256 text default null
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
 v_has_correction boolean := p_correction_storage_path is not null
   or p_correction_original_name is not null
   or p_correction_mime_type is not null
   or p_correction_file_size is not null
   or p_correction_sha256 is not null;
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

 if v_has_correction then
  if p_correction_storage_path is null
    or nullif(trim(coalesce(p_correction_original_name,'')),'') is null
    or p_correction_mime_type not in ('application/pdf','image/jpeg','image/png','image/webp')
    or p_correction_file_size is null
    or p_correction_file_size<=0
    or p_correction_file_size>20971520
    or nullif(trim(coalesce(p_correction_sha256,'')),'') is null then
   raise exception 'Les informations du fichier corrigé sont incomplètes ou invalides.';
  end if;
  if split_part(p_correction_storage_path,'/',1)<>v_uid::text then
   raise exception 'Chemin de stockage du corrigé invalide.';
  end if;
  if not exists(
   select 1 from storage.objects o
   where o.bucket_id='documents' and o.name=p_correction_storage_path
  ) then
   raise exception 'Le fichier corrigé téléversé est introuvable dans le stockage sécurisé.';
  end if;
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

 if v_has_correction then
  insert into public.document_files(
   document_id,uploader_id,bucket_id,storage_path,original_name,mime_type,file_size,sha256,file_role
  ) values (
   v_doc,v_uid,'documents',p_correction_storage_path,p_correction_original_name,
   p_correction_mime_type,p_correction_file_size,p_correction_sha256,'corrige'
  );
 end if;

 return v_doc;
end;
$function$;

revoke all on function public.submit_exam_document_multi_series_v2(
 text,text,public.document_type,uuid,uuid,uuid[],uuid,uuid,smallint,smallint,
 text,text,text,bigint,text,jsonb,text,text,text,text,text,text,bigint,text
) from public, anon;
grant execute on function public.submit_exam_document_multi_series_v2(
 text,text,public.document_type,uuid,uuid,uuid[],uuid,uuid,smallint,smallint,
 text,text,text,bigint,text,jsonb,text,text,text,text,text,text,bigint,text
) to authenticated;
