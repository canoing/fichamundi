import { loadResearchNames } from './investigation-names.js';

const menuToggle = document.getElementById('menu-toggle');
const navMenu = document.getElementById('nav-menu');
const searchInput = document.getElementById('buscar-pais');
const statusMessage = document.getElementById('estado-wiki');
const countryArticles = document.getElementById('articulos-paises');
const publicationForm = document.getElementById('formulario-publicacion-pais');
const publicationStatus = document.getElementById('estado-publicacion-pais');
const researchNames = new Map();
const approvedModulesByCountry = new Map();
const approvedTemplatesByCountry = new Map();
const countryNames = new Map();
const countryArticlesByName = new Map();
const approvedModuleRequests = new Map();
const approvedTemplateRequests = new Map();
const liveResearchRequests = new Map();
const economyFields = [
    ['gdp_latest', 'PIB más reciente (último valor proporcionado por Yair)', 'number'],
    ['military_spending', 'Gasto militar (% del PIB)', 'number'],
    ['primary_sector', 'Sector primario', 'sector'],
    ['secondary_light', 'Sector secundario ligero', 'sector'],
    ['secondary_heavy', 'Sector secundario pesado', 'sector'],
    ['tertiary_sector', 'Sector terciario', 'sector']
];
const manualArmamentSections = [
    ['naval', 'Naval', 'convoys', 'Convoyes', 0.5, '500 mil USD'],
    ['aerial', 'Aérea', 'transport_aircraft', 'Aviones de transporte', 0.1, '100 mil USD'],
    ['terrestrial', 'Terrestre', 'trucks', 'Camiones', 0.05, '50 mil USD']
];
const manualActiveSoldierPrice = 0.001;
const sectorOptions = [
    ['', 'Sin especificar'],
    ['Bajo', 'Bajo'],
    ['Medio', 'Medio'],
    ['Alto', 'Alto']
];
const researchStatusLabels = {
    not_started: 'Sin investigar',
    in_progress: 'En proceso',
    completed: 'Investigado'
};
const liveResearchByCountry = new Map();
let communityPosts = [];
let researchNamesRequest;
let allApprovedTemplatesRequest;

if (menuToggle && navMenu) {
    menuToggle.addEventListener('click', () => {
        const isOpen = navMenu.classList.toggle('abierto');
        menuToggle.classList.toggle('open', isOpen);
        menuToggle.setAttribute('aria-expanded', String(isOpen));
    });

    navMenu.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', () => {
            navMenu.classList.remove('abierto');
            menuToggle.classList.remove('open');
            menuToggle.setAttribute('aria-expanded', 'false');
        });
    });
}

function createElement(tagName, text, className) {
    const element = document.createElement(tagName);
    if (text !== undefined && text !== null) element.textContent = String(text);
    if (className) element.className = className;
    return element;
}

function showStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.style.display = message ? 'flex' : 'none';
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function normalizeText(value) {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
}

function renderSnapshotList(article, title, items, formatItem, includeHeading = true) {
    const section = createElement('section', undefined, 'wiki-publication-section');
    if (includeHeading) section.append(createElement('h3', title));
    const entries = Array.isArray(items)
        ? items.filter(item => typeof item === 'string' ? item.trim() : item && typeof item === 'object')
        : [];
    if (!entries.length) {
        section.append(createElement('p', 'No hay datos disponibles.', 'wiki-empty'));
    } else {
        const list = createElement('ul', undefined, 'wiki-name-list');
        entries.forEach(item => list.append(createElement('li', formatItem(item), 'wiki-name-item')));
        section.append(list);
    }
    article.append(section);
}

const moduleVehicleLabels = {
    naval: 'Naval',
    tank: 'Tanques',
    aircraft: 'Aviones',
    infantry: 'Divisiones'
};

const moduleTypeLabels = {
    chassis: 'Chasis',
    traccion: 'Tracción',
    motor: 'Motor',
    comunicacion: 'Comunicación',
    blindaje: 'Blindaje',
    armamento: 'Armamento',
    fuselaje: 'Fuselaje',
    motores: 'Motor',
    bombas: 'Bombas',
    torpedos: 'Torpedos',
    alas: 'Alas',
    propulsion: 'Propulsión',
    weapon: 'Arma de división',
    hull_destructores: 'Casco de destructor',
    hull_fragatas: 'Casco de fragata',
    hull_cruceros_ligeros: 'Casco de crucero ligero',
    hull_cruceros_pesados: 'Casco de crucero pesado',
    hull_cruceros_de_batalla: 'Casco de crucero de batalla',
    hull_acorazados_dreadnoughts: 'Casco de acorazado',
    hull_submarinos: 'Casco de submarino'
};

function getModuleClassification(module) {
    if (!module || typeof module !== 'object') return '';
    const vehicle = moduleVehicleLabels[module.vehicle] || module.vehicle;
    const rawType = module.module_type;
    const type = moduleTypeLabels[rawType]
        || rawType?.replace(/_/g, ' ').replace(/^./, character => character.toLocaleUpperCase('es'));
    return [vehicle, type].filter(Boolean).join(' · ');
}

function groupModulesByName(modules) {
    const groups = new Map();
    modules.forEach((module, index) => {
        if (!module || (typeof module !== 'object' && typeof module !== 'string')) return;
        const name = String(getModuleName(module)).trim();
        const normalizedName = normalizeText(name).replace(/\s+/g, ' ');
        const key = normalizedName && name !== 'Módulo sin nombre'
            ? normalizedName
            : `unnamed:${index}`;
        let group = groups.get(key);
        if (!group) {
            group = { name, count: 0, classifications: new Set() };
            groups.set(key, group);
        }
        group.count += 1;
        const classification = getModuleClassification(module);
        if (classification) group.classifications.add(classification);
    });
    return [...groups.values()];
}

function formatGroupedModule(group) {
    const classifications = [...group.classifications];
    return classifications.length
        ? `${group.name} (${classifications.join('; ')})`
        : group.name;
}

const armamentCategories = [
    ['naval', 'Barcos'],
    ['tank', 'Tanques'],
    ['aircraft', 'Aviones'],
    ['infantry', 'Divisiones'],
    ['other', 'Otros']
];

function getTemplateCategory(template) {
    const fileName = normalizeText(template.file_name || '');
    const content = template.content || {};
    const selected = content.modulos_seleccionados
        || content.componentes_seleccionados
        || {};
    const type = normalizeText([
        content.tipo,
        content.tipo_ficha,
        content.categoria,
        content.vehicle,
        content.category
    ].filter(value => typeof value === 'string').join(' '));

    if (fileName.startsWith('buque-') || selected.casco) return 'naval';
    if (fileName.startsWith('avion-') || selected.fuselaje || selected.motores) return 'aircraft';
    if (fileName.startsWith('tanque-') || selected.chasis || selected.traccion
        || /\b(tanque|tanques|vehiculo|vehiculos|vehicle|vehicles)\b/.test(type)) return 'tank';
    if (fileName.startsWith('division-') || content.ficha_unidad) return 'infantry';
    return 'other';
}

function renderArmamentCatalog(parent, templates, fallbackNames = [], includeHeading = true) {
    const section = createElement('section', undefined, 'wiki-publication-section wiki-armament-catalog');
    if (includeHeading) section.append(createElement('h3', 'Armamento aprobado'));
    const groups = new Map(armamentCategories.map(([category]) => [category, []]));
    templates.forEach(template => groups.get(getTemplateCategory(template)).push(template.name));
    if (!templates.length) groups.get('other').push(...fallbackNames);

    let hasEntries = false;
    armamentCategories.forEach(([category, label]) => {
        const names = groups.get(category);
        if (!names.length) return;
        hasEntries = true;
        const group = createElement('section', undefined, 'wiki-armament-category');
        group.append(createElement('h4', label));
        const list = createElement('ul', undefined, 'wiki-name-list');
        names.forEach(name => list.append(createElement('li', name, 'wiki-name-item')));
        group.append(list);
        section.append(group);
    });
    if (!hasEntries) section.append(createElement('p', 'No hay datos disponibles.', 'wiki-empty'));
    parent.append(section);
}

function renderEconomy(article, economy, includeHeading = true) {
    const section = createElement('section', undefined, 'wiki-publication-section');
    if (includeHeading) section.append(createElement('h3', 'Datos económicos'));
    const definitions = createElement('dl', undefined, 'wiki-economy-grid');
    economyFields.forEach(([key, label]) => {
        const value = economy?.[key];
        if (value === null || value === undefined || String(value).trim() === '') return;
        definitions.append(createElement('dt', label));
        definitions.append(createElement('dd', value));
    });
    if (!definitions.childElementCount) {
        section.append(createElement('p', 'No se añadieron datos económicos.', 'wiki-empty'));
    } else {
        section.append(definitions);
    }
    article.append(section);
}

function getLiveCountryResearch(country) {
    const items = liveResearchByCountry.get(normalizeText(country));
    if (!Array.isArray(items)) return [];
    return items.filter(item => item.status === 'completed' || item.status === 'in_progress');
}

function appendLiveResearchItems(entries, blank) {
    const fragment = document.createDocumentFragment();
    if (!entries.length) {
        fragment.append(createElement('p', blank, 'wiki-empty'));
        return fragment;
    }
    const categories = new Map();
    entries.forEach(item => {
        const label = item.category || 'Otras investigaciones';
        if (!categories.has(label)) categories.set(label, []);
        categories.get(label).push(item);
    });
    const categoryLabels = {
        civil: 'Tecnologías civiles',
        infanteria: 'Tecnologías de infantería',
        naval: 'Tecnologías navales',
        blindados: 'Tecnologías blindadas',
        aerea: 'Tecnologías aéreas'
    };
    const categoryList = createElement('div', undefined, 'wiki-research-categories');
    categories.forEach((research, category) => {
        const details = createElement('details', undefined, 'wiki-research-category');
        const summary = createElement('summary');
        summary.append(createElement('strong', categoryLabels[category] || category));
        summary.append(createElement('span', `${research.length} investigaciones`, 'wiki-research-count'));
        details.append(summary);

        const list = createElement('ul', undefined, 'wiki-name-list');
        research.forEach(item => {
            const row = createElement('li', undefined, 'wiki-research-item');
            row.append(createElement('span', getResearchName(item), 'wiki-research-name'));
            row.append(createElement(
                'span',
                researchStatusLabels[item.status] || item.status || 'Sin estado',
                `wiki-research-status wiki-research-status-${item.status || 'unknown'}`
            ));
            list.append(row);
        });
        details.append(list);
        categoryList.append(details);
    });
    fragment.append(categoryList);
    return fragment;
}

function renderLiveResearch(article, country, items = getLiveCountryResearch(country), includeHeading = true) {
    const section = createElement('section', undefined, 'wiki-publication-section wiki-research-section');
    if (includeHeading) section.append(createElement('h3', 'Investigaciones en curso e investigadas'));
    section.append(appendLiveResearchItems(
        items,
        'No hay investigaciones en proceso ni investigadas para este país.'
    ));
    article.append(section);
}

function readEconomy(form, existingEconomy = {}) {
    const existing = existingEconomy && typeof existingEconomy === 'object' && !Array.isArray(existingEconomy)
        ? existingEconomy
        : {};
    return {
        ...existing,
        ...Object.fromEntries(economyFields.map(([key]) => {
            const input = form.elements.namedItem(key);
            const value = input?.dataset.edited === 'true'
                ? input.value
                : input?.dataset.originalValue ?? input?.value ?? '';
            return [key, String(value).trim()];
        }))
    };
}

function renderEconomyFields(form, economy = {}) {
    const section = createElement('details');
    section.className = 'research-branch';
    section.append(createElement('summary', 'Datos económicos'));
    const fields = createElement('div');
    fields.className = 'formulario';
    economyFields.forEach(([key, label, type]) => {
        const wrapper = createElement('div');
        wrapper.className = 'campo';
        const inputId = `economia-${key}-${form.id}`;
        const labelElement = createElement('label', label);
        labelElement.htmlFor = inputId;
        const input = type === 'sector' ? document.createElement('select') : document.createElement('input');
        input.id = inputId;
        input.name = key;
        if (type === 'sector') {
            sectorOptions.forEach(([value, text]) => input.add(new Option(text, value)));
            if (economy?.[key] && !sectorOptions.some(([value]) => value === economy[key])) {
                input.add(new Option(economy[key], economy[key]));
            }
            input.value = economy?.[key] || '';
        } else {
            input.type = 'number';
            input.min = '0';
            input.step = 'any';
            if (key === 'military_spending') input.max = '100';
            const originalValue = economy?.[key] ?? '';
            input.dataset.originalValue = String(originalValue);
            input.value = String(originalValue);
            if (!input.value && String(originalValue).trim()) {
                input.addEventListener('focus', () => {
                    input.dataset.edited = 'true';
                }, { once: true });
            }
        }
        input.addEventListener('input', () => {
            input.dataset.edited = 'true';
        });
        input.addEventListener('change', () => {
            input.dataset.edited = 'true';
        });
        wrapper.append(labelElement, input);
        fields.append(wrapper);
    });
    section.append(fields);
    form.append(section);
}

function filterCountries() {
    const query = normalizeText(searchInput.value.trim());
    document.querySelectorAll('[data-search-text]').forEach(element => {
        const matches = element.dataset.searchText.includes(query);
        element.hidden = !matches;
        element.style.display = matches ? '' : 'none';
    });
}

function createEditForm(post, article) {
    const form = createElement('form');
    form.id = `formulario-edicion-${post.id}`;
    form.className = 'plantilla-contenido';
    form.hidden = true;

    const contentField = createElement('div');
    contentField.className = 'campo';
    const contentId = `contenido-edicion-${post.id}`;
    const label = createElement('label', 'Publicación');
    label.htmlFor = contentId;
    const textarea = document.createElement('textarea');
    textarea.id = contentId;
    textarea.name = 'content';
    textarea.rows = 8;
    textarea.maxLength = 10000;
    textarea.required = true;
    textarea.value = post.content;
    contentField.append(label, textarea);
    form.append(contentField);
    renderEconomyFields(form, post.economy);

    const actions = createElement('div');
    actions.className = 'acciones';
    const saveButton = createElement('button', 'Guardar cambios');
    saveButton.className = 'btn btn-primary';
    saveButton.type = 'submit';
    const cancelButton = createElement('button', 'Cancelar');
    cancelButton.className = 'btn btn-secondary';
    cancelButton.type = 'button';
    cancelButton.addEventListener('click', () => {
        form.hidden = true;
        article.querySelector('[data-action="edit"]').hidden = false;
    });
    actions.append(saveButton, cancelButton);
    const feedback = createElement('p');
    feedback.className = 'comprobante-modulos';
    feedback.setAttribute('role', 'status');
    form.append(actions, feedback);

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        saveButton.disabled = true;
        showStatus(feedback, 'Guardando cambios...');
        let changesSaved = false;
        try {
            const supabase = await getSupabaseClient();
            const { data, error } = await supabase
                .from('country_wiki_posts')
                .update({
                    content: textarea.value.trim(),
                    economy: readEconomy(form, post.economy)
                })
                .eq('id', post.id)
                .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
                .maybeSingle();
            if (error) throw error;
            if (!data) throw new Error('No se encontró la publicación para confirmar los cambios.');
            changesSaved = true;
            communityPosts = communityPosts.map(item => item.id === data.id ? data : item);
            renderCommunityPostContent(data, article);
            filterCountries();
            showStatus(publicationStatus, `Se actualizaron los datos de ${post.country}.`);
        } catch (error) {
            const message = changesSaved
                ? `Los cambios se guardaron, pero no se pudo actualizar la lista: ${error.message}`
                : `No se pudieron guardar los cambios: ${error.message}`;
            showStatus(changesSaved ? publicationStatus : feedback, message, true);
        } finally {
            saveButton.disabled = false;
        }
    });
    return form;
}

function createLazySection(parent, title, load) {
    const details = createElement('details');
    details.className = 'research-branch wiki-lazy-section';
    details.append(createElement('summary', title));
    const body = createElement('div', undefined, 'wiki-lazy-section-content');
    details.append(body);
    let loaded = false;
    let loading = false;
    details.addEventListener('toggle', () => {
        if (!details.open || loaded || loading) return;
        loading = true;
        body.replaceChildren(createElement('p', 'Cargando...', 'wiki-empty wiki-loading'));
        Promise.resolve()
            .then(() => load(body))
            .then(() => {
                loaded = true;
                body.querySelector('.wiki-loading')?.remove();
            })
            .catch(error => {
                body.replaceChildren(createElement(
                    'p',
                    `No se pudo cargar ${title.toLocaleLowerCase('es')}: ${error.message}`,
                    'wiki-empty'
                ));
            })
            .finally(() => { loading = false; });
    });
    parent.append(details);
    return details;
}

function updateCountrySearch(article, country, post) {
    article.dataset.searchText = getPostSearchText(post || {
        country,
        content: '',
        economy: {},
        investigations: []
    });
    updateWikiStatus();
    filterCountries();
}

function renderCommunityPostContent(post, article) {
    article.replaceChildren();
    article.dataset.loaded = 'true';
    article.id = `publicacion-pais-${post.id}`;
    article.dataset.searchText = getPostSearchText(post);
    const date = new Date(post.created_at).toLocaleString('es', {
        dateStyle: 'medium',
        timeStyle: 'short'
    });
    const summary = createElement('summary');
    summary.append(createElement('strong', post.country));
    summary.append(document.createTextNode(` · Publicación comunitaria · ${date}`));
    article.append(summary);

    const content = createElement('div', undefined, 'research-publication-content');
    createLazySection(content, 'Descripción', container => {
        const narrative = createElement('p', post.content, 'wiki-narrative');
        narrative.style.whiteSpace = 'pre-wrap';
        container.append(narrative);
    });
    createLazySection(content, 'Datos económicos', container => {
        renderEconomy(container, post.economy, false);
    });
    createLazySection(content, 'Armamento aprobado', async container => {
        const templates = await loadApprovedTemplatesForCountry(post.country);
        renderArmamentCatalog(
            container,
            templates,
            Array.isArray(post.weapons) ? [...new Set(post.weapons)] : [],
            false
        );
        updateCountrySearch(article, post.country, post);
    });
    createLazySection(content, 'Módulos aprobados', async container => {
        const modules = await loadApprovedModulesForCountry(post.country);
        renderSnapshotList(
            container,
            'Módulos aprobados',
            groupModulesByName(modules),
            formatGroupedModule,
            false
        );
        updateCountrySearch(article, post.country, post);
    });
    createLazySection(content, 'Armamento en servicio y presupuesto', async container => {
        await loadAllApprovedTemplates();
        const templates = approvedTemplatesByCountry.get(normalizeText(post.country)) || [];
        renderArmamentInventory(container, post, templates);
        updateCountrySearch(article, post.country, post);
    });
    createLazySection(content, 'Investigaciones en curso e investigadas', async container => {
        const items = await loadLiveResearch(post.country);
        renderLiveResearch(container, post.country, items, false);
        updateCountrySearch(article, post.country, post);
    });

    const editButton = createElement('button', 'Editar información');
    editButton.className = 'btn btn-secondary';
    editButton.type = 'button';
    editButton.dataset.action = 'edit';
    const form = createEditForm(post, article);
    editButton.addEventListener('click', () => {
        editButton.hidden = true;
        form.hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    content.append(editButton, form);
    article.append(content);
}

function formatMillions(value) {
    return `${new Intl.NumberFormat('es', { maximumFractionDigits: 3 }).format(value)} M USD`;
}

function parseTemplatePrice(value) {
    if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
    if (typeof value !== 'string' || !value.trim()) return null;
    const match = value.trim().replace(',', '.').match(/\d+(?:\.\d+)?/);
    if (!match) return null;
    const price = Number(match[0]);
    return Number.isFinite(price) && price >= 0 ? price : null;
}

const armamentStatisticFields = [
    ['Ataque', ['ataque', 'ATK', 'atk', 'attack']],
    ['Ataque aéreo', ['ataque_aereo', 'ataque_aéreo', 'ataque_aereo_total', 'air_attack']],
    ['Ataque terrestre', ['ataque_tierra', 'ataque_terrestre', 'ground_attack']],
    ['Ataque naval', ['ataque_naval', 'naval_attack']],
    ['Daño P/L', ['ataque_pl_total', 'damage_pl']],
    ['Daño submarino', ['dano_submarino', 'daño_submarino', 'submarine_damage']],
    ['Defensa', ['defensa', 'DEF', 'defense']],
    ['Defensa P/L', ['defensa_pl_total', 'defense_pl']],
    ['HP', ['hp', 'HP', 'Hp', 'vida', 'Vida', 'vida_total', 'health']]
];

function getTemplateStatistics(template) {
    const content = template.content || {};
    const stats = content.ficha_unidad?.estadisticas_acumuladas
        || content.estadisticas_acumuladas
        || content.estadisticas
        || content.comprobante_modulos
        || content.stats
        || (Array.isArray(content) ? content[0] : content)
        || {};
    const statistics = armamentStatisticFields
        .map(([label, keys]) => {
            const key = keys.find(candidate => stats[candidate] !== null
                && stats[candidate] !== undefined
                && String(stats[candidate]).trim() !== '');
            return key ? { label, value: stats[key] } : null;
        })
        .filter(Boolean);

    const attackTypes = [
        ['Ataque aéreo', ['ataque_aereo', 'ataque_aéreo', 'ataque_aereo_total', 'air_attack'], 'A'],
        ['Ataque terrestre', ['ataque_tierra', 'ataque_terrestre', 'ground_attack'], 'AT'],
        ['Ataque naval', ['ataque_naval', 'naval_attack'], 'AN']
    ];
    const attackByType = parseAircraftAttack(stats.ataque);
    attackTypes.forEach(([label, keys, suffix]) => {
        const alreadyStored = keys.some(key => stats[key] !== null
            && stats[key] !== undefined
            && String(stats[key]).trim() !== '');
        if (alreadyStored || statistics.some(statistic => statistic.label === label)) return;
        const value = attackByType?.get(suffix);
        if (value !== undefined) statistics.push({ label, value });
    });

    return statistics.filter(entry => hasNonZeroStatistic(entry.value));
}

function hasNonZeroStatistic(value) {
    const aircraftAttack = parseAircraftAttack(value);
    if (aircraftAttack) return [...aircraftAttack.values()].some(amount => amount !== 0);
    const channels = parseDamageChannels(value);
    if (channels) return Object.values(channels).some(amount => amount !== 0);
    if (typeof value === 'string' && value.trim() === '') return false;
    const number = typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim() !== ''
            ? Number(value.trim().replace(',', '.'))
            : NaN;
    return !Number.isFinite(number) || number !== 0;
}

function parseAircraftAttack(value) {
    if (typeof value !== 'string') return null;
    const matches = [...value.trim().matchAll(/(\d+(?:[.,]\d+)?)\s*(AT|AN|A)(?=\s*(?:\/|$))/gi)];
    if (!matches.length) return null;
    return new Map(matches.map(([, amount, type]) => [
        type.toUpperCase(),
        Number(amount.replace(',', '.'))
    ]));
}

function parseDamageChannels(value) {
    if (typeof value !== 'string') return null;
    const channels = {};
    const pattern = /(\d+(?:[.,]\d+)?)\s*\(?([PL])\)?/gi;
    let match;
    while ((match = pattern.exec(value))) {
        channels[match[2].toUpperCase()] = Number(match[1].replace(',', '.'));
    }
    return Object.keys(channels).length ? channels : null;
}

function formatArmamentStatistic(value) {
    const aircraftAttack = parseAircraftAttack(value);
    if (aircraftAttack) {
        return ['A', 'AT', 'AN']
            .filter(type => aircraftAttack.has(type) && aircraftAttack.get(type) !== 0)
            .map(type => `${formatStatisticNumber(aircraftAttack.get(type))}${type}`)
            .join('/');
    }
    const channels = parseDamageChannels(value);
    if (channels) {
        return ['P', 'L']
            .filter(channel => channels[channel] !== undefined && channels[channel] !== 0)
            .map(channel => `${formatStatisticNumber(channels[channel])}(${channel})`)
            .join(' ');
    }
    const number = typeof value === 'number'
        ? value
        : typeof value === 'string' && value.trim() !== ''
            ? Number(value.trim().replace(',', '.'))
            : NaN;
    return Number.isFinite(number) ? formatStatisticNumber(number) : String(value);
}

function formatStatisticNumber(value) {
    return new Intl.NumberFormat('es', { maximumFractionDigits: 2 }).format(value);
}

function renderArmamentStatistics(parent, statistics, title) {
    if (!statistics.length) return null;
    const container = createElement('div', undefined, 'wiki-armament-statistics');
    if (title) container.append(createElement('strong', title));
    const definitions = createElement('dl', undefined, 'wiki-economy-grid');
    statistics.forEach(({ label, value }) => {
        definitions.append(createElement('dt', label));
        definitions.append(createElement('dd', formatArmamentStatistic(value)));
    });
    container.append(definitions);
    parent.append(container);
    return definitions;
}

function getTemplatePrice(template) {
    const content = template.content;
    const stats = content?.ficha_unidad?.estadisticas_acumuladas
        || content?.estadisticas_acumuladas
        || content?.estadisticas
        || content?.stats;
    const candidates = [
        stats?.coste,
        stats?.costo,
        stats?.precio,
        stats?.price,
        content?.coste,
        content?.costo,
        content?.precio,
        content?.price,
        Array.isArray(content) ? content[0]?.coste ?? content[0]?.costo ?? content[0]?.precio : null
    ];
    for (const candidate of candidates) {
        const price = parseTemplatePrice(candidate);
        if (price !== null) return price;
    }
    return null;
}

function renderArmamentInventory(parent, post, templates, allTemplatesLoaded = true) {
    const countryKey = normalizeText(post.country);
    const foreignTemplates = [...approvedTemplatesByCountry.entries()]
        .filter(([templateCountry]) => templateCountry !== countryKey)
        .flatMap(([, countryTemplates]) => countryTemplates)
        .filter(template => ['naval', 'aircraft'].includes(getTemplateCategory(template)));
    const foreignTemplatesById = new Map(foreignTemplates.map(template => [template.id, template]));
    const storedForeignIds = Array.isArray(post.economy?.foreign_armament_template_ids)
        ? [...new Set(post.economy.foreign_armament_template_ids.filter(id => typeof id === 'string'))]
        : [];
    const selectedForeignTemplates = storedForeignIds
        .map(id => foreignTemplatesById.get(id))
        .filter(Boolean);
    const inventoryTemplates = [
        ...templates.filter(template => getTemplateCategory(template) !== 'tank'),
        ...selectedForeignTemplates
    ];
    const section = createElement('section', undefined, 'wiki-publication-section wiki-armament-section');
    section.append(createElement('h3', 'Armamento en servicio y presupuesto'));
    section.append(createElement(
        'p',
        'Indica las unidades que posee el país. Los convoyes cuestan 500 mil USD por unidad, los aviones de transporte 100 mil USD y los camiones 50 mil USD. Cada soldado activo cuesta 1 mil USD. Puedes comprar barcos y aviones aprobados de otros países; aparecerán aquí, sin agregarse a «Armamento aprobado». No se incluyen tanques. El mantenimiento anual se estima en el 10% del precio original.',
        'wiki-empty'
    ));

    const form = createElement('form');
    form.className = 'wiki-armament-inventory-form';
    const inventory = post.economy?.armament_inventory;
    const storedQuantities = inventory && typeof inventory === 'object' && !Array.isArray(inventory)
        ? inventory
        : {};
    const storedSectionNames = post.economy?.armament_section_names
        && typeof post.economy.armament_section_names === 'object'
        && !Array.isArray(post.economy.armament_section_names)
        ? post.economy.armament_section_names
        : {};
    const storedManualInventory = post.economy?.manual_armament_inventory
        && typeof post.economy.manual_armament_inventory === 'object'
        && !Array.isArray(post.economy.manual_armament_inventory)
        ? post.economy.manual_armament_inventory
        : {};
    const quantityInputs = [];
    const manualQuantityInputs = [];
    const manualSoldierInputs = [];
    const categoryGroups = new Map();
    let refreshTotals = () => {};

    const manualSection = createElement('section', undefined, 'wiki-armament-category wiki-manual-armament');
    manualSection.append(createElement('h4', 'Unidades y personal activo'));
    manualArmamentSections.forEach(([category, categoryLabel, unitKey, unitLabel, , unitPriceLabel]) => {
        const storedCategory = storedManualInventory[category]
            && typeof storedManualInventory[category] === 'object'
            && !Array.isArray(storedManualInventory[category])
            ? storedManualInventory[category]
            : {};
        const group = createElement('div', undefined, 'wiki-manual-armament-group');
        group.append(createElement('strong', categoryLabel));

        const unitField = createElement('div', undefined, 'campo');
        const unitLabelElement = createElement('label', `${unitLabel} (coste unitario: ${unitPriceLabel})`);
        const unitInput = document.createElement('input');
        unitInput.type = 'number';
        unitInput.min = '0';
        unitInput.step = '1';
        unitInput.value = String(Math.max(0, Math.floor(Number(storedCategory[unitKey]) || 0)));
        unitInput.setAttribute('aria-label', `${unitLabel} en ${categoryLabel}`);
        unitLabelElement.append(unitInput);
        unitField.append(unitLabelElement);

        const soldiersField = createElement('div', undefined, 'campo');
        const soldiersLabel = createElement('label', 'Soldados activos (coste unitario: 1 mil USD)');
        const soldiersInput = document.createElement('input');
        soldiersInput.type = 'number';
        soldiersInput.min = '0';
        soldiersInput.step = '1';
        soldiersInput.value = String(Math.max(0, Math.floor(Number(storedCategory.active_soldiers) || 0)));
        soldiersInput.setAttribute('aria-label', `Soldados activos en ${categoryLabel}`);
        soldiersLabel.append(soldiersInput);
        soldiersField.append(soldiersLabel);

        group.append(unitField, soldiersField);
        manualSection.append(group);
        manualQuantityInputs.push({ input: unitInput, category, unitKey });
        manualSoldierInputs.push({ input: soldiersInput, category });
        unitInput.addEventListener('input', () => refreshTotals());
        soldiersInput.addEventListener('input', () => refreshTotals());
    });
    form.append(manualSection);

    if (!allTemplatesLoaded) {
        form.append(createElement('p', 'No se pudo cargar el catálogo de armamento aprobado.', 'wiki-empty'));
    } else if (!inventoryTemplates.length && !foreignTemplates.length) {
        form.append(createElement('p', 'No hay armamento aprobado para este país.', 'wiki-empty'));
    } else {
        const selectableForeignTemplates = foreignTemplates.filter(template => !storedForeignIds.includes(template.id));
        if (selectableForeignTemplates.length) {
            const purchaseSection = createElement('div', undefined, 'campo wiki-armament-purchase');
            const search = document.createElement('input');
            search.type = 'search';
            search.placeholder = 'Buscar por país o nombre';
            const searchLabel = createElement('label', 'Buscar plantilla aprobada');
            searchLabel.append(search);
            purchaseSection.append(searchLabel);

            const select = document.createElement('select');
            select.className = 'wiki-armament-template-select';
            const placeholder = createElement('option', 'Selecciona un barco o avión aprobado');
            placeholder.value = '';
            select.append(placeholder);
            selectableForeignTemplates.forEach(template => {
                const categoryLabel = getTemplateCategory(template) === 'naval' ? 'Barco' : 'Avión';
                const option = createElement('option', `${template.country} — ${categoryLabel}: ${template.name}`);
                option.value = template.id;
                select.append(option);
            });
            const label = createElement('label', 'Plantilla extranjera');
            label.append(select);
            const addButton = createElement('button', 'Agregar al inventario');
            addButton.type = 'button';
            addButton.className = 'btn btn-secondary';
            addButton.disabled = true;
            search.addEventListener('input', () => {
                const query = normalizeText(search.value.trim());
                [...select.options].slice(1).forEach(option => {
                    option.hidden = Boolean(query) && !normalizeText(option.textContent).includes(query);
                });
            });
            select.addEventListener('change', () => {
                addButton.disabled = !select.value;
            });
            addButton.addEventListener('click', () => {
                const template = foreignTemplatesById.get(select.value);
                if (!template || storedForeignIds.includes(template.id)) return;
                storedForeignIds.push(template.id);
                addInventoryTemplate(template);
                [...select.options].find(option => option.value === template.id)?.remove();
                select.value = '';
                addButton.disabled = true;
                if (select.options.length === 1) purchaseSection.remove();
                refreshTotals();
            });
            purchaseSection.append(label, addButton);
            form.append(purchaseSection);
        }

        const inventoryList = createElement('div');
        form.append(inventoryList);
        function addInventoryTemplate(template) {
            const category = getTemplateCategory(template);
            let categoryGroup = categoryGroups.get(category);
            if (!categoryGroup) {
                const group = createElement('section', undefined, 'wiki-armament-category');
                const categoryLabel = armamentCategories.find(([key]) => key === category)?.[1] || 'Otros';
                const heading = createElement('h4');
                const headingInput = document.createElement('input');
                headingInput.type = 'text';
                headingInput.maxLength = 80;
                headingInput.value = String(storedSectionNames[category] || '');
                headingInput.placeholder = `Nombre de la sección (${categoryLabel})`;
                headingInput.setAttribute('aria-label', `Nombre personalizado de la sección ${categoryLabel}`);
                const headingLabel = createElement('label', `Nombre personalizado (${categoryLabel})`);
                headingLabel.append(headingInput);
                const headingField = createElement('div', undefined, 'campo');
                headingField.append(headingLabel);
                group.append(heading, headingField);
                const list = createElement('div', undefined, 'wiki-armament-list');
                const totals = createElement('div', undefined, 'wiki-armament-category-totals');
                const totalHeading = createElement('strong', 'Estadísticas totales');
                group.append(list);
                const hasCategoryTotals = ['naval', 'aircraft', 'infantry'].includes(category);
                if (hasCategoryTotals) group.append(totalHeading, totals);
                categoryGroup = {
                    group,
                    list,
                    heading,
                    headingInput,
                    totals: hasCategoryTotals ? totals : null,
                    categoryLabel
                };
                categoryGroups.set(category, categoryGroup);
                inventoryList.append(group);
                headingInput.addEventListener('input', () => refreshTotals());
            }

            const row = createElement('div', undefined, 'wiki-armament-row');
            const details = createElement('div');
            details.append(createElement('strong', template.name));
            const detailsText = normalizeText(template.country) !== countryKey
                ? `Plantilla aprobada de ${template.country} · `
                : '';
            details.append(createElement(
                'small',
                `${detailsText}${template.price === null ? 'Precio original no disponible' : `Precio unitario: ${formatMillions(template.price)}`}`
            ));
            renderArmamentStatistics(details, getTemplateStatistics(template));

            const label = createElement('label', 'Unidades');
            const input = document.createElement('input');
            input.type = 'number';
            input.min = '0';
            input.step = '1';
            input.required = true;
            input.value = String(Math.max(0, Math.floor(Number(storedQuantities[template.id]) || 0)));
            input.setAttribute('aria-label', `Unidades de ${template.name}`);
            label.append(input);
            row.append(details, label);
            categoryGroup.list.append(row);
            quantityInputs.push({ input, template });
            input.addEventListener('input', () => refreshTotals());
        }

        inventoryTemplates.forEach(addInventoryTemplate);
    }

    const totals = createElement('dl', undefined, 'wiki-economy-grid wiki-armament-totals');
    const totalPrice = createElement('dd', '0 M USD');
    const annualMaintenance = createElement('dd', '0 M USD');
    const militaryBudget = createElement('dd', 'No calculable');
    [
        ['Valor total del armamento', totalPrice],
        ['Mantenimiento anual (10%)', annualMaintenance],
        ['Gasto militar anual disponible', militaryBudget]
    ].forEach(([label, value]) => totals.append(createElement('dt', label), value));
    section.append(totals);

    const comparison = createElement('p', undefined, 'wiki-budget-comparison');
    comparison.setAttribute('role', 'status');
    section.append(comparison);
    const actions = createElement('div', undefined, 'acciones');
    const saveButton = createElement('button', 'Guardar inventario');
    saveButton.type = 'submit';
    saveButton.className = 'btn btn-primary';
    saveButton.disabled = !allTemplatesLoaded || (!inventoryTemplates.length && !foreignTemplates.length);
    actions.append(saveButton);
    form.append(actions);
    const feedback = createElement('p', undefined, 'comprobante-modulos');
    feedback.setAttribute('role', 'status');
    form.append(feedback);
    section.append(form);

    refreshTotals = () => {
        let priceTotal = 0;
        let unpricedCount = 0;
        categoryGroups.forEach(({ heading, headingInput, categoryLabel, totals }, category) => {
            const customName = headingInput.value.trim();
            heading.textContent = customName ? `${customName} (${categoryLabel})` : categoryLabel;
            if (!totals) return;
            totals.replaceChildren();

            const statisticsByLabel = new Map();
            quantityInputs
                .filter(({ template }) => getTemplateCategory(template) === category)
                .forEach(({ input, template }) => {
                    const quantity = Math.max(0, Math.floor(Number(input.value) || 0));
                    getTemplateStatistics(template).forEach(({ label, value }) => {
                        const channels = parseDamageChannels(value);
                        const numericValue = typeof value === 'number'
                            ? value
                            : typeof value === 'string' && value.trim() !== ''
                                ? Number(value.trim().replace(',', '.'))
                                : NaN;
                        if (channels) {
                            const total = statisticsByLabel.get(label) || {};
                            Object.entries(channels).forEach(([channel, amount]) => {
                                total[channel] = (total[channel] || 0) + amount * quantity;
                            });
                            statisticsByLabel.set(label, total);
                        } else if (Number.isFinite(numericValue)) {
                            statisticsByLabel.set(
                                label,
                                (statisticsByLabel.get(label) || 0) + numericValue * quantity
                            );
                        }
                    });
                });
            const totalStatistics = [...statisticsByLabel]
                .map(([label, value]) => ({
                    label,
                    value: typeof value === 'number'
                        ? value
                        : ['P', 'L']
                            .filter(channel => value[channel] !== undefined && value[channel] !== 0)
                            .map(channel => `${value[channel]}(${channel})`)
                            .join(' ')
                }))
                .filter(({ value }) => hasNonZeroStatistic(value));
            if (totalStatistics.length) {
                renderArmamentStatistics(totals, totalStatistics);
            } else {
                totals.append(createElement('p', 'No hay estadísticas registradas.', 'wiki-empty'));
            }
        });

        quantityInputs.forEach(({ input, template }) => {
            const quantity = Math.max(0, Math.floor(Number(input.value) || 0));
            if (quantity && template.price === null) unpricedCount += quantity;
            if (template.price !== null) priceTotal += quantity * template.price;
        });
        manualQuantityInputs.forEach(({ input, category }) => {
            const quantity = Math.max(0, Math.floor(Number(input.value) || 0));
            const unitPrice = manualArmamentSections.find(
                ([sectionCategory]) => sectionCategory === category
            )?.[4] || 0;
            priceTotal += quantity * unitPrice;
        });
        manualSoldierInputs.forEach(({ input }) => {
            const quantity = Math.max(0, Math.floor(Number(input.value) || 0));
            priceTotal += quantity * manualActiveSoldierPrice;
        });
        const maintenance = priceTotal * 0.1;
        totalPrice.textContent = formatMillions(priceTotal);
        annualMaintenance.textContent = formatMillions(maintenance);

        const economy = post.economy || {};
        const gdp = Number(economy.gdp_latest);
        const spendingPercent = Number(economy.military_spending);
        const hasBudget = String(economy.gdp_latest ?? '').trim() !== ''
            && String(economy.military_spending ?? '').trim() !== ''
            && Number.isFinite(gdp)
            && Number.isFinite(spendingPercent);
        if (hasBudget) {
            const budget = gdp * 1000 * (spendingPercent / 100);
            militaryBudget.textContent = formatMillions(budget);
            if (unpricedCount) {
                showStatus(comparison, `${unpricedCount} unidades no tienen precio registrado; no se puede confirmar si el mantenimiento total cabe en el presupuesto.`, false);
            } else if (maintenance <= budget) {
                showStatus(comparison, `Concuerda con el gasto militar: quedan ${formatMillions(budget - maintenance)} después del mantenimiento anual.`, false);
            } else {
                showStatus(comparison, `Supera el gasto militar anual disponible por ${formatMillions(maintenance - budget)}.`, true);
            }
        } else {
            militaryBudget.textContent = 'No calculable';
            const missingPriceMessage = unpricedCount
                ? ` Además, ${unpricedCount} unidades no tienen precio registrado.`
                : '';
            showStatus(comparison, `Añade el PIB y el porcentaje de gasto militar en «Editar información» para comparar el presupuesto.${missingPriceMessage}`, false);
        }
    };
    refreshTotals();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        saveButton.disabled = true;
        showStatus(feedback, 'Guardando inventario...');
        try {
            const updatedInventory = Object.fromEntries([
                ...Object.entries(storedQuantities),
                ...quantityInputs.map(({ input, template }) => [
                    template.id,
                    Math.floor(Number(input.value))
                ])
            ]);
            const updatedManualInventory = Object.fromEntries(manualArmamentSections.map(
                ([category, , unitKey]) => {
                    const unitInput = manualQuantityInputs.find(item =>
                        item.category === category && item.unitKey === unitKey
                    )?.input;
                    const soldiersInput = manualSoldierInputs.find(
                        item => item.category === category
                    )?.input;
                    return [category, {
                        [unitKey]: Math.max(0, Math.floor(Number(unitInput?.value) || 0)),
                        active_soldiers: Math.max(
                            0,
                            Math.floor(Number(soldiersInput?.value) || 0)
                        )
                    }];
                }
            ));
            const { data, error } = await (await getSupabaseClient())
                .from('country_wiki_posts')
                .update({
                    economy: {
                        ...(post.economy && typeof post.economy === 'object' ? post.economy : {}),
                        armament_inventory: updatedInventory,
                        manual_armament_inventory: updatedManualInventory,
                        foreign_armament_template_ids: storedForeignIds,
                        armament_section_names: {
                            ...storedSectionNames,
                            ...Object.fromEntries([...categoryGroups].map(([category, group]) => [
                                category,
                                group.headingInput.value.trim()
                            ]))
                        }
                    }
                })
                .eq('id', post.id)
                .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
                .maybeSingle();
            if (error) throw error;
            if (!data) throw new Error('No se encontró la publicación para confirmar el inventario.');
            communityPosts = communityPosts.map(item => item.id === data.id ? data : item);
            const article = countryArticlesByName.get(normalizeText(data.country));
            if (article) renderCommunityPostContent(data, article);
            filterCountries();
            showStatus(publicationStatus, `Se guardó el inventario de ${post.country}.`);
        } catch (error) {
            showStatus(feedback, `No se pudo guardar el inventario: ${error.message}`, true);
        } finally {
            saveButton.disabled = false;
        }
    });

    parent.append(section);
}

function updateWikiStatus() {
    const armamentCount = [...approvedTemplatesByCountry.values()]
        .reduce((total, templates) => total + templates.length, 0);
    const moduleCount = [...approvedModulesByCountry.values()]
        .reduce((total, modules) => total + modules.length, 0);
    statusMessage.textContent = `${countryNames.size} países disponibles. Los catálogos y detalles se cargan al abrir cada sección. ${armamentCount} plantillas aprobadas y ${moduleCount} módulos cargados hasta ahora.`;
}

async function getSupabaseClient() {
    const { supabase } = await import('./supabase.js');
    return supabase;
}

async function fetchAllRows(makeQuery, pageSize = 1000) {
    const rows = [];
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await makeQuery().range(from, from + pageSize - 1);
        if (error) throw error;
        const page = data || [];
        rows.push(...page);
        if (page.length < pageSize) return rows;
    }
}

function addCountryName(country) {
    if (typeof country !== 'string' || !country.trim()) return;
    const normalized = normalizeText(country);
    if (!countryNames.has(normalized)) countryNames.set(normalized, country.trim());
}

function prepareApprovedTemplate(template) {
    const name = getTemplateName(template);
    if (!name) return null;
    return {
        id: template.id,
        name,
        country: template.country,
        file_name: template.file_name,
        content: template.content,
        price: getTemplatePrice(template)
    };
}

async function loadApprovedModulesForCountry(country) {
    const key = normalizeText(country);
    if (approvedModulesByCountry.has(key)) return approvedModulesByCountry.get(key);
    if (approvedModuleRequests.has(key)) return approvedModuleRequests.get(key);
    const request = (async () => {
        const supabase = await getSupabaseClient();
        const modules = await fetchAllRows(() => supabase
            .from('custom_modules')
            .select('vehicle, country, module_type, content')
            .eq('status', 'approved')
            .eq('is_current', true)
            .ilike('country', escapeIlike(country))
            .order('created_at', { ascending: false }));
        approvedModulesByCountry.set(key, modules);
        return modules;
    })();
    approvedModuleRequests.set(key, request);
    try {
        return await request;
    } finally {
        approvedModuleRequests.delete(key);
    }
}

async function loadApprovedTemplatesForCountry(country) {
    const key = normalizeText(country);
    if (approvedTemplatesByCountry.has(key)) return approvedTemplatesByCountry.get(key);
    if (approvedTemplateRequests.has(key)) return approvedTemplateRequests.get(key);
    const request = (async () => {
        const supabase = await getSupabaseClient();
        const rows = await fetchAllRows(() => supabase
            .from('templates')
            .select('id, country, file_name, content')
            .eq('status', 'approved')
            .ilike('country', escapeIlike(country))
            .order('created_at', { ascending: false }));
        const templates = rows.map(prepareApprovedTemplate).filter(Boolean);
        approvedTemplatesByCountry.set(key, templates);
        return templates;
    })();
    approvedTemplateRequests.set(key, request);
    try {
        return await request;
    } finally {
        approvedTemplateRequests.delete(key);
    }
}

async function loadAllApprovedTemplates() {
    if (allApprovedTemplatesRequest) return allApprovedTemplatesRequest;
    allApprovedTemplatesRequest = (async () => {
        const supabase = await getSupabaseClient();
        const rows = await fetchAllRows(() => supabase
            .from('templates')
            .select('id, country, file_name, content')
            .eq('status', 'approved')
            .order('created_at', { ascending: false }));
        const templatesByCountry = new Map();
        rows.map(prepareApprovedTemplate).filter(Boolean).forEach(template => {
            const key = normalizeText(template.country);
            const templates = templatesByCountry.get(key) || [];
            if (!templates.some(item => item.id === template.id)) templates.push(template);
            templatesByCountry.set(key, templates);
        });
        approvedTemplatesByCountry.clear();
        templatesByCountry.forEach((templates, key) => approvedTemplatesByCountry.set(key, templates));
        return rows.map(prepareApprovedTemplate).filter(Boolean);
    })();
    try {
        return await allApprovedTemplatesRequest;
    } finally {
        allApprovedTemplatesRequest = null;
    }
}

async function ensureResearchNames() {
    if (researchNamesRequest) return researchNamesRequest;
    researchNamesRequest = (async () => {
        const names = await loadResearchNames();
        names.forEach((name, nodeId) => researchNames.set(nodeId, name));
    })();
    try {
        await researchNamesRequest;
    } finally {
        researchNamesRequest = null;
    }
}

async function loadLiveResearch(country) {
    const key = normalizeText(country);
    if (liveResearchByCountry.has(key)) return liveResearchByCountry.get(key);
    if (liveResearchRequests.has(key)) return liveResearchRequests.get(key);
    const request = (async () => {
        const supabase = await getSupabaseClient();
        const countryRows = await fetchAllRows(() => supabase
            .from('investigation_countries')
            .select('id, country')
            .ilike('country', escapeIlike(country)));
        if (!countryRows.length) {
            liveResearchByCountry.set(key, []);
            return [];
        }
        await ensureResearchNames();
        const states = await fetchAllRows(() => supabase
            .from('investigation_country_states')
            .select('country_id, node_id, category, status')
            .in('status', ['completed', 'in_progress'])
            .in('country_id', countryRows.map(item => item.id)));
        const items = states.map(state => ({
            node_id: state.node_id,
            category: state.category,
            status: state.status,
            name: researchNames.get(state.node_id) || state.node_id
        }));
        liveResearchByCountry.set(key, items);
        return items;
    })();
    liveResearchRequests.set(key, request);
    try {
        return await request;
    } finally {
        liveResearchRequests.delete(key);
    }
}

async function loadCommunityPosts() {
    const supabase = await getSupabaseClient();
    const sources = await Promise.all([
        fetchAllRows(() => supabase.from('country_wiki_posts').select('country').order('country'))
            .then(data => ({ data }))
            .catch(error => ({ error, label: 'publicaciones' })),
        fetchAllRows(() => supabase.from('custom_modules')
            .select('country')
            .eq('status', 'approved')
            .eq('is_current', true)
            .order('country'))
            .then(data => ({ data }))
            .catch(error => ({ error, label: 'módulos aprobados' })),
        fetchAllRows(() => supabase.from('templates')
            .select('country')
            .eq('status', 'approved')
            .order('country'))
            .then(data => ({ data }))
            .catch(error => ({ error, label: 'plantillas aprobadas' })),
        fetchAllRows(() => supabase.from('investigation_countries').select('country').order('country'))
            .then(data => ({ data }))
            .catch(error => ({ error, label: 'países con investigaciones' }))
    ]);
    countryNames.clear();
    sources.forEach(source => (source.data || []).forEach(row => addCountryName(row.country)));
    renderCommunityPosts();
    updateWikiStatus();
    const failures = sources
        .filter(source => source.error)
        .map(source => `${source.label}: ${source.error.message}`);
    if (failures.length) {
        showStatus(
            statusMessage,
            `${countryNames.size} países disponibles. No se pudieron indexar ${failures.join('; ')}.`,
            true
        );
    }
}

function renderCommunityPosts() {
    countryArticles.replaceChildren();
    countryArticlesByName.clear();
    [...countryNames.entries()]
        .sort(([, a], [, b]) => a.localeCompare(b, 'es'))
        .forEach(([key, country]) => {
            const article = createElement('details', undefined, 'research-publication');
            article.dataset.countryKey = key;
            article.dataset.searchText = normalizeText(country);
            const summary = createElement('summary');
            summary.append(createElement('strong', country));
            article.append(summary);
            article.addEventListener('toggle', () => {
                if (!article.open || article.dataset.loaded === 'true' || article.dataset.loading === 'true') return;
                article.dataset.loading = 'true';
                article.append(createElement('p', 'Cargando información del país...', 'wiki-empty'));
                loadCountryDetails(country, article).catch(error => {
                    article.querySelector('.wiki-empty')?.remove();
                    article.append(createElement(
                        'p',
                        `No se pudo cargar la información de ${country}: ${error.message}`,
                        'wiki-empty'
                    ));
                    article.dataset.loading = 'false';
                });
            });
            countryArticles.append(article);
            countryArticlesByName.set(key, article);
        });
    filterCountries();
}

async function loadCountryDetails(country, article) {
    const supabase = await getSupabaseClient();
    const { data, error } = await supabase
        .from('country_wiki_posts')
        .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
        .ilike('country', escapeIlike(country))
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
    if (error) throw error;
    if (data) {
        const previous = communityPosts.find(post => normalizeText(post.country) === normalizeText(country));
        communityPosts = communityPosts.filter(post => normalizeText(post.country) !== normalizeText(country));
        communityPosts.push(data);
        renderCommunityPostContent(data, article);
        if (previous?.id !== data.id) filterCountries();
    } else {
        renderApprovedCatalogCountry(country, article);
    }
    article.dataset.loading = 'false';
}

function renderApprovedCatalogCountry(country, article) {
    article.replaceChildren();
    article.dataset.loaded = 'true';
    const summary = createElement('summary');
    summary.append(createElement('strong', country));
    summary.append(document.createTextNode(' · Datos disponibles'));
    article.append(summary);

    const content = createElement('div', undefined, 'research-publication-content');
    createLazySection(content, 'Armamento aprobado', async container => {
        const templates = await loadApprovedTemplatesForCountry(country);
        renderArmamentCatalog(container, templates, [], false);
        updateCountrySearch(article, country);
    });
    createLazySection(content, 'Módulos aprobados', async container => {
        const modules = await loadApprovedModulesForCountry(country);
        renderSnapshotList(
            container,
            'Módulos aprobados',
            groupModulesByName(modules),
            formatGroupedModule,
            false
        );
        updateCountrySearch(article, country);
    });
    createLazySection(content, 'Investigaciones en curso e investigadas', async container => {
        const items = await loadLiveResearch(country);
        renderLiveResearch(container, country, items, false);
        updateCountrySearch(article, country);
    });

    const createButton = createElement('button', 'Crear publicación');
    createButton.type = 'button';
    createButton.className = 'btn btn-primary';
    const form = createCountryPublicationForm(country);
    createButton.addEventListener('click', () => {
        createButton.hidden = true;
        form.hidden = false;
        form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
    content.append(createButton, form);
    article.append(content);
    article.dataset.searchText = normalizeText(country);
}

function createCountryPublicationForm(country) {
    const countryKey = normalizeText(country);
    const form = createElement('form');
    form.id = `formulario-nueva-publicacion-${countryKey.replace(/[^a-z0-9]+/g, '-')}`;
    form.className = 'plantilla-contenido wiki-create-publication-form';
    form.hidden = true;

    const field = createElement('div');
    field.className = 'campo';
    const contentId = `${form.id}-contenido`;
    const label = createElement('label', 'Publicación');
    label.htmlFor = contentId;
    const textarea = document.createElement('textarea');
    textarea.id = contentId;
    textarea.name = 'content';
    textarea.rows = 8;
    textarea.maxLength = 10000;
    textarea.required = true;
    textarea.placeholder = `Escribe la historia y descripción de ${country}...`;
    field.append(label, textarea);
    form.append(field);
    renderEconomyFields(form);

    const actions = createElement('div', undefined, 'acciones');
    const saveButton = createElement('button', 'Guardar publicación');
    saveButton.type = 'submit';
    saveButton.className = 'btn btn-primary';
    const cancelButton = createElement('button', 'Cancelar');
    cancelButton.type = 'button';
    cancelButton.className = 'btn btn-secondary';
    const feedback = createElement('p', undefined, 'comprobante-modulos');
    feedback.setAttribute('role', 'status');
    actions.append(saveButton, cancelButton);
    form.append(actions, feedback);

    cancelButton.addEventListener('click', () => {
        form.hidden = true;
        form.parentElement.querySelector('button').hidden = false;
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;

        saveButton.disabled = true;
        showStatus(feedback, 'Guardando publicación...');
        try {
            const supabase = await getSupabaseClient();
            const existingPost = await findExistingCountryPost(country, supabase);
            if (existingPost) {
                showStatus(feedback, `Ya existe una publicación para «${existingPost.country}». Búscala en las publicaciones de países.`);
                return;
            }
            const { data, error } = await supabase
                .from('country_wiki_posts')
                .insert({
                    country,
                    content: textarea.value.trim(),
                    economy: readEconomy(form),
                    weapons: [],
                    approved_modules: [],
                    investigations: []
                })
                .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
                .single();
            if (error) throw error;

            addCountryName(data.country);
            communityPosts.unshift(data);
            renderCommunityPosts();
            filterCountries();
            updateWikiStatus();
            showStatus(publicationStatus, `Se creó la publicación de ${country}. Ya puedes editarla desde su tarjeta.`);
        } catch (error) {
            showStatus(feedback, `No se pudo crear la publicación: ${error.message}`, true);
        } finally {
            saveButton.disabled = false;
        }
    });
    return form;
}

function escapeIlike(value) {
    return value.replace(/[\\%_]/g, character => `\\${character}`);
}

async function findExistingCountryPost(country, supabase) {
    const normalizedCountry = normalizeText(country);
    const localPost = communityPosts.find(post => normalizeText(post.country) === normalizedCountry);
    if (localPost) return localPost;

    const { data, error } = await supabase
        .from('country_wiki_posts')
        .select('id, country')
        .ilike('country', escapeIlike(country))
        .limit(1);
    if (error) throw error;
    return data?.[0] || null;
}

function getModuleName(module) {
    if (typeof module === 'string') return module;
    return module.content?.nombre
        || module.content?.Nombre
        || module.content?.nombre_del_arma
        || module.content?.name
        || module.content?.seccion_1_informacion_general?.nombre_del_arma
        || 'Módulo sin nombre';
}

function getTemplateName(template) {
    const content = template.content;
    return content?.titulo
        || content?.ficha_unidad?.informacion_general?.nombre_unidad
        || content?.informacion_general?.nombre
        || content?.informacion_general?.nombre_unidad
        || content?.[0]?.Nombre
        || template.file_name.replace(/\.json$/i, '');
}

function getResearchName(item) {
    return item?.name || researchNames.get(item?.node_id) || item?.node_id || 'Investigación sin nombre';
}

function getPostSearchText(post) {
    const research = Array.isArray(post.investigations)
        ? post.investigations.map(item => [
            getResearchName(item),
            item.category,
            item.status
        ].filter(Boolean).join(' '))
        : [];
    const countryKey = normalizeText(post.country);
    const modules = (approvedModulesByCountry.get(countryKey) || []).map(getModuleName);
    const templates = (approvedTemplatesByCountry.get(countryKey) || [])
        .map(template => template.name);
    return normalizeText([
        post.country,
        post.content,
        JSON.stringify(post.economy || {}),
        ...modules,
        ...templates,
        ...research
    ].join(' '));
}

async function collectCountryData(country, supabase) {
    const pattern = escapeIlike(country);
    const [modulesResult, templatesResult, countriesResult] = await Promise.all([
        supabase
            .from('custom_modules')
            .select('vehicle, module_type, country, content, price')
            .eq('status', 'approved')
            .eq('is_current', true)
            .ilike('country', pattern),
        supabase
            .from('templates')
            .select('country, file_name, content')
            .eq('status', 'approved')
            .ilike('country', pattern),
        supabase
            .from('investigation_countries')
            .select('id')
            .ilike('country', pattern)
            .limit(2)
    ]);
    if (modulesResult.error) throw modulesResult.error;
    if (templatesResult.error) throw templatesResult.error;
    if (countriesResult.error) throw countriesResult.error;

    let investigations = [];
    if (countriesResult.data.length) {
        const statesResult = await supabase
            .from('investigation_country_states')
            .select('node_id, category, status, updated_at')
            .in('country_id', countriesResult.data.map(item => item.id));
        if (statesResult.error) throw statesResult.error;
        investigations = statesResult.data.map(item => ({
            ...item,
            name: researchNames.get(item.node_id) || item.node_id
        }));
    }

    const modules = modulesResult.data || [];
    return {
        weapons: (templatesResult.data || []).map(getTemplateName),
        approved_modules: modules.map(module => ({
            ...module,
            content: { nombre: getModuleName(module) }
        })),
        investigations
    };
}

publicationForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!publicationForm.reportValidity()) return;

    const country = document.getElementById('nombre-pais-publicacion').value.trim();
    const content = document.getElementById('contenido-publicacion-pais').value.trim();
    if (!country || country.length > 100 || !content) {
        showStatus(publicationStatus, 'Escribe el nombre del país y el contenido de la publicación.', true);
        return;
    }

    const button = document.getElementById('publicar-pais');
    button.disabled = true;
    showStatus(publicationStatus, 'Recopilando información aprobada del país y publicando…');
    try {
        const supabase = await getSupabaseClient();
        const existingPost = await findExistingCountryPost(country, supabase);
        if (existingPost) {
            showStatus(publicationStatus, `Ya existe una publicación para «${existingPost.country}». Búscala en las publicaciones de países.`, true);
            return;
        }
        const snapshot = await collectCountryData(country, supabase);
        const economy = readEconomy(publicationForm);
        const { data, error } = await supabase
            .from('country_wiki_posts')
            .insert({ country, content, economy, ...snapshot })
            .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
            .single();
        if (error) throw error;

        approvedModulesByCountry.set(normalizeText(country), [
            ...snapshot.approved_modules
        ]);
        approvedTemplatesByCountry.set(normalizeText(country), snapshot.weapons.map(name => ({ name, country })));
        addCountryName(country);
        communityPosts.unshift(data);
        publicationForm.reset();
        renderCommunityPosts();
        filterCountries();
        updateWikiStatus();
        showStatus(publicationStatus, `Publicación de ${country} guardada con ${snapshot.weapons.length} armas, ${snapshot.approved_modules.length} módulos aprobados y ${snapshot.investigations.length} investigaciones.`);
    } catch (error) {
        showStatus(publicationStatus, `No se pudo guardar la publicación: ${error.message}`, true);
    } finally {
        button.disabled = false;
    }
});

searchInput.addEventListener('input', filterCountries);

loadCommunityPosts().catch(error => {
    showStatus(statusMessage, `No se pudieron cargar las publicaciones: ${error.message}`, true);
    console.error('Error al cargar las publicaciones de la wiki:', error);
});
