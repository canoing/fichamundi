import { supabase } from './supabase.js';

const MODULE_CATALOG = {
    empty: { label: 'Vacío', cost: 0, time: 0, pib: 0, special: '' },
    extractive: {
        label: 'Extractivo (minas, pozos, granjas)',
        cost: 2000,
        time: 5,
        pib: 1000,
        special: '+10 unidades de materia prima / mes'
    },
    industrial: {
        label: 'Industrial / Astillero',
        cost: 4000,
        time: 12,
        pib: 1500,
        special: '+10 módulos de armamento'
    },
    urban: {
        label: 'Urbano / Financiero',
        cost: 5000,
        time: 20,
        pib: 2500,
        special: 'Genera créditos estatales'
    },
    specialized: {
        label: 'Especializado / Personalizado',
        cost: 0,
        time: 0,
        pib: 0,
        special: 'Bono de Lore o ventaja táctica'
    },
    rail: {
        label: 'Estación / Red ferroviaria',
        cost: 2000,
        time: 12,
        pib: 0,
        special: 'Conecta HQ y bases; transferir 100% de SUP'
    },
    depot: {
        label: 'Depósito logístico',
        cost: 0,
        time: 0,
        pib: 0,
        special: 'Base de suministros: 8 PS'
    },
    hq: {
        label: 'Centro logístico nacional / HQ',
        cost: 0,
        time: 0,
        pib: 0,
        special: 'Requiere ND3 y ocupa 2 slots'
    }
};

const DEVELOPMENT = {
    1: { label: 'Nivel 1 · Subdesarrollado', multiplier: 0.8 },
    2: { label: 'Nivel 2 · En desarrollo', multiplier: 1 },
    3: { label: 'Nivel 3 · Metropolitana', multiplier: 1.5 }
};

const form = document.getElementById('formulario-semi');
const gridElement = document.getElementById('semi-grid');
const scaleElement = document.getElementById('semi-scale');
const summaryElement = document.getElementById('semi-summary');
const mapStatus = document.getElementById('semi-map-status');
const publicationStatus = document.getElementById('estado-publicacion-semi');
const postsStatus = document.getElementById('estado-semi');
const postsElement = document.getElementById('articulos-semi');
const searchInput = document.getElementById('buscar-semi');
const treatyList = document.getElementById('lista-tlc');

let nextDepartmentId = 1;
let state = createInitialState();
let communityPosts = [];

function createInitialState() {
    nextDepartmentId = 1;
    return {
        root: createDepartment('Capital / territorio'),
        organization: 'none',
        focus: 'none',
        lore: '',
        treaties: [],
        foreignInvestment: 0
    };
}

function createDepartment(name) {
    return {
        id: `departamento-${nextDepartmentId++}`,
        name,
        development: 2,
        slotLimit: 10,
        slots: [],
        children: null
    };
}

function getScale(departmentCount) {
    if (departmentCount <= 10) {
        return { min: 8, max: 10, countryCeiling: 80, label: '1–10 departamentos' };
    }
    if (departmentCount <= 20) {
        return { min: 5, max: 6, countryCeiling: 100, label: '11–20 departamentos' };
    }
    if (departmentCount <= 32) {
        return { min: 3, max: 4, countryCeiling: 120, label: '21–32 departamentos' };
    }
    return { min: 2, max: 3, countryCeiling: 140, label: '33+ departamentos' };
}

function getLeaves(node = state.root) {
    if (!node.children) return [node];
    return node.children.flatMap(child => getLeaves(child));
}

function getDepartmentCount() {
    return getLeaves().length;
}

function getTotalSlots() {
    return getLeaves().reduce((total, department) => total + department.slots.length, 0);
}

function normalizeDepartmentLimits() {
    const scale = getScale(getDepartmentCount());
    getLeaves().forEach(department => {
        if (department.slotLimit < scale.min || department.slotLimit > scale.max) {
            department.slotLimit = scale.max;
        }
        if (department.slots.length > department.slotLimit) {
            department.slots.splice(department.slotLimit);
        }
    });
}

function findDepartment(id, node = state.root) {
    if (node.id === id) return node;
    if (!node.children) return null;
    for (const child of node.children) {
        const found = findDepartment(id, child);
        if (found) return found;
    }
    return null;
}

function splitDepartment(id) {
    const department = findDepartment(id);
    if (!department || department.children) return;
    const baseName = department.name.trim() || 'Departamento';
    department.children = [1, 2, 3, 4].map(number =>
        createDepartment(`${baseName} · ${number}`)
    );
    normalizeDepartmentLimits();
    render();
}

function mergeDepartment(id) {
    const department = findDepartment(id);
    if (!department || !department.children) return;
    department.children = null;
    department.name = department.name || 'Departamento';
    normalizeDepartmentLimits();
    render();
}

function createElement(tagName, text, className) {
    const element = document.createElement(tagName);
    if (text !== undefined && text !== null) element.textContent = String(text);
    if (className) element.className = className;
    return element;
}

function renderScale() {
    scaleElement.replaceChildren();
    const count = getDepartmentCount();
    const scale = getScale(count);
    const boxes = [
        ['Departamentos', count],
        ['Escala activa', scale.label],
        ['Slots por departamento', `${scale.min}–${scale.max}`],
        ['Techo nacional', `${scale.countryCeiling} slots`],
        ['Slots usados', `${getTotalSlots()} / ${scale.countryCeiling}`]
    ];
    boxes.forEach(([label, value]) => {
        const box = createElement('div', undefined, 'semi-scale-box');
        box.append(createElement('strong', label), createElement('span', value));
        scaleElement.append(box);
    });
}

function renderDepartment(node, depth = 0) {
    if (node.children) {
        const branch = createElement('div', undefined, 'semi-branch');
        branch.dataset.id = node.id;
        node.children.forEach(child => branch.append(renderDepartment(child, depth + 1)));
        const merge = createElement('button', 'Unir cuadrados', 'btn btn-secondary');
        merge.type = 'button';
        merge.dataset.action = 'merge';
        merge.dataset.id = node.id;
        branch.append(merge);
        return branch;
    }

    const scale = getScale(getDepartmentCount());
    const card = createElement('section', undefined, 'semi-department');
    card.dataset.id = node.id;
    const header = createElement('div', undefined, 'semi-department-header');
    const nameInput = createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 80;
    nameInput.value = node.name;
    nameInput.dataset.field = 'name';
    nameInput.dataset.id = node.id;
    nameInput.setAttribute('aria-label', 'Nombre del departamento');
    const splitButton = createElement('button', 'Dividir en 4', 'btn btn-secondary');
    splitButton.type = 'button';
    splitButton.dataset.action = 'split';
    splitButton.dataset.id = node.id;
    header.append(nameInput, splitButton);
    card.append(header);

    const fields = createElement('div', undefined, 'semi-department-fields');
    const levelField = createElement('div');
    const levelLabel = createElement('label', 'Nivel de desarrollo');
    levelLabel.htmlFor = `nivel-${node.id}`;
    const levelSelect = createElement('select');
    levelSelect.id = `nivel-${node.id}`;
    levelSelect.dataset.field = 'development';
    levelSelect.dataset.id = node.id;
    Object.entries(DEVELOPMENT).forEach(([value, item]) => {
        levelSelect.add(new Option(item.label, value));
    });
    levelSelect.value = String(node.development);
    levelField.append(levelLabel, levelSelect);

    const limitField = createElement('div');
    const limitLabel = createElement('label', 'Capacidad máxima');
    limitLabel.htmlFor = `limite-${node.id}`;
    const limitSelect = createElement('select');
    limitSelect.id = `limite-${node.id}`;
    limitSelect.dataset.field = 'slotLimit';
    limitSelect.dataset.id = node.id;
    for (let value = scale.min; value <= scale.max; value += 1) {
        limitSelect.add(new Option(String(value), String(value)));
    }
    limitSelect.value = String(node.slotLimit);
    limitField.append(limitLabel, limitSelect);

    const countField = createElement('div');
    const countLabel = createElement('label', 'Slots desbloqueados');
    countLabel.htmlFor = `slots-${node.id}`;
    const countSelect = createElement('select');
    countSelect.id = `slots-${node.id}`;
    countSelect.dataset.field = 'slotCount';
    countSelect.dataset.id = node.id;
    for (let value = 0; value <= node.slotLimit; value += 1) {
        countSelect.add(new Option(String(value), String(value)));
    }
    countSelect.value = String(node.slots.length);
    countField.append(countLabel, countSelect);
    fields.append(levelField, limitField, countField);
    card.append(fields);

    const nd2Cost = getDevelopmentCost(2);
    const nd3Cost = getDevelopmentCost(3);
    card.append(createElement(
        'p',
        `Subir ND1→ND2: $${formatMillions(nd2Cost)} M / 6 meses · ND2→ND3: $${formatMillions(nd3Cost)} M / 12 meses`,
        'inicio-descripcion'
    ));

    const cost = getSlotUnlockCost(node.slots.length + 1);
    card.append(createElement(
        'p',
        `Próximo slot: $${formatMillions(cost)} M · 9 meses`,
        'inicio-descripcion'
    ));

    const slotList = createElement('div', undefined, 'semi-slot-list');
    node.slots.forEach((slot, index) => {
        const slotElement = createElement('div', undefined, 'semi-slot');
        slotElement.append(createElement('span', `#${index + 1}`, 'semi-slot-number'));
        const moduleSelect = createElement('select');
        moduleSelect.dataset.field = 'module';
        moduleSelect.dataset.id = node.id;
        moduleSelect.dataset.slot = String(index);
        Object.entries(MODULE_CATALOG).forEach(([value, item]) => {
            moduleSelect.add(new Option(item.label, value));
        });
        moduleSelect.value = slot.type;
        slotElement.append(moduleSelect);

        const moduleData = getAdjustedModuleData(slot);
        const moduleInfo = slot.type === 'specialized'
            ? 'Coste, tiempo, PIB y bono definidos por el proyecto.'
            : `$${formatMillions(moduleData.cost)} M · ${moduleData.time} meses · PIB base $${formatMillions(moduleData.pib)} M · ${moduleData.special}`;
        slotElement.append(createElement('p', moduleInfo, 'inicio-descripcion'));
        slotList.append(slotElement);

        if (slot.type === 'specialized') {
            const custom = createElement('div', undefined, 'semi-custom-module');
            const fieldsData = [
                ['cost', 'Costo M', 'number', slot.cost],
                ['time', 'Meses', 'number', slot.time],
                ['pib', 'PIB base M', 'number', slot.pib],
                ['special', 'Bono / ventaja', 'text', slot.special]
            ];
            fieldsData.forEach(([field, label, type, value]) => {
                const wrapper = createElement('div');
                const input = createElement('input');
                input.type = type;
                input.value = value;
                input.dataset.field = `custom-${field}`;
                input.dataset.id = node.id;
                input.dataset.slot = String(index);
                input.placeholder = label;
                input.setAttribute('aria-label', label);
                wrapper.append(createElement('label', label), input);
                custom.append(wrapper);
            });
            slotElement.append(custom);
        }
    });
    card.append(slotList);

    const hqWarning = node.slots.some(slot => slot.type === 'hq') && node.slots.length < 2;
    if (hqWarning) {
        card.append(createElement('p', 'El HQ requiere 2 slots desbloqueados.', 'semi-warning'));
    }
    if (node.slots.some(slot => slot.type === 'hq') && node.development < 3) {
        card.append(createElement('p', 'El HQ requiere que el departamento sea Nivel 3.', 'semi-warning'));
    }

    return card;
}

function renderGrid() {
    normalizeDepartmentLimits();
    renderScale();
    gridElement.replaceChildren(renderDepartment(state.root));
    renderSummary();
}

function render() {
    renderGrid();
    renderTreaties();
}

function getSlotUnlockCost(slotNumber) {
    let cost = 3000 * slotNumber;
    if (state.organization === 'federal') cost *= 0.75;
    if (state.focus === 'autarkic') cost *= 0.5;
    return cost;
}

function formatMillions(value) {
    return Math.round(value).toLocaleString('es-ES');
}

function getModuleData(slot) {
    if (!slot || slot.type === 'empty') return MODULE_CATALOG.empty;
    if (slot.type === 'specialized') {
        return {
            label: 'Especializado',
            cost: Number(slot.cost) || 0,
            time: Number(slot.time) || 0,
            pib: Number(slot.pib) || 0,
            special: slot.special || ''
        };
    }
    return MODULE_CATALOG[slot.type] || MODULE_CATALOG.empty;
}

function getDevelopmentCost(targetLevel) {
    let cost = targetLevel === 2 ? 20000 : 30000;
    if (state.organization === 'central') cost *= 0.8;
    return cost;
}

function getAdjustedModuleData(slot) {
    const module = getModuleData(slot);
    let cost = module.cost;
    let time = module.time;
    let special = module.special;

    if (state.focus === 'industrial' && (slot.type === 'extractive' || slot.type === 'industrial')) {
        cost *= 0.8;
        time -= 1;
    }
    if (state.focus === 'industrial' && slot.type === 'rail') cost = 2000;
    if (state.focus === 'militarist' && slot.type === 'urban') cost *= 1.5;
    if (state.organization === 'central') time *= 0.75;
    if (state.organization === 'federal' && slot.type === 'rail') cost *= 1.2;
    if (state.focus === 'militarist' && slot.type === 'depot') {
        special = `${special} · +50% de PS`;
    }

    return { ...module, cost, time, special };
}

function calculateEconomy() {
    let pib = 0;
    let moduleCount = 0;
    let urbanCount = 0;
    let extractiveCount = 0;
    let industrialCount = 0;
    let railCount = 0;
    let depotCount = 0;
    let hqCount = 0;
    let warnings = [];

    getLeaves().forEach(department => {
        const multiplier = DEVELOPMENT[department.development].multiplier;
        department.slots.forEach(slot => {
            const module = getModuleData(slot);
            if (slot.type === 'empty') return;
            moduleCount += 1;
            if (slot.type === 'urban') urbanCount += 1;
            if (slot.type === 'extractive') extractiveCount += 1;
            if (slot.type === 'industrial') industrialCount += 1;
            if (slot.type === 'rail') railCount += 1;
            if (slot.type === 'depot') depotCount += 1;
            if (slot.type === 'hq') hqCount += 1;
            let base = module.pib;
            if (state.focus === 'financial' && slot.type === 'urban') base += 500;
            if (state.focus === 'financial' && slot.type !== 'urban') base *= 0.9;
            if (state.focus === 'industrial' && slot.type === 'urban') base *= 0.75;
            if (state.focus === 'militarist' && slot.type === 'urban') base *= 0.75;
            pib += base * multiplier;
        });
        if (department.slots.some(slot => slot.type === 'hq')) {
            if (department.slots.length < 2) warnings.push(`${department.name}: HQ necesita 2 slots.`);
            if (department.development < 3) warnings.push(`${department.name}: HQ necesita ND3.`);
        }
    });

    let treatyBonus = 0;
    state.treaties.forEach(treaty => {
        let bonus = 1000 + 500 * Number(treaty.modules || 0);
        if (state.focus === 'financial') bonus *= 1.2;
        if (state.focus === 'autarkic') bonus = 1000;
        treatyBonus += bonus;
    });

    pib += treatyBonus + Number(state.foreignInvestment || 0);
    const militaryPercent = state.focus === 'militarist' ? 10 : 8;
    const militaryBudget = pib * militaryPercent / 100;
    const scale = getScale(getDepartmentCount());
    const slotCeiling = scale.countryCeiling;
    if (getTotalSlots() > slotCeiling) warnings.push(`Los slots usados exceden el techo de ${slotCeiling}.`);

    return {
        pib,
        treatyBonus,
        militaryBudget,
        militaryPercent,
        moduleCount,
        urbanCount,
        extractiveCount,
        industrialCount,
        railCount,
        depotCount,
        hqCount,
        warnings
    };
}

function renderSummary() {
    const economy = calculateEconomy();
    const rows = [
        ['PIB nacional', `$${formatMillions(economy.pib)} M`],
        ['Bono de TLC', `$${formatMillions(economy.treatyBonus)} M`],
        ['Presupuesto militar', `$${formatMillions(economy.militaryBudget)} M (${economy.militaryPercent}%)`],
        ['Módulos instalados', economy.moduleCount],
        ['Slots usados', `${getTotalSlots()} / ${getScale(getDepartmentCount()).countryCeiling}`]
    ];
    summaryElement.replaceChildren();
    rows.forEach(([label, value]) => {
        summaryElement.append(createElement('dt', label), createElement('dd', value));
    });
    mapStatus.textContent = economy.warnings.join(' ');
}

function ensureSlotCount(department, count) {
    while (department.slots.length < count) {
        department.slots.push({ type: 'empty', cost: 0, time: 0, pib: 0, special: '' });
    }
    if (department.slots.length > count) {
        department.slots.splice(count);
    }
}

function handleGridChange(event) {
    const target = event.target;
    const id = target.dataset.id;
    if (!id) return;
    const department = findDepartment(id);
    if (!department) return;
    const field = target.dataset.field;
    if (field === 'name') department.name = target.value;
    if (field === 'development') department.development = Number(target.value);
    if (field === 'slotLimit') {
        department.slotLimit = Number(target.value);
        if (department.slots.length > department.slotLimit) department.slots.splice(department.slotLimit);
    }
    if (field === 'slotCount') {
        const proposed = Number(target.value);
        const currentTotal = getTotalSlots();
        const newTotal = currentTotal - department.slots.length + proposed;
        if (newTotal > getScale(getDepartmentCount()).countryCeiling) {
            mapStatus.textContent = `No puede superar el techo de ${getScale(getDepartmentCount()).countryCeiling} slots.`;
            target.value = String(department.slots.length);
            return;
        }
        ensureSlotCount(department, proposed);
    }
    if (field === 'module') {
        const slot = department.slots[Number(target.dataset.slot)];
        slot.type = target.value;
        if (slot.type === 'specialized') {
            slot.cost = 0;
            slot.time = 0;
            slot.pib = 0;
            slot.special = '';
        }
    }
    if (field?.startsWith('custom-')) {
        const slot = department.slots[Number(target.dataset.slot)];
        slot[field.replace('custom-', '')] = target.type === 'number' ? Number(target.value) : target.value;
    }
    render();
}

gridElement.addEventListener('click', event => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    if (button.dataset.action === 'split') splitDepartment(button.dataset.id);
    if (button.dataset.action === 'merge') mergeDepartment(button.dataset.id);
});

gridElement.addEventListener('change', handleGridChange);
gridElement.addEventListener('input', event => {
    if (event.target.dataset.field === 'name') {
        const department = findDepartment(event.target.dataset.id);
        if (department) department.name = event.target.value;
    }
    if (event.target.dataset.field?.startsWith('custom-')) {
        const department = findDepartment(event.target.dataset.id);
        const slot = department?.slots[Number(event.target.dataset.slot)];
        if (!slot) return;
        const field = event.target.dataset.field.replace('custom-', '');
        slot[field] = event.target.type === 'number' ? Number(event.target.value) : event.target.value;
        renderSummary();
    }
});

document.getElementById('reiniciar-mapa').addEventListener('click', () => {
    state.root = createDepartment('Capital / territorio');
    render();
});

form.elements.organization.addEventListener('change', event => {
    state.organization = event.target.value;
    renderSummary();
});

form.elements.focus.addEventListener('change', event => {
    state.focus = event.target.value;
    renderSummary();
});

form.elements.lore.addEventListener('input', event => {
    state.lore = event.target.value;
});

form.elements.foreign_investment.addEventListener('input', event => {
    state.foreignInvestment = Number(event.target.value) || 0;
    renderSummary();
});

document.getElementById('agregar-tlc').addEventListener('click', () => {
    const name = document.getElementById('tlc-nombre').value.trim();
    const modules = Number(document.getElementById('tlc-modulos').value) || 0;
    if (!name) return;
    state.treaties.push({ name, modules });
    document.getElementById('tlc-nombre').value = '';
    document.getElementById('tlc-modulos').value = '0';
    renderTreaties();
    renderSummary();
});

function renderTreaties() {
    treatyList.replaceChildren();
    state.treaties.forEach((treaty, index) => {
        const item = createElement('div', undefined, 'semi-treaty');
        item.append(createElement('span', `${treaty.name} · ${treaty.modules} módulos financieros`));
        const remove = createElement('button', 'Eliminar', 'btn btn-secondary');
        remove.type = 'button';
        remove.dataset.treaty = String(index);
        remove.addEventListener('click', () => {
            state.treaties.splice(index, 1);
            renderTreaties();
            renderSummary();
        });
        item.append(remove);
        treatyList.append(item);
    });
}

function serializeState() {
    return {
        root: state.root,
        organization: state.organization,
        focus: state.focus,
        lore: state.lore,
        treaties: state.treaties,
        foreignInvestment: state.foreignInvestment
    };
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const economy = calculateEconomy();
    if (economy.warnings.length) {
        publicationStatus.hidden = false;
        publicationStatus.textContent = economy.warnings.join(' ');
        return;
    }
    const country = form.elements.country.value.trim();
    const content = form.elements.content.value.trim();
    const submitButton = document.getElementById('publicar-semi');
    submitButton.disabled = true;
    publicationStatus.hidden = false;
    publicationStatus.textContent = 'Publicando país...';
    try {
        const { data, error } = await supabase
            .from('country_wiki_posts')
            .insert({
                country,
                content,
                economy: {
                    gdp_latest: economy.pib,
                    military_spending: economy.militaryPercent,
                    semi: serializeState()
                },
                weapons: [],
                approved_modules: [],
                investigations: []
            })
            .select('id, country, content, economy, weapons, approved_modules, investigations, created_at')
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('No se pudo confirmar la publicación.');
        communityPosts.unshift(data);
        renderPosts();
        form.reset();
        state = createInitialState();
        render();
        publicationStatus.textContent = `Se publicó ${country}.`;
    } catch (error) {
        publicationStatus.textContent = `No se pudo publicar: ${error.message}`;
    } finally {
        submitButton.disabled = false;
    }
});

function renderMiniNode(node) {
    if (node.children) {
        const branch = createElement('div', undefined, 'semi-mini-grid');
        node.children.forEach(child => branch.append(renderMiniNode(child)));
        return branch;
    }
    const leaf = createElement('div', undefined, 'semi-mini-department');
    leaf.append(createElement('strong', node.name || 'Departamento'));
    leaf.append(createElement('span', ` · ND${node.development} · ${node.slots.length} slots`));
    return leaf;
}

function renderPosts() {
    postsElement.replaceChildren();
    const query = searchInput.value.trim().toLocaleLowerCase('es');
    const filtered = communityPosts.filter(post =>
        post.economy?.semi &&
        `${post.country} ${post.content}`.toLocaleLowerCase('es').includes(query)
    );
    if (!filtered.length) {
        postsStatus.textContent = 'No hay publicaciones SEMI.';
        return;
    }
    postsStatus.textContent = `${filtered.length} publicación(es) SEMI`;
    filtered.forEach(post => {
        const article = createElement('article', undefined, 'semi-post');
        article.append(createElement('h3', post.country));
        article.append(createElement('p', post.content, 'semi-post-content'));
        const semi = post.economy.semi;
        const leaves = getLeavesFromSerialized(semi.root);
        const stats = createElement('div', undefined, 'semi-post-stats');
        [
            ['Departamentos', leaves.length],
            ['Slots', leaves.reduce((sum, leaf) => sum + leaf.slots.length, 0)],
            ['PIB', `$${formatMillions(Number(post.economy.gdp_latest) || 0)} M`],
            ['Gasto militar', `${Number(post.economy.military_spending) || 0}%`]
        ].forEach(([label, value]) => {
            const stat = createElement('div', undefined, 'semi-post-stat');
            stat.append(createElement('strong', label), createElement('span', value));
            stats.append(stat);
        });
        article.append(stats, renderMiniNode(semi.root));
        postsElement.append(article);
    });
}

function getLeavesFromSerialized(node) {
    if (!node.children) return [node];
    return node.children.flatMap(child => getLeavesFromSerialized(child));
}

async function loadPosts() {
    try {
        const { data, error } = await supabase
            .from('country_wiki_posts')
            .select('id, country, content, economy, created_at')
            .order('created_at', { ascending: false });
        if (error) throw error;
        communityPosts = (data || []).filter(post => post.economy?.semi);
        renderPosts();
    } catch (error) {
        postsStatus.textContent = `No se pudieron cargar las publicaciones: ${error.message}`;
    }
}

searchInput.addEventListener('input', renderPosts);

const menuToggle = document.getElementById('menu-toggle');
const navMenu = document.getElementById('nav-menu');
if (menuToggle && navMenu) {
    menuToggle.addEventListener('click', () => {
        const open = navMenu.classList.toggle('abierto');
        menuToggle.classList.toggle('open', open);
        menuToggle.setAttribute('aria-expanded', String(open));
    });
}

render();
loadPosts();
