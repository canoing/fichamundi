alter table public.tinkes
    drop constraint if exists tinkes_category_check;

alter table public.tinkes
    add constraint tinkes_category_check
        check (category in (
            'templates', 'templates_naval', 'templates_tank', 'templates_division',
            'templates_general', 'templates_other', 'modules', 'modules_naval',
            'modules_tank', 'modules_division', 'modules_general', 'modules_other',
            'naval', 'tank', 'division', 'general', 'other'
        ));
