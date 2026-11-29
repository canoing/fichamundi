create or replace function public.review_custom_module(
    p_module_id uuid,
    p_status text,
    p_content jsonb,
    p_price numeric,
    p_review_comment text,
    p_moderator_key text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
    pending_module public.custom_modules%rowtype;
    original_module public.custom_modules%rowtype;
begin
    if p_status is null or p_status not in ('approved', 'rejected') then
        raise exception 'Invalid review status.' using errcode = '22023';
    end if;

    if p_moderator_key is null or not exists (
        select 1
        from private.moderator_settings
        where setting_id and moderator_key = p_moderator_key
    ) then
        raise exception 'Invalid moderator key.' using errcode = '42501';
    end if;

    if p_content is null or jsonb_typeof(p_content) != 'object'
       or (p_price is not null and p_price < 0)
       or (p_status = 'approved' and p_price is null)
       or (p_review_comment is not null and char_length(trim(p_review_comment)) > 5000) then
        raise exception 'Invalid module content, price, or review comment.' using errcode = '22023';
    end if;

    select *
    into pending_module
    from public.custom_modules
    where id = p_module_id and status = 'pending'
    for update;

    if not found then
        raise exception 'Module not found or no longer pending.' using errcode = 'P0002';
    end if;

    if pending_module.revision_of is not null then
        select *
        into original_module
        from public.custom_modules
        where id = pending_module.revision_of
          and status = 'approved'
          and is_current
        for update;

        if not found then
            raise exception 'The approved module to replace is no longer current.' using errcode = '40001';
        end if;

        if pending_module.vehicle is distinct from original_module.vehicle
           or pending_module.module_type is distinct from original_module.module_type
           or pending_module.country is distinct from original_module.country
           or pending_module.content ->> 'nombre' is distinct from original_module.content ->> 'nombre'
           or p_content ->> 'nombre' is distinct from original_module.content ->> 'nombre' then
            raise exception 'A replacement must keep the original module identity.' using errcode = '22023';
        end if;
    end if;

    if p_status = 'approved' and pending_module.revision_of is not null then
        update public.custom_modules
        set is_current = false
        where id = pending_module.revision_of
          and status = 'approved'
          and is_current;

        if not found then
            raise exception 'The approved module revision is no longer current.' using errcode = '40001';
        end if;
    end if;

    update public.custom_modules
    set content = p_content - 'precio_solicitado',
        price = p_price,
        status = p_status,
        is_current = p_status = 'approved',
        reviewed_at = now(),
        review_comment = nullif(trim(p_review_comment), '')
    where id = p_module_id;

    return true;
end;
$$;

drop policy if exists "Anyone can submit custom modules for review" on public.custom_modules;
create policy "Anyone can submit custom modules for review"
    on public.custom_modules for insert to anon, authenticated
    with check (
        status = 'pending'
        and price is null
        and char_length(trim(country)) between 1 and 100
        and reviewed_at is null
        and review_comment is null
        and is_current
        and (
            revision_of is null
            or exists (
                select 1
                from public.custom_modules previous
                where previous.id = revision_of
                  and previous.vehicle = custom_modules.vehicle
                  and previous.module_type = custom_modules.module_type
                  and previous.country = custom_modules.country
                  and previous.content ->> 'nombre' = custom_modules.content ->> 'nombre'
                  and previous.status = 'approved'
                  and previous.is_current
            )
        )
    );

grant select, insert on public.custom_modules to anon, authenticated;

revoke all on function public.review_custom_module(uuid, text, jsonb, numeric, text, text) from public;
grant execute on function public.review_custom_module(uuid, text, jsonb, numeric, text, text) to anon, authenticated;
