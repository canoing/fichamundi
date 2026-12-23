alter table public.tinkes
    drop constraint if exists tinkes_category_code_check,
    drop constraint if exists tinkes_category_code_consistent,
    drop constraint if exists tinkes_tag_consistent;

alter table public.tinkes
    alter column category_code type text
    using category_code::text;

alter table public.tinkes
    add constraint tinkes_category_code_check
        check (category_code in (
            '9', '91', '92', '93', '95', '96',
            '0', '01', '02', '03', '05', '06',
            '1', '2', '3', '5', '6'
        )),
    add constraint tinkes_category_code_consistent
        check (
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
    add constraint tinkes_tag_consistent
        check (
            tag = category_code || '-' || lpad(publication_number::text, 6, '0')
        );
