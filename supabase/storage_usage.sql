-- Jauge de stockage : espace utilisé par les fichiers (à exécuter une fois dans SQL Editor → Run).
-- Renvoie le total du projet (limite de l'offre gratuite : 1 Go) et la part de l'utilisateur connecté.
create or replace function public.storage_usage()
returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'total', coalesce(sum((o.metadata ->> 'size')::bigint), 0),
    'mine', coalesce(sum((o.metadata ->> 'size')::bigint) filter (
      where exists (
        select 1 from public.boards b
        where b.id = (storage.foldername(o.name))[1] and b.owner = (select auth.uid())
      )
    ), 0)
  )
  from storage.objects o
  where o.bucket_id = 'files';
$$;

revoke execute on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
