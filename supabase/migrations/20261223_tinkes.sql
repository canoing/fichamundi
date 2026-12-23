create sequence if not exists public.tinkes_publication_seq;

create table if not exists public.tinkes (
    id uuid primary key default gen_random_uuid(),
    category text not null
        check (category in (
            'templates', 'templates_naval', 'templates_tank', 'templates_division',
            'templates_general', 'templates_other', 'modules', 'modules_naval',
            'modules_tank', 'modules_division', 'modules_general', 'modules_other',
            'naval', 'tank', 'division', 'general', 'other'
        )),
    category_code text not null
        check (category_code in (
            '9', '91', '92', '93', '95', '96',
            '0', '01', '02', '03', '05', '06',
            '1', '2', '3', '5', '6'
        )),
    publication_number bigint not null unique
        default nextval('public.tinkes_publication_seq'),
    tag text not null unique,
    title text not null check (char_length(trim(title)) between 1 and 120),
    suggestion text not null check (char_length(trim(suggestion)) between 1 and 10000),
    status text not null default 'pending'
        check (status in ('pending', 'approved', 'rejected')),
    created_at timestamptz not null default now(),
    reviewed_at timestamptz,
    constraint tinkes_category_code_consistent check (
        (category = 'templates' and category_code = '9')
        or (category = 'templates_naval' and category_code = '91')
        or (category = 'templates_tank' and category_code = '92')
        or (category = 'templates_division' and category_code = '93')
        or (category = 'templates_general' and category_code = '95')
        or (category = 'templates_other' and category_code = '96')
        or (category = 'modules' and category_code = '0')
        or (category = 'modules_naval' and category_code = '01')
        or (category = 'modules_tank' and category_code = '02')
        or (category = 'modules_division' and category_code = '03')
        or (category = 'modules_general' and category_code = '05')
        or (category = 'modules_other' and category_code = '06')
        or (category = 'naval' and category_code = '1')
        or (category = 'tank' and category_code = '2')
        or (category = 'division' and category_code = '3')
        or (category = 'general' and category_code = '5')
        or (category = 'other' and category_code = '6')
    ),
    constraint tinkes_tag_consistent check (
        tag = category_code || '-' || lpad(publication_number::text, 6, '0')
    ),
    constraint tinkes_review_fields_consistent check (
        (status = 'pending' and reviewed_at is null)
        or (status in ('approved', 'rejected') and reviewed_at is not null)
    )
);

create index if not exists tinkes_status_publication_idx
    on public.tinkes (status, publication_number);

alter table public.tinkes enable row level security;
revoke all on public.tinkes from public, anon, authenticated;

drop policy if exists "Anyone can read tinkes" on public.tinkes;
create policy "Anyone can read tinkes"
    on public.tinkes for select to anon, authenticated
    using (true);

grant select on public.tinkes to anon, authenticated;

create or replace function public.submit_tinke(
    p_title text,
    p_category text,
    p_suggestion text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    category_code text;
    publication_number bigint;
    tinke_tag text;
    tinke_id uuid;
begin
    if p_title is null or char_length(trim(p_title)) not between 1 and 120
       or p_suggestion is null or char_length(trim(p_suggestion)) not between 1 and 10000
       or p_category is null or p_category not in (
           'templates', 'templates_naval', 'templates_tank', 'templates_division',
           'templates_general', 'templates_other', 'modules', 'modules_naval',
           'modules_tank', 'modules_division', 'modules_general', 'modules_other',
           'naval', 'tank', 'division', 'general', 'other'
       ) then
        raise exception 'Invalid tinke title, category, or suggestion.' using errcode = '22023';
    end if;

    category_code := case p_category
        when 'templates' then '9'
        when 'templates_naval' then '91'
        when 'templates_tank' then '92'
        when 'templates_division' then '93'
        when 'templates_general' then '95'
        when 'templates_other' then '96'
        when 'modules' then '0'
        when 'modules_naval' then '01'
        when 'modules_tank' then '02'
        when 'modules_division' then '03'
        when 'modules_general' then '05'
        when 'modules_other' then '06'
        when 'naval' then '1'
        when 'tank' then '2'
        when 'division' then '3'
        when 'general' then '5'
        when 'other' then '6'
    end;

    publication_number := nextval('public.tinkes_publication_seq');
    tinke_tag := category_code || '-' || lpad(publication_number::text, 6, '0');

    insert into public.tinkes (
        category, category_code, publication_number, tag, title, suggestion
    )
    values (
        p_category, category_code, publication_number, tinke_tag,
        trim(p_title), trim(p_suggestion)
    )
    returning id into tinke_id;

    return jsonb_build_object(
        'id', tinke_id,
        'tag', tinke_tag,
        'publication_number', publication_number
    );
end;
$$;

create or replace function public.get_pending_tinkes(p_moderator_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    pending_tinkes jsonb;
begin
    if p_moderator_key is null or not exists (
        select 1
        from private.moderator_settings
        where setting_id and moderator_key = p_moderator_key
    ) then
        raise exception 'Invalid moderator key.' using errcode = '42501';
    end if;

    select coalesce(jsonb_agg(to_jsonb(tinke_row) order by tinke_row.publication_number), '[]'::jsonb)
    into pending_tinkes
    from public.tinkes tinke_row
    where tinke_row.status = 'pending';

    return pending_tinkes;
end;
$$;

create or replace function public.review_tinke(
    p_tinke_id uuid,
    p_status text,
    p_moderator_key text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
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

    update public.tinkes
    set status = p_status,
        reviewed_at = now()
    where id = p_tinke_id
      and status = 'pending';

    if not found then
        raise exception 'Tinke not found or no longer pending.' using errcode = 'P0002';
    end if;

    return true;
end;
$$;

revoke all on function public.submit_tinke(text, text, text) from public;
revoke all on function public.get_pending_tinkes(text) from public;
revoke all on function public.review_tinke(uuid, text, text) from public;
grant execute on function public.submit_tinke(text, text, text) to anon, authenticated;
grant execute on function public.get_pending_tinkes(text) to anon, authenticated;
grant execute on function public.review_tinke(uuid, text, text) to anon, authenticated;
