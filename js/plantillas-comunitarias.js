import { supabase } from './supabase.js';
import { createCountryMenuButton, createModeratorEconomyMenu } from './economia-moderacion.js';

const countryFilter = document.getElementById('filtro-pais');
const economyMenu = createModeratorEconomyMenu(document.getElementById('menu-economia-moderacion'));
const statusFilter = document.getElementById('filtro-estado');
const templateLists = {
    naval: document.getElementById('lista-plantillas-buques'),
    aircraft: document.getElementById('lista-plantillas-aviones'),
    tank: document.getElementById('lista-plantillas-tanques'),
    infantry: document.getElementById('lista-plantillas-divisiones'),
    legacy: document.getElementById('lista-plantillas-viejo-valky'),
    other: document.getElementById('lista-plantillas-otras')
};
const templateCategoryMenus = Object.fromEntries(
    Object.keys(templateLists).map(category => [
        category,
        document.querySelector(`[data-plantilla-categoria="${category}"]`)
    ])
);
const categoryFilePrefixes = {
    naval: 'buque-',
    aircraft: 'avion-',
    tank: 'tanque-',
    infantry: 'division-',
    legacy: 'viejo-valky-'
};
const listStatus = document.getElementById('estado-lista');
const accessForm = document.getElementById('formulario-acceso');
const accessSection = document.getElementById('acceso-moderacion');
const accessToggle = document.getElementById('mostrar-acceso');
const moderatorStatus = document.getElementById('estado-moderador');
const moderatorPanel = document.getElementById('panel-moderacion');
const legacyForm = document.getElementById('formulario-viejo-valky');
const legacyStatus = document.getElementById('estado-viejo-valky');
const shameList = document.getElementById('lista-plantillas-verguenza');
const shameCountry = 'verguesa';
const shameStorageKey = 'plantillas-comunitarias-verguenza';

let templates = [];
let commentsByTemplate = new Map();
let refutationsByTemplate = new Map();
let locallyConfirmedShameTemplateIds = new Set();
let pendingShameTemplateCountries = new Map();
let categoryMetadata = new Map();
let countryTemplateCache = new Map();
let categoryMetadataRequests = new Map();
let countryTemplateRequests = new Map();
let dataLoadVersion = 0;
let moderatorKey = '';

function showStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.style.display = message ? 'flex' : 'none';
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function createElement(tagName, text, className) {
    const element = document.createElement(tagName);
    if (text !== undefined) element.textContent = String(text);
    if (className) element.className = className;
    return element;
}

function formatDate(value) {
    return new Date(value).toLocaleString('es', {
        dateStyle: 'medium',
        timeStyle: 'short'
    });
}

function setAccessOpen(isOpen) {
    accessSection.hidden = !isOpen;
    accessToggle.setAttribute('aria-expanded', String(isOpen));
}

function displayValue(value) {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'boolean') return value ? 'Sí' : 'No';
    if (typeof value === 'object') return '';
    if (typeof value === 'number') return Number(value.toFixed(2)).toString();
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
        return Number(Number(value).toFixed(2)).toString();
    }
    return String(value);
}

function isOldValky(content) {
    return content?.formato === 'viejo_valky' && typeof content.texto === 'string';
}

function isTemplateRefutation(template) {
    return template?.content?.formato === 'refutacion_plantilla'
        && typeof template.content.plantilla_refutada_id === 'string'
        && typeof template.content.razon === 'string';
}

function getTemplateRefutationInfo(template) {
    const refutation = Array.isArray(template?.content)
        ? [...template.content].reverse().find(item => item?.formato === 'refutacion_plantilla')
        : template?.content?.refutacion_plantilla;
    if (!refutation
        || typeof refutation.plantilla_refutada_id !== 'string'
        || typeof refutation.razon !== 'string') return null;
    return refutation;
}

function getTemplateTitle(template) {
    const refutation = getTemplateRefutationInfo(template);
    return template.content?.titulo
        || template.content?.ficha_unidad?.informacion_general?.nombre_unidad
        || template.content?.informacion_general?.nombre
        || template.content?.informacion_general?.nombre_unidad
        || refutation?.titulo
        || template.content?.[0]?.Nombre
        || template.file_name;
}

function normalizeCountry(country) {
    return String(country || '').trim().toLocaleLowerCase('es');
}

function readLocalShameState() {
    const storedState = localStorage.getItem(shameStorageKey);
    if (!storedState) return { confirmed: new Set(), pending: new Map() };

    const parsedState = JSON.parse(storedState);
    if (Array.isArray(parsedState)
        && parsedState.every(templateId => typeof templateId === 'string')) {
        return { confirmed: new Set(parsedState), pending: new Map() };
    }
    const confirmedGroups = [
        parsedState?.confirmed || [],
        parsedState?.submitted || [],
        parsedState?.locallyConfirmed || []
    ];
    if (!parsedState
        || confirmedGroups.some(group => !Array.isArray(group)
            || group.some(templateId => typeof templateId !== 'string'))
        || !parsedState.pending
        || typeof parsedState.pending !== 'object'
        || Array.isArray(parsedState.pending)
        || Object.values(parsedState.pending).some(country => typeof country !== 'string')) {
        throw new Error('El registro local de plantillas marcadas tiene un formato inválido.');
    }
    return {
        confirmed: new Set(confirmedGroups.flat()),
        pending: new Map(Object.entries(parsedState.pending))
    };
}

function saveLocalShameState(pending, confirmed = locallyConfirmedShameTemplateIds) {
    localStorage.setItem(shameStorageKey, JSON.stringify({
        pending: Object.fromEntries(pending),
        locallyConfirmed: [...confirmed]
    }));
    locallyConfirmedShameTemplateIds = confirmed;
    pendingShameTemplateCountries = pending;
}

function isShameContent(content) {
    return normalizeCountry(content?.pais) === shameCountry;
}

function getModuleOriginLabel(module, country) {
    const origin = module?.pais_modulo || module?.country || module?.pais;
    if (typeof origin !== 'string' || !origin.trim()) return '';
    return normalizeCountry(origin) === normalizeCountry(country)
        ? 'Nacional'
        : `Extranjero · origen: ${origin.trim()}`;
}

function getTemplateCategory(template) {
    if (isOldValky(template.content)) return 'legacy';
    const fileName = String(template.file_name || '').toLocaleLowerCase('es');
    const selected = template.content?.modulos_seleccionados
        || template.content?.componentes_seleccionados
        || {};

    if (fileName.startsWith('buque-') || selected.casco) return 'naval';
    if (fileName.startsWith('avion-') || selected.fuselaje || selected.motores) return 'aircraft';
    if (fileName.startsWith('tanque-') || selected.chasis || selected.traccion) return 'tank';
    if (fileName.startsWith('division-') || template.content?.ficha_unidad) return 'infantry';
    return 'other';
}

function humanizeKey(key) {
    const labels = {
        hp: 'HP',
        atk: 'ATK',
        ataque: 'Ataque',
        defensa: 'Defensa',
        def: 'DEF',
        mov: 'MOV',
        sup: 'SUP',
        coste: 'Coste',
        costo: 'Coste',
        coste_de_produccion: 'Coste de producción',
        tipo_blindaje: 'Tipo de blindaje',
        estilo_blindaje: 'Tipo de blindaje',
        ataque_pl_total: 'Ataque (P/L)',
        dano_submarino: 'Daño submarino',
        defensa_pl_total: 'Defensa (P/L)',
        capacidad_peso_total: 'Capacidad de peso',
        capacidad_piezas_total: 'Capacidad de piezas',
        piezas_colocadas: 'Piezas',
        modulos_colocados: 'Módulos',
        valido: 'Diseño válido',
        valido_por_piezas: 'Capacidad válida',
        peso_total: 'Peso',
        maniobrabilidad: 'Maniobrabilidad',
        nivel_tech_tree: 'Nivel tecnológico',
        hp_a_regimiento: 'HP aportado',
        ataque_naval: 'Daño naval',
        ataque_tierra: 'Daño terrestre'
    };
    const normalized = key.toLocaleLowerCase('es').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    return labels[normalized] || normalized.replace(/_/g, ' ').replace(/^./, character => character.toLocaleUpperCase('es'));
}

function createStatsGrid(stats, limit = 8) {
    if (!stats || typeof stats !== 'object' || Array.isArray(stats)) return null;
    const entries = Object.entries(stats)
        .filter(([key]) => !['nombre', 'name', 'nombre_del_arma', 'id', 'id_arma'].includes(key.toLocaleLowerCase('es')))
        .map(([key, value]) => [key, displayValue(value)])
        .filter(([, value]) => value !== '')
        .slice(0, limit);
    if (!entries.length) return null;

    const grid = createElement('div', undefined, 'stats-grid');
    entries.forEach(([key, value]) => {
        const box = createElement('div', undefined, 'stat-box');
        box.append(createElement('label', humanizeKey(key)));
        box.append(createElement('span', value, 'stat-value'));
        grid.append(box);
    });
    return grid;
}

function calculateNavalDefenseTotal(selected) {
    let defenseP = 0;
    let defenseL = 0;

    ['propulsion', 'armamento', 'blindaje'].forEach(category => {
        if (!Array.isArray(selected?.[category])) return;
        selected[category].forEach(module => {
            if (typeof module?.defensa_p_l !== 'string') return;
            const quantity = Number(module.cantidad ?? 1);
            if (!Number.isFinite(quantity) || quantity <= 0) return;

            const matchP = module.defensa_p_l.match(/(\d+)\s*\(?P\)?/i);
            const matchL = module.defensa_p_l.match(/(\d+)\s*\(?L\)?/i);
            defenseP += (matchP ? Number(matchP[1]) : 0) * quantity;
            defenseL += (matchL ? Number(matchL[1]) : 0) * quantity;
        });
    });

    return defenseP || defenseL ? `${defenseP}(P) ${defenseL}(L)` : null;
}

function calculateNavalAttackTotal(selected) {
    let attackP = 0;
    let attackL = 0;

    ['propulsion', 'armamento', 'blindaje'].forEach(category => {
        if (!Array.isArray(selected?.[category])) return;
        selected[category].forEach(module => {
            if (typeof module?.ataque_p_l !== 'string'
                || /cargas?\s*(?:de\s*)?profundidad/i.test(module?.nombre || '')
                || module?.dano_submarino !== undefined) return;
            const quantity = Number(module.cantidad ?? 1);
            if (!Number.isFinite(quantity) || quantity <= 0) return;

            const matchP = module.ataque_p_l.match(/(\d+)\s*\(?P\)?/i);
            const matchL = module.ataque_p_l.match(/(\d+)\s*\(?L\)?/i);
            attackP += (matchP ? Number(matchP[1]) : 0) * quantity;
            attackL += (matchL ? Number(matchL[1]) : 0) * quantity;
        });
    });

    return attackP || attackL ? `${attackP}(P) ${attackL}(L)` : null;
}

function createModuleList(groups, country) {
    const entries = [];
    groups.forEach(([key, label, isSingle]) => {
        const modules = isSingle ? [key] : key;
        if (isSingle) {
            const module = key;
            if (module && typeof module === 'object') {
                entries.push({ module, label });
            }
            return;
        }
        if (!Array.isArray(modules)) return;
        modules.forEach(module => {
            if (!module || typeof module !== 'object' || Number(module.cantidad ?? 1) <= 0) return;
            entries.push({ module, label });
        });
    });

    if (!entries.length) return null;
    const list = createElement('ul');
    entries.forEach(({ module, label }) => {
        const item = createElement('li', undefined, 'modulo-item-compacto');
        const name = module.nombre || module.Nombre || module.nombre_del_arma || label;
        const esCargaProfundidad = /cargas?\s*(?:de\s*)?profundidad/i.test(name);
        const quantity = Number(module.cantidad);
        const prefix = quantity > 0 ? `x${quantity} ` : '';
        item.append(createElement('span', `${prefix}${name}`));
        const defense = module.defensa_p_l !== undefined
            ? `Defensa (P/L): ${module.defensa_p_l}`
            : module.defensa !== undefined
                ? `Defensa: ${module.defensa}`
                : '';
        const attacks = [
            module.ataque_p_l !== undefined && !(esCargaProfundidad && module.dano_submarino !== undefined)
                ? `${esCargaProfundidad ? 'Daño submarino (P/L)' : 'Ataque (P/L)'}: ${module.ataque_p_l}` : '',
            module.dano_submarino !== undefined ? `Daño submarino: ${displayValue(module.dano_submarino)}` : '',
            module.ataque_naval !== undefined ? `Daño naval: ${displayValue(module.ataque_naval)}` : '',
            module.ataque_tierra !== undefined ? `Daño terrestre: ${displayValue(module.ataque_tierra)}` : '',
            module.ataque !== undefined && !(esCargaProfundidad && module.dano_submarino !== undefined)
                ? `${esCargaProfundidad ? 'Daño submarino' : 'Ataque'}: ${displayValue(module.ataque)}` : ''
        ];
        const origin = getModuleOriginLabel(module, country);
        item.append(createElement('small', [label, ...attacks, defense, origin].filter(Boolean).join(' · ')));
        list.append(item);
    });
    return list;
}

function createDivisionLists(unidad, country) {
    const sections = [];
    const lists = [
        ['regimientos_principales', 'Regimientos principales'],
        ['batallones_apoyo', 'Batallones de apoyo']
    ];
    lists.forEach(([key, title]) => {
        const entries = unidad[key];
        if (!Array.isArray(entries) || !entries.length) return;
        const section = createElement('section', undefined, 'seccion');
        section.append(createElement('h4', title));
        const list = createElement('ul');
        const groups = new Map();
        entries.forEach((entry, index) => {
            const weapon = key === 'regimientos_principales'
                ? entry.arma_equipada
                : entry.arma_o_equipo_asignado;
            const vehicle = entry.vehiculo;
            const type = entry.tipo_regimiento || entry.tipo_apoyo || `${title.slice(0, -1)} ${index + 1}`;
            const weaponKey = weapon
                ? weapon.id_arma || weapon.id || [
                    weapon.nombre || weapon.nombre_del_arma,
                    weapon.nivel_tech_tree,
                    weapon.ataque,
                    weapon.defensa
                ].join('|')
                : '';
            const vehicleKey = vehicle?.plantilla_id || vehicle?.nombre || '';
            const identity = key === 'regimientos_principales'
                ? weaponKey || vehicleKey
                    ? JSON.stringify([weaponKey, vehicleKey])
                    : JSON.stringify([type])
                : JSON.stringify([type, weaponKey]);
            if (!groups.has(identity)) groups.set(identity, []);
            groups.get(identity).push({ entry, index, type, weapon, vehicle });
        });

        groups.forEach(group => {
            const { entry, type, weapon } = group[0];
            const item = createElement('li', undefined, 'modulo-item-compacto');
            const titleText = key === 'regimientos_principales' && weapon
                ? weapon.nombre || weapon.nombre_del_arma || 'Arma'
                : type;
            item.append(createElement('span', `${titleText}${group.length > 1 ? ` x${group.length}` : ''}`));
            const details = [];
            const types = new Map();
            group.forEach(({ type: groupType }) => types.set(groupType, (types.get(groupType) || 0) + 1));
            if (key === 'regimientos_principales') {
                details.push(`Regimientos: ${[...types].map(([name, count]) => `${name}${count > 1 ? ` x${count}` : ''}`).join(', ')}`);
            } else {
                const slots = group.map(({ entry: groupEntry, index }) => groupEntry.slot || index + 1);
                details.push(`Slots ${slots.join(', ')}`);
            }
            if (weapon) {
                const weaponOrigin = getModuleOriginLabel(weapon, country);
                if (key !== 'regimientos_principales') {
                    details.push(`${weapon.nombre || weapon.nombre_del_arma || 'Arma'}${group.length > 1 ? ` x${group.length}` : ''}`);
                }
                if (weapon.ataque !== undefined) details.push(`ATK ${weapon.ataque}`);
                if (weaponOrigin) details.push(weaponOrigin);
            }
            const vehicle = group[0].vehicle;
            if (vehicle) {
                const vehicleOrigin = getModuleOriginLabel(vehicle, country);
                details.push([
                    `${vehicle.nombre || 'Vehículo'}${group.length > 1 ? ` x${group.length}` : ''}`,
                    vehicleOrigin
                ].filter(Boolean).join(' · '));
            }
            item.append(createElement('small', details.join(' · ')));
            list.append(item);
        });
        section.append(list);
        sections.push(section);
    });
    return sections;
}

function createDivisionNST(content, unidad) {
    const storedNST = content?.NST || {};
    const regimientos = unidad?.regimientos_principales || [];
    const apoyos = unidad?.batallones_apoyo || [];
    const armas = Array.isArray(storedNST.armas)
        ? storedNST.armas
        : regimientos.flatMap((regimiento, index) => {
            const arma = regimiento.arma_equipada;
            const nivel = Number(
                arma?.nivel_tech_tree
                ?? arma?.nivel_tech
                ?? arma?.seccion_2_estadisticas_primarias?.nivel_tech_tree
            );
            if (!Number.isFinite(nivel) || nivel <= 0) return [];
            return [{
                arma: arma.nombre || arma.nombre_del_arma || 'Arma de infantería',
                nivel_tecnologico: nivel,
                companias_afectadas: [`Regimiento ${regimiento.slot || index + 1} (${regimiento.tipo_regimiento || 'Infantería'})`]
            }];
        });
    const nivelesApoyos = Array.isArray(storedNST.apoyos)
        ? storedNST.apoyos
        : apoyos.flatMap((apoyo, index) => {
            const nivel = Number(apoyo.nivel_tecnologico);
            if (!Number.isFinite(nivel) || nivel <= 0) return [];
            const compania = apoyo.tipo_apoyo || `Apoyo ${index + 1}`;
            const tecnologia = /hospital|medicina/i.test(compania)
                ? 'Medicina moderna'
                : 'Ingeniería';
            return [{
                compania_afectada: `Apoyo ${apoyo.slot || index + 1} (${compania})`,
                tecnologia,
                nivel_tecnologico: nivel
            }];
        });

    const armasAgrupadas = new Map();
    armas.forEach(entry => {
        const key = JSON.stringify([entry.arma, entry.nivel_tecnologico]);
        if (!armasAgrupadas.has(key)) {
            armasAgrupadas.set(key, {
                ...entry,
                companias_afectadas: [...(entry.companias_afectadas || [])]
            });
        } else {
            armasAgrupadas.get(key).companias_afectadas.push(...(entry.companias_afectadas || []));
        }
    });

    const apoyosAgrupados = new Map();
    nivelesApoyos.forEach(entry => {
        const tipoCompania = entry.compania_afectada?.match(/\((.+)\)$/)?.[1] || entry.compania_afectada;
        const key = JSON.stringify([entry.tecnologia, entry.nivel_tecnologico, tipoCompania]);
        if (!apoyosAgrupados.has(key)) {
            apoyosAgrupados.set(key, {
                ...entry,
                companias_afectadas: entry.compania_afectada ? [entry.compania_afectada] : []
            });
        } else if (entry.compania_afectada) {
            apoyosAgrupados.get(key).companias_afectadas.push(entry.compania_afectada);
        }
    });

    if (!armasAgrupadas.size && !apoyosAgrupados.size) return null;
    const section = createElement('section', undefined, 'seccion');
    section.append(createElement('h4', 'NST · Nivel Superior Tecnológico'));
    const list = createElement('ul');
    armasAgrupadas.forEach(entry => {
        const item = createElement('li', undefined, 'modulo-item-compacto');
        const cantidad = entry.companias_afectadas.length;
        item.append(createElement('span', `${entry.arma || 'Arma de infantería'}${cantidad > 1 ? ` x${cantidad}` : ''} · Nivel ${entry.nivel_tecnologico}`));
        if (Array.isArray(entry.companias_afectadas) && entry.companias_afectadas.length) {
            item.append(createElement('small', `Compañías afectadas: ${entry.companias_afectadas.join(', ')}`));
        }
        list.append(item);
    });
    apoyosAgrupados.forEach(entry => {
        const item = createElement('li', undefined, 'modulo-item-compacto');
        item.append(createElement('span', `${entry.tecnologia || 'Tecnología'}${entry.companias_afectadas.length > 1 ? ` x${entry.companias_afectadas.length}` : ''} · Nivel ${entry.nivel_tecnologico}`));
        if (entry.companias_afectadas.length) {
            item.append(createElement('small', `Compañías afectadas: ${entry.companias_afectadas.join(', ')}`));
        }
        list.append(item);
    });
    section.append(list);
    return section;
}

function createTemplatePreview(content, country) {
    const preview = createElement('div', undefined, 'ficha-compacta active');
    if (isOldValky(content)) {
        preview.append(createElement('pre', content.texto, 'legacy-valky-text'));
        return preview;
    }

    const info = content?.informacion_general || {};
    const division = content?.ficha_unidad;
    const stats = division ? content.estadisticas_acumuladas : content?.estadisticas;
    const selected = content?.componentes_seleccionados || content?.modulos_seleccionados;
    const heading = division
        ? info.nombre_unidad || content.titulo
        : info.nombre || content?.titulo || (Array.isArray(content) ? content[0]?.Nombre : '');
    const type = division
        ? info.tipo_unidad
        : info.tipo || content?.tipo || content?.tipo_ficha;

    if (heading) preview.append(createElement('h3', heading));
    const metadata = [type, info.anio || info.fecha || content?.fecha].filter(Boolean).join(' · ');
    if (metadata) preview.append(createElement('p', metadata, 'inicio-descripcion'));

    let previewStats = stats && typeof stats === 'object' && !Array.isArray(stats) ? { ...stats } : stats;
    if (!division && selected && (!previewStats || typeof previewStats !== 'object' || Array.isArray(previewStats))) {
        previewStats = {};
    }
    if (previewStats && selected && !previewStats.defensa_pl_total) {
        previewStats.defensa_pl_total = calculateNavalDefenseTotal(selected);
    }
    if (previewStats && selected && !previewStats.ataque_pl_total) {
        previewStats.ataque_pl_total = calculateNavalAttackTotal(selected);
    }
    const tankChassis = selected?.chasis;
    const isTankPublication = Boolean(
        tankChassis
        || previewStats?.estilo_blindaje
        || previewStats?.tipo_blindaje
    );
    if (isTankPublication) {
        const armorType = previewStats?.estilo_blindaje
            || previewStats?.tipo_blindaje
            || tankChassis?.tipo_blindaje
            || '';
        if (armorType) {
            previewStats = Object.fromEntries(
                Object.entries(previewStats || {}).flatMap(([key, value]) => {
                    if (key === 'valido') {
                        return [['estilo_blindaje', armorType]];
                    }
                    if (key === 'estilo_blindaje' || key === 'tipo_blindaje') {
                        return [];
                    }
                    return [[key, value]];
                })
            );
            if (!Object.prototype.hasOwnProperty.call(previewStats, 'estilo_blindaje')) {
                previewStats.estilo_blindaje = armorType;
            }
        }
    }
    const statsGrid = createStatsGrid(previewStats || (Array.isArray(content) ? content[0] : null));
    if (statsGrid) preview.append(statsGrid);

    if (division) {
        createDivisionLists(division, country).forEach(section => preview.append(section));
        const nstSection = createDivisionNST(content, division);
        if (nstSection) preview.append(nstSection);
        const abilities = stats?.habilidades_especiales;
        if (Array.isArray(abilities) && abilities.length) {
            const section = createElement('section', undefined, 'seccion');
            section.append(createElement('h4', 'Habilidades especiales'));
            const list = createElement('ul');
            abilities.forEach(ability => list.append(createElement('li', ability)));
            section.append(list);
            preview.append(section);
        }
    } else {
        if (selected && typeof selected === 'object') {
            const groups = [];
            const categoryLabels = {
                fuselaje: 'Fuselaje',
                casco: 'Casco',
                chasis: 'Chasis',
                motores: 'Motores',
                propulsion: 'Propulsión',
                motor: 'Motor',
                armamento: 'Armamento',
                bombas: 'Bombas',
                torpedos: 'Torpedos',
                alas: 'Alas',
                traccion: 'Tracción',
                comunicacion: 'Comunicación',
                blindaje: 'Blindaje'
            };
            Object.entries(selected).forEach(([key, value]) => {
                const label = categoryLabels[key] || humanizeKey(key);
                if (Array.isArray(value)) groups.push([value, label, false]);
                else if (value && typeof value === 'object') groups.push([value, label, true]);
            });
            const moduleList = createModuleList(groups, country);
            if (moduleList) {
                const section = createElement('section', undefined, 'seccion');
                section.append(createElement('h4', 'Componentes instalados'));
                section.append(moduleList);
                preview.append(section);
            }
        }

        if (Array.isArray(content)) {
            const list = createElement('ul');
            content.filter(entry => entry?.formato !== 'refutacion_plantilla').forEach(entry => {
                const name = entry?.Nombre || entry?.nombre || entry?.nombre_del_arma;
                if (name) list.append(createElement('li', name, 'modulo-item-compacto'));
            });
            if (list.childElementCount) {
                const section = createElement('section', undefined, 'seccion');
                section.append(createElement('h4', 'Elementos'));
                section.append(list);
                preview.append(section);
            }
        }
    }

    if (content?.descripcion) {
        preview.append(createElement('p', content.descripcion, 'inicio-descripcion'));
    }

    return preview;
}

function addTemplateComments(container, templateId) {
    const comments = commentsByTemplate.get(templateId) || [];
    if (!comments.length) return;

    const details = document.createElement('details');
    details.className = 'plantilla-comentarios';
    details.append(createElement('summary', `Comentarios de moderación (${comments.length})`));
    const list = createElement('ul');
    comments.forEach(comment => {
        const item = createElement('li');
        item.append(createElement('strong', `${comment.json_path}: `));
        item.append(document.createTextNode(comment.comment));
        list.append(item);
    });
    details.append(list);
    container.append(details);
}

function addTemplateRefutations(container, templateId) {
    const refutations = refutationsByTemplate.get(templateId) || [];
    if (!refutations.length) return;

    const details = document.createElement('details');
    details.className = 'plantilla-comentarios';
    details.append(createElement('summary', `Razones de refutación (${refutations.length})`));
    const list = createElement('ul');
    refutations.forEach(refutation => {
        const item = createElement('li');
        item.append(document.createTextNode(refutation.reason));
        list.append(item);
    });
    details.append(list);
    container.append(details);
}

function createTemplateCard(template) {
    const card = createElement('details', undefined, 'opcion-modulo');
    const summary = document.createElement('summary');
    const contentTitle = isOldValky(template.content)
        ? `El viejo Valky · ${template.content.destino === 'modulo' ? 'Módulo antiguo' : 'Plantilla antigua'}`
        : getTemplateTitle(template);
    summary.append(createElement('strong', contentTitle));
    summary.append(document.createTextNode(' · '));
    if (moderatorKey) {
        summary.append(createCountryMenuButton(template.country, () => {
            economyMenu.show(template.country, Boolean(moderatorKey), template.content)
                .catch(error => showStatus(listStatus, `No se pudo cargar la guía económica: ${error.message}`, true));
        }));
    } else {
        summary.append(document.createTextNode(template.country));
    }
    summary.append(document.createTextNode(` · ${formatDate(template.created_at)} · `));
    const statuses = {
        pending: 'Pendiente',
        approved: 'Aprobada',
        rejected: 'Desaprobada'
    };
    summary.append(createElement(
        'span',
        statuses[template.status] || 'Estado desconocido',
        `inicio-estado inicio-estado-${template.status || 'desconocido'}`
    ));
    const templateComments = commentsByTemplate.get(template.id) || [];
    const reviewPreview = template.review_comment || templateComments[0]?.comment;
    if (reviewPreview) {
        const preview = reviewPreview.length > 120
            ? `${reviewPreview.slice(0, 117)}...`
            : reviewPreview;
        summary.append(document.createTextNode(` · Comentario: ${preview}`));
    }
    card.append(summary);

    const content = document.createElement('div');
    content.className = 'plantilla-contenido';
    content.append(createTemplatePreview(template.content, template.country));
    const shameButton = createElement('button', 'Borrar', 'btn btn-secondary');
    shameButton.type = 'button';
    shameButton.disabled = normalizeCountry(template.country) === shameCountry
        || isShameContent(template.content)
        || locallyConfirmedShameTemplateIds.has(template.id)
        || pendingShameTemplateCountries.has(template.id);
    shameButton.addEventListener('click', () => {
        if (shameButton.disabled) return;
        try {
            const pending = new Map(pendingShameTemplateCountries);
            pending.set(template.id, template.country);
            saveLocalShameState(pending, new Set(locallyConfirmedShameTemplateIds));
            template.country = shameCountry;
            renderCountryOptions();
            renderTemplates();
            showStatus(listStatus, 'Plantilla movida a la sección para confirmación local.');
        } catch (error) {
            showStatus(listStatus, `No se pudo mover la plantilla localmente: ${error.message}`, true);
        }
    });
    content.append(shameButton);
    if (pendingShameTemplateCountries.has(template.id) && !isShameContent(template.content)) {
        if (moderatorKey) {
            const shameActions = createElement('div', undefined, 'acciones');
            const confirmButton = createElement('button', 'Confirmar', 'btn btn-primary');
            confirmButton.type = 'button';
            confirmButton.addEventListener('click', async () => {
                confirmButton.disabled = true;
                let savedToDatabase = false;
                try {
                    const updatedContent = { pais: shameCountry };
                    const pending = new Map(pendingShameTemplateCountries);
                    pending.delete(template.id);
                    if (template.status === 'pending') {
                        const { error } = await supabase.rpc('update_pending_template_content', {
                            p_template_id: template.id,
                            p_content: updatedContent,
                            p_moderator_key: moderatorKey
                        });
                        if (error) throw error;
                        savedToDatabase = true;
                        saveLocalShameState(pending, new Set(locallyConfirmedShameTemplateIds));
                        template.content = updatedContent;
                        template.country = shameCountry;
                        renderTemplates();
                        showStatus(listStatus, 'JSON reemplazado por { "pais": "verguesa" } en la base de datos.');
                    } else {
                        const confirmed = new Set(locallyConfirmedShameTemplateIds);
                        confirmed.add(template.id);
                        saveLocalShameState(pending, confirmed);
                        template.content = updatedContent;
                        template.country = shameCountry;
                        renderTemplates();
                        showStatus(listStatus, 'JSON cambiado solo en este navegador; no se creó otra plantilla ni se modificó la base de datos.');
                    }
                } catch (error) {
                    if (savedToDatabase) {
                        pendingShameTemplateCountries.delete(template.id);
                        template.content = { pais: shameCountry };
                        template.country = shameCountry;
                        renderTemplates();
                    }
                    showStatus(
                        listStatus,
                        savedToDatabase
                            ? `El JSON se guardó en la base de datos, pero no se pudo actualizar el estado local: ${error.message}`
                            : `No se pudo confirmar el cambio: ${error.message}`,
                        true
                    );
                } finally {
                    confirmButton.disabled = false;
                }
            });
            const cancelButton = createElement('button', 'Cancelar', 'btn btn-secondary');
            cancelButton.type = 'button';
            cancelButton.addEventListener('click', () => {
                try {
                    const pending = new Map(pendingShameTemplateCountries);
                    const originalCountry = pending.get(template.id);
                    pending.delete(template.id);
                    saveLocalShameState(pending, new Set(locallyConfirmedShameTemplateIds));
                    template.country = originalCountry;
                    renderCountryOptions();
                    renderTemplates();
                    showStatus(listStatus, 'Cambio cancelado; se recuperó el país original.');
                } catch (error) {
                    showStatus(listStatus, `No se pudo cancelar el cambio local: ${error.message}`, true);
                }
            });
            shameActions.append(confirmButton, cancelButton);
            content.append(shameActions);
        } else {
            content.append(createElement(
                'p',
                'Pendiente de confirmación. Inicia sesión como moderador para confirmar o cancelar.',
                'inicio-descripcion'
            ));
        }
    } else if (locallyConfirmedShameTemplateIds.has(template.id)) {
        content.append(createElement(
            'p',
            'Cambio de JSON guardado localmente en este navegador.',
            'inicio-descripcion'
        ));
    } else if (isShameContent(template.content)) {
        content.append(createElement('p', 'JSON confirmado en la base de datos.', 'inicio-descripcion'));
    }
    const refutationInfo = getTemplateRefutationInfo(template);
    if (refutationInfo) {
        const reason = createElement('p', undefined, 'inicio-descripcion');
        reason.append(createElement('strong', 'Razón de refutación: '));
        reason.append(document.createTextNode(refutationInfo.razon));
        content.append(reason);
    }
    const updatePages = {
        naval: 'buques.html',
        aircraft: 'avion.html',
        tank: 'tanque.html',
        infantry: 'divisiones.html'
    };
    const updatePage = updatePages[getTemplateCategory(template)];
    if ((template.status === 'approved' || template.status === 'rejected')
        && updatePage && !isOldValky(template.content)) {
        const isCorrection = template.status === 'rejected';
        const updateButton = createElement('button', isCorrection ? 'Editar' : 'Actualizar', 'btn btn-secondary');
        updateButton.type = 'button';
        updateButton.addEventListener('click', () => {
            try {
                sessionStorage.setItem('plantilla-comunitaria-actualizacion', JSON.stringify({
                    id: template.id,
                    country: template.country,
                    originalTitle: contentTitle.replace(/(?: · Actualización| · Refutación| corregida)$/i, ''),
                    content: template.content,
                    mode: isCorrection ? 'correction' : 'update'
                }));
                window.location.assign(`${updatePage}?actualizar=${encodeURIComponent(template.id)}`);
            } catch (error) {
                showStatus(listStatus, `No se pudo preparar la plantilla para actualizar: ${error.message}`, true);
            }
        });
        content.append(updateButton);
    }
    if (template.status === 'rejected') {
        const refutationForm = document.createElement('form');
        refutationForm.className = 'formulario';
        const reasonField = createElement('div', undefined, 'campo');
        const reasonId = `razon-refutacion-${template.id}`;
        const reasonLabel = createElement('label', 'Razón para refutar el rechazo');
        reasonLabel.htmlFor = reasonId;
        const reasonInput = document.createElement('textarea');
        reasonInput.id = reasonId;
        reasonInput.name = 'reason';
        reasonInput.rows = 3;
        reasonInput.maxLength = 5000;
        reasonInput.required = true;
        reasonInput.placeholder = 'Explica por qué consideras que esta plantilla no debió ser rechazada.';
        reasonField.append(reasonLabel, reasonInput);
        const refuteButton = createElement('button', 'Enviar refutación', 'btn btn-secondary');
        refuteButton.type = 'submit';
        const refutationStatus = createElement('p', undefined, 'comprobante-modulos');
        refutationStatus.setAttribute('role', 'status');
        refutationStatus.hidden = true;
        refutationForm.append(reasonField, refuteButton, refutationStatus);
        refutationForm.addEventListener('submit', async event => {
            event.preventDefault();
            if (!refutationForm.reportValidity()) return;
            const reason = reasonInput.value.trim();
            if (!reason) {
                reasonInput.setCustomValidity('Escribe la razón de la refutación.');
                reasonInput.reportValidity();
                reasonInput.setCustomValidity('');
                return;
            }

            refuteButton.disabled = true;
            showStatus(refutationStatus, 'Enviando refutación...');
            let submitted = false;
            try {
                const refutationTitle = `${getTemplateTitle(template).replace(/ · Refutación$/i, '')} · Refutación`;
                const refutation = {
                    formato: 'refutacion_plantilla',
                    plantilla_refutada_id: template.id,
                    razon: reason,
                    titulo: refutationTitle
                };
                const content = JSON.parse(JSON.stringify(template.content));
                if (Array.isArray(content)) content.push(refutation);
                else {
                    content.titulo = refutationTitle;
                    content.refutacion_plantilla = refutation;
                }
                if (content.informacion_general) content.informacion_general.nombre = refutationTitle;
                if (content.ficha_unidad?.informacion_general) {
                    content.ficha_unidad.informacion_general.nombre_unidad = refutationTitle;
                }
                const { error } = await supabase.from('templates').insert({
                    country: template.country,
                    file_name: template.file_name,
                    content
                });
                if (error) throw error;
                submitted = true;
                refutationForm.reset();
                if (!await refreshTemplates()) throw new Error('no se pudo actualizar la lista.');
                showStatus(listStatus, 'La plantilla y la razón de refutación fueron enviadas a revisión pendiente.');
            } catch (error) {
                showStatus(
                    submitted ? listStatus : refutationStatus,
                    submitted
                        ? `La razón de refutación se envió, pero ${error.message}`
                        : `No se pudo enviar la refutación: ${error.message}`,
                    true
                );
            } finally {
                refuteButton.disabled = false;
            }
        });
        content.append(refutationForm);
    }
    if (template.review_comment) {
        const review = createElement('p', undefined, 'inicio-descripcion');
        review.append(createElement('strong', 'Comentario del moderador: '));
        review.append(document.createTextNode(template.review_comment));
        content.append(review);
    }

    addTemplateComments(content, template.id);
    addTemplateRefutations(content, template.id);

    if (template.status === 'pending' && moderatorKey) {
        content.append(createModeratorTools(template));
    }

    card.append(content);
    return card;
}

function getMetadataTemplateCategory(template) {
    const fileName = String(template.file_name || '').toLocaleLowerCase('es');
    const prefixCategory = Object.entries(categoryFilePrefixes)
        .find(([, prefix]) => fileName.startsWith(prefix))?.[0];
    return prefixCategory || 'other';
}

async function fetchPagedRows(createQuery) {
    const loadedRows = [];
    const batchSize = 500;
    let offset = 0;
    while (true) {
        const { data, error } = await createQuery().range(offset, offset + batchSize - 1);
        if (error) throw error;
        loadedRows.push(...data);
        if (data.length < batchSize) return loadedRows;
        offset += batchSize;
    }
}

function renderLoadedShameTemplates() {
    const selectedCountry = countryFilter.value;
    const selectedStatus = statusFilter.value;
    const shamedTemplates = templates.filter(template =>
        normalizeCountry(template.country) === shameCountry
        && (!selectedCountry || normalizeCountry(template.country) === normalizeCountry(selectedCountry))
        && (!selectedStatus || template.status === selectedStatus)
        && (moderatorKey || template.status !== 'approved'
            || !isOldValky(template.content) || template.content.destino !== 'modulo')
    );

    shameList.replaceChildren();
    if (shamedTemplates.length) {
        shamedTemplates.forEach(template => shameList.append(createTemplateCard(template)));
    } else {
        shameList.append(createElement(
            'p',
            templates.length
                ? 'No hay plantillas de vergüenza entre los países cargados.'
                : 'Abre el menú de un país para cargar sus plantillas.'
        ));
    }
}

function renderCountryTemplates(category, country, container) {
    if (!container) return;
    container.replaceChildren();
    if (moderatorKey) {
        const actions = createElement('div', undefined, 'acciones');
        actions.append(createCountryMenuButton(country, () => {
            economyMenu.show(country, Boolean(moderatorKey))
                .catch(error => showStatus(listStatus, `No se pudo cargar la guía económica: ${error.message}`, true));
        }));
        container.append(actions);
    }

    const selectedStatus = statusFilter.value;
    const countryTemplates = (countryTemplateCache.get(country) || []).filter(template =>
        getTemplateCategory(template) === category
        && normalizeCountry(template.country) !== shameCountry
        && (!selectedStatus || template.status === selectedStatus)
        && (moderatorKey || template.status !== 'approved'
            || !isOldValky(template.content) || template.content.destino !== 'modulo')
    );
    if (!countryTemplates.length) {
        container.append(createElement('p', 'No hay plantillas para los filtros seleccionados.'));
        return;
    }

    const firstPendingTemplateId = moderatorKey
        ? countryTemplates.find(template => template.status === 'pending')?.id
        : undefined;
    const cards = createElement('div', undefined, 'opciones-modulo');
    countryTemplates.forEach(template => {
        const card = createTemplateCard(template);
        card.open = Boolean(firstPendingTemplateId && template.id === firstPendingTemplateId);
        cards.append(card);
    });
    container.append(cards);
}

function renderCategoryCountryMenus(category, countriesToOpen = new Set()) {
    const list = templateLists[category];
    const openCountries = new Set([
        ...[...list.querySelectorAll('details[data-country]')]
            .filter(menu => menu.open)
            .map(menu => menu.dataset.country),
        ...countriesToOpen
    ]);
    list.replaceChildren();

    const selectedCountry = countryFilter.value;
    const selectedStatus = statusFilter.value;
    const countries = new Map();
    (categoryMetadata.get(category) || [])
        .filter(entry => !selectedStatus || entry.status === selectedStatus)
        .filter(entry => !selectedCountry
            || normalizeCountry(entry.country) === normalizeCountry(selectedCountry))
        .forEach(entry => {
            if (!countries.has(entry.country)) countries.set(entry.country, entry.country);
        });

    const sortedCountries = [...countries.values()].sort((left, right) => left.localeCompare(right, 'es'));
    if (!sortedCountries.length) {
        list.append(createElement('p', 'No hay países para los filtros seleccionados.'));
        return;
    }

    sortedCountries.forEach(country => {
        const countryMenu = createElement('details', undefined, 'publicaciones-pais');
        countryMenu.dataset.country = country;
        const summary = createElement('summary', country);
        const countryContent = createElement('div');
        countryMenu.append(summary, countryContent);
        countryMenu.addEventListener('toggle', () => {
            if (countryMenu.open) loadCountryTemplates(category, country, countryContent);
        });
        countryMenu.open = openCountries.has(country);
        list.append(countryMenu);
        if (countryMenu.open) loadCountryTemplates(category, country, countryContent);
    });
}

async function loadCategoryMetadata(category, countriesToOpen = new Set(), version = dataLoadVersion) {
    if (categoryMetadata.has(category)) return true;
    let request = categoryMetadataRequests.get(category);
    if (!request) {
        const prefix = categoryFilePrefixes[category];
        request = fetchPagedRows(() => {
            let query = supabase.from('templates').select('id, country, file_name, status');
            if (prefix) query = query.like('file_name', `${prefix}%`);
            return query.order('country', { ascending: true }).order('id', { ascending: true });
        });
        categoryMetadataRequests.set(category, request);
    }

    templateLists[category].replaceChildren(createElement('p', 'Cargando países...'));
    try {
        const rows = await request;
        if (version !== dataLoadVersion) return false;
        const entries = rows
            .filter(row => row.country && getMetadataTemplateCategory(row) === category)
            .map(row => ({ country: row.country, status: row.status }));
        categoryMetadata.set(category, entries);
        renderCountryOptions();
        renderCategoryCountryMenus(category, countriesToOpen);
        return true;
    } catch (error) {
        if (version === dataLoadVersion) {
            templateLists[category].replaceChildren(
                createElement('p', `No se pudieron cargar los países: ${error.message}`)
            );
            showStatus(listStatus, `No se pudieron cargar los países: ${error.message}`, true);
        }
        return false;
    } finally {
        if (categoryMetadataRequests.get(category) === request) {
            categoryMetadataRequests.delete(category);
        }
    }
}

async function fetchCountryTemplateData(country) {
    const rows = await fetchPagedRows(() => supabase
        .from('templates')
        .select('id, country, file_name, content, status, created_at, review_comment')
        .eq('country', country)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true }));
    const countryRefutations = new Map();
    rows.filter(isTemplateRefutation).forEach(refutation => {
        const templateId = refutation.content.plantilla_refutada_id;
        const refutations = countryRefutations.get(templateId) || [];
        refutations.push({ reason: refutation.content.razon });
        countryRefutations.set(templateId, refutations);
    });
    const supersededTemplateIds = new Set(rows
        .map(getTemplateRefutationInfo)
        .filter(Boolean)
        .map(refutation => refutation.plantilla_refutada_id));
    const countryTemplates = rows
        .filter(template => !isTemplateRefutation(template)
            && !(template.status === 'rejected' && supersededTemplateIds.has(template.id)));
    countryTemplates.forEach(template => {
        if (isShameContent(template.content)) {
            pendingShameTemplateCountries.delete(template.id);
            template.country = shameCountry;
        } else if (locallyConfirmedShameTemplateIds.has(template.id)) {
            template.content = { pais: shameCountry };
            template.country = shameCountry;
        } else if (pendingShameTemplateCountries.has(template.id)) {
            template.country = shameCountry;
        }
    });

    const countryComments = new Map();
    const templateIds = countryTemplates.map(template => template.id);
    if (templateIds.length) {
        const { data, error } = await supabase
            .from('template_comments')
            .select('template_id, json_path, comment')
            .in('template_id', templateIds)
            .order('created_at', { ascending: true });
        if (error) throw error;
        data.forEach(comment => {
            const comments = countryComments.get(comment.template_id) || [];
            comments.push(comment);
            countryComments.set(comment.template_id, comments);
        });
    }
    return { templates: countryTemplates, comments: countryComments, refutations: countryRefutations };
}

async function loadCountryTemplates(category, country, container, version = dataLoadVersion) {
    if (countryTemplateCache.has(country)) {
        renderCountryTemplates(category, country, container);
        return true;
    }

    let request = countryTemplateRequests.get(country);
    if (!request) {
        request = fetchCountryTemplateData(country);
        countryTemplateRequests.set(country, request);
    }
    if (container) container.replaceChildren(createElement('p', 'Cargando plantillas de este país...'));
    try {
        const countryData = await request;
        if (version !== dataLoadVersion) return false;
        countryTemplateCache.set(country, countryData.templates);
        const templatesById = new Map(templates.map(template => [template.id, template]));
        countryData.templates.forEach(template => templatesById.set(template.id, template));
        templates = [...templatesById.values()];
        countryData.comments.forEach((comments, id) => commentsByTemplate.set(id, comments));
        countryData.refutations.forEach((refutations, id) => refutationsByTemplate.set(id, refutations));
        renderCountryOptions();
        renderCountryTemplates(category, country, container);
        renderLoadedShameTemplates();
        return true;
    } catch (error) {
        if (version === dataLoadVersion) {
            if (container) {
                container.replaceChildren(createElement('p', `No se pudieron cargar las plantillas: ${error.message}`));
            }
            showStatus(listStatus, `No se pudieron cargar las plantillas de ${country}: ${error.message}`, true);
        }
        return false;
    } finally {
        if (countryTemplateRequests.get(country) === request) {
            countryTemplateRequests.delete(country);
        }
    }
}

function renderCountryOptions() {
    const selectedCountry = countryFilter.value;
    const countriesByKey = new Map();
    categoryMetadata.forEach(entries => {
        entries.forEach(({ country }) => {
            const key = normalizeCountry(country);
            if (key && !countriesByKey.has(key)) countriesByKey.set(key, country);
        });
    });
    templates.forEach(template => {
        const country = String(template.country || '').trim();
        const key = normalizeCountry(country);
        if (key && !countriesByKey.has(key)) countriesByKey.set(key, country);
    });
    const countries = [...countriesByKey.values()]
        .sort((left, right) => left.localeCompare(right, 'es'));

    countryFilter.replaceChildren(new Option('Todos los países', ''));
    countries.forEach(country => countryFilter.add(new Option(country, country)));
    const selectedCountryOption = countries.find(
        country => normalizeCountry(country) === normalizeCountry(selectedCountry)
    );
    if (selectedCountryOption) countryFilter.value = selectedCountryOption;
}

function renderTemplates() {
    categoryMetadata.forEach((_, category) => {
        renderCategoryCountryMenus(category);
    });
    renderLoadedShameTemplates();
}

async function refreshTemplates() {
    const selectedCountry = countryFilter.value;
    try {
        const localShameState = readLocalShameState();
        locallyConfirmedShameTemplateIds = localShameState.confirmed;
        pendingShameTemplateCountries = localShameState.pending;
    } catch (error) {
        showStatus(listStatus, `No se pudieron leer los cambios locales: ${error.message}`, true);
        return false;
    }

    const openCategories = Object.entries(templateCategoryMenus)
        .filter(([, menu]) => menu.open)
        .map(([category, menu]) => ({
            category,
            countries: new Set([...templateLists[category].querySelectorAll('details[data-country]')]
                .filter(countryMenu => countryMenu.open)
                .map(countryMenu => countryMenu.dataset.country))
        }));
    dataLoadVersion += 1;
    const version = dataLoadVersion;
    templates = [];
    commentsByTemplate = new Map();
    refutationsByTemplate = new Map();
    categoryMetadata = new Map();
    countryTemplateCache = new Map();
    categoryMetadataRequests = new Map();
    countryTemplateRequests = new Map();
    Object.values(templateLists).forEach(list => list.replaceChildren());
    renderCountryOptions();
    renderLoadedShameTemplates();

    if (!openCategories.length) {
        showStatus(listStatus, 'Caché vaciada; abre una categoría y luego un país para cargar sus plantillas.');
        return true;
    }
    const refreshResults = await Promise.all(openCategories.map(async ({ category, countries }) => {
        const loaded = await loadCategoryMetadata(category, countries, version);
        if (!loaded) return false;
        const countryResults = await Promise.all([...countries].map(country => {
            const menu = [...templateLists[category].querySelectorAll('details[data-country]')]
                .find(countryMenu => countryMenu.dataset.country === country);
            return menu
                ? loadCountryTemplates(category, country, menu.lastElementChild, version)
                : Promise.resolve(true);
        }));
        return countryResults.every(Boolean);
    }));
    if (refreshResults.some(result => !result)) return false;
    const restoredCountry = [...countryFilter.options].find(
        option => normalizeCountry(option.value) === normalizeCountry(selectedCountry)
    );
    if (restoredCountry) countryFilter.value = restoredCountry.value;
    renderTemplates();
    showStatus(listStatus, 'Se actualizaron los países y las plantillas de los menús abiertos.');
    return true;
}

function createModeratorTools(template) {
    const section = createElement('section');
    if (isOldValky(template.content)) {
        const editor = createElement('div', undefined, 'campo');
        const label = createElement('label', 'Editar texto antiguo');
        const textInput = document.createElement('textarea');
        textInput.rows = 18;
        textInput.value = template.content.texto;
        label.append(textInput);
        editor.append(label);
        const saveButton = createElement('button', 'Guardar texto');
        saveButton.type = 'button';
        saveButton.className = 'btn btn-secondary';
        const saveStatus = createElement('p');
        saveStatus.setAttribute('role', 'status');
        saveButton.addEventListener('click', async () => {
            if (!textInput.value.trim()) {
                textInput.setCustomValidity('El texto no puede estar vacío.');
                textInput.reportValidity();
                textInput.setCustomValidity('');
                return;
            }
            saveButton.disabled = true;
            try {
                const content = { ...template.content, texto: textInput.value };
                const { error } = await supabase.rpc('update_pending_template_content', {
                    p_template_id: template.id,
                    p_content: content,
                    p_moderator_key: moderatorKey
                });
                if (error) throw error;
                if (!await refreshTemplates()) throw new Error('No se pudo actualizar la lista.');
                showStatus(listStatus, 'Texto guardado; la entrada sigue pendiente de revisión.');
            } catch (error) {
                saveStatus.textContent = `No se pudo guardar el texto: ${error.message}`;
                saveStatus.setAttribute('role', 'alert');
            } finally {
                saveButton.disabled = false;
            }
        });
        section.append(editor, saveButton, saveStatus);
    }

    const statsTarget = getEditableStats(template.content);
    if (statsTarget) {
        const statsEditor = createElement('div', undefined, 'formulario');
        statsEditor.append(createElement('h4', 'Editar estadísticas'));
        let editableCount = 0;
        Object.entries(statsTarget.stats).forEach(([key, value]) => {
            if (value === null || !['string', 'number', 'boolean'].includes(typeof value)) return;
            const field = createElement('div', undefined, 'campo');
            const inputId = `estadistica-${template.id}-${editableCount}`;
            const label = createElement('label', humanizeKey(key));
            label.htmlFor = inputId;
            const input = document.createElement('input');
            input.id = inputId;
            input.dataset.statKey = key;
            input.type = typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'checkbox' : 'text';
            if (input.type === 'number') input.step = 'any';
            input.required = input.type === 'number';
            if (input.type === 'checkbox') input.checked = value;
            else input.value = value ?? '';
            field.append(label, input);
            statsEditor.append(field);
            editableCount += 1;
        });
        if (editableCount) {
            const saveStatsButton = createElement('button', 'Guardar estadísticas');
            saveStatsButton.type = 'button';
            saveStatsButton.className = 'btn btn-secondary';
            const statsFeedback = createElement('p');
            statsFeedback.setAttribute('role', 'status');
            saveStatsButton.addEventListener('click', async () => {
                const invalidInput = [...statsEditor.querySelectorAll('input')]
                    .find(input => !input.reportValidity());
                if (invalidInput) return;
                saveStatsButton.disabled = true;
                let saved = false;
                try {
                    const content = JSON.parse(JSON.stringify(template.content));
                    const target = getEditableStats(content);
                    statsEditor.querySelectorAll('[data-stat-key]').forEach(input => {
                        const key = input.dataset.statKey;
                        const original = target.stats[key];
                        target.stats[key] = typeof original === 'number'
                            ? Number(input.value)
                            : typeof original === 'boolean'
                                ? input.checked
                                : input.value.trim();
                        if (typeof original === 'number' && !Number.isFinite(target.stats[key])) {
                            throw new Error(`El valor de ${humanizeKey(key)} debe ser un número válido.`);
                        }
                    });
                    const { error } = await supabase.rpc('update_pending_template_content', {
                        p_template_id: template.id,
                        p_content: content,
                        p_moderator_key: moderatorKey
                    });
                    if (error) throw error;
                    saved = true;
                    if (!await refreshTemplates()) {
                        throw new Error('No se pudo actualizar la lista.');
                    }
                    showStatus(listStatus, 'Estadísticas corregidas. La plantilla sigue pendiente de revisión.');
                } catch (error) {
                    showStatus(
                        saved ? listStatus : statsFeedback,
                        saved
                            ? `Las estadísticas se guardaron, pero ${error.message}`
                            : `No se pudieron guardar las estadísticas: ${error.message}`,
                        true
                    );
                } finally {
                    saveStatsButton.disabled = false;
                }
            });
            statsEditor.append(saveStatsButton, statsFeedback);
            section.append(statsEditor);
        }
    }

    const reviewCommentField = createElement('div', undefined, 'campo');
    const reviewCommentLabel = createElement('label', 'Comentario (opcional)');
    const reviewCommentInput = document.createElement('textarea');
    reviewCommentInput.maxLength = 5000;
    reviewCommentLabel.append(reviewCommentInput);
    reviewCommentField.append(reviewCommentLabel);
    const actions = createElement('div', undefined, 'acciones');
    const approveButton = createElement('button', 'Aprobar');
    approveButton.type = 'button';
    approveButton.className = 'btn btn-primary';
    const rejectButton = createElement('button', 'Rechazar');
    rejectButton.type = 'button';
    rejectButton.className = 'btn btn-secondary';
    actions.append(approveButton, rejectButton);
    const feedback = createElement('p');
    feedback.setAttribute('role', 'status');
    section.append(reviewCommentField, actions, feedback);

    async function setReviewStatus(status, button) {
        const decision = status === 'approved' ? 'aprobar' : 'desaprobar';
        if (!window.confirm(`¿Estás seguro de que quieres ${decision} "${template.file_name}"?`)) {
            return;
        }

        approveButton.disabled = true;
        rejectButton.disabled = true;
        const { error } = await supabase.rpc('review_template', {
            p_template_id: template.id,
            p_status: status,
            p_review_comment: reviewCommentInput.value.trim() || null,
            p_moderator_key: moderatorKey
        });
        if (error) {
            approveButton.disabled = false;
            rejectButton.disabled = false;
            feedback.textContent = `No se pudo actualizar la plantilla: ${error.message}`;
            return;
        }
        button.disabled = true;
        feedback.textContent = status === 'approved' ? 'Plantilla aprobada.' : 'Plantilla rechazada.';
        await refreshTemplates();
    }

    approveButton.addEventListener('click', () => setReviewStatus('approved', approveButton));
    rejectButton.addEventListener('click', () => setReviewStatus('rejected', rejectButton));
    return section;
}

function getEditableStats(content) {
    if (content?.ficha_unidad?.estadisticas_acumuladas
        && typeof content.ficha_unidad.estadisticas_acumuladas === 'object'
        && !Array.isArray(content.ficha_unidad.estadisticas_acumuladas)) {
        return { stats: content.ficha_unidad.estadisticas_acumuladas };
    }
    if (content?.estadisticas && typeof content.estadisticas === 'object' && !Array.isArray(content.estadisticas)) {
        return { stats: content.estadisticas };
    }
    if (Array.isArray(content) && content[0] && typeof content[0] === 'object' && !Array.isArray(content[0])) {
        return { stats: content[0] };
    }
    return null;
}

accessForm.addEventListener('submit', async event => {
    event.preventDefault();
    const formData = new FormData(accessForm);
    const submittedKey = String(formData.get('moderator_key') || '');
    if (!submittedKey) {
        showStatus(moderatorStatus, 'Escribe la clave de moderador.', true);
        return;
    }

    const submitButton = accessForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    const { data, error } = await supabase.rpc('check_moderator_key', {
        p_moderator_key: submittedKey
    });
    submitButton.disabled = false;

    if (error) {
        showStatus(moderatorStatus, `No se pudo verificar el acceso: ${error.message}`, true);
        return;
    }
    if (!data) {
        moderatorKey = '';
        accessForm.reset();
        showStatus(moderatorStatus, 'Acceso denegado: la clave es incorrecta.', true);
        return;
    }

    moderatorKey = submittedKey;
    accessForm.reset();
    setAccessOpen(false);
    moderatorPanel.hidden = false;
    showStatus(moderatorStatus, 'Acceso aceptado. Acciones de revisión disponibles para plantillas pendientes.');
    renderTemplates();
});

document.getElementById('cerrar-sesion').addEventListener('click', () => {
    moderatorKey = '';
    moderatorPanel.hidden = true;
    setAccessOpen(true);
    showStatus(moderatorStatus, 'Acciones de moderación ocultas.');
    economyMenu.hide();
    renderCountryOptions();
    renderTemplates();
});

Object.entries(templateCategoryMenus).forEach(([category, menu]) => {
    menu.addEventListener('toggle', () => {
        if (menu.open) loadCategoryMetadata(category);
    });
});

countryFilter.addEventListener('change', renderTemplates);
statusFilter.addEventListener('change', renderTemplates);
document.getElementById('actualizar-plantillas').addEventListener('click', refreshTemplates);

accessToggle.addEventListener('click', () => {
    setAccessOpen(accessSection.hidden);
});

legacyForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!legacyForm.reportValidity()) return;

    const country = document.getElementById('viejo-valky-pais').value.trim();
    const destino = document.getElementById('viejo-valky-destino').value;
    const texto = document.getElementById('viejo-valky-texto').value;
    if (!texto.trim()) {
        showStatus(legacyStatus, 'Escribe el texto que deseas enviar.', true);
        return;
    }

    const button = legacyForm.querySelector('[type="submit"]');
    button.disabled = true;
    showStatus(legacyStatus, 'Enviando texto a revisión...');
    try {
        const fileName = `viejo-valky-${destino}-${Date.now()}.json`;
        const { error } = await supabase.from('templates').insert({
            country,
            file_name: fileName,
            content: {
                formato: 'viejo_valky',
                destino,
                texto
            }
        });
        if (error) throw error;
        legacyForm.reset();
        showStatus(legacyStatus, 'Enviado a revisión. El texto se conserva tal cual dentro del JSON.');
        await refreshTemplates();
    } catch (error) {
        showStatus(legacyStatus, `No se pudo enviar el texto: ${error.message}`, true);
    } finally {
        button.disabled = false;
    }
});

let localShameStateError;
try {
    const localShameState = readLocalShameState();
    locallyConfirmedShameTemplateIds = localShameState.confirmed;
    pendingShameTemplateCountries = localShameState.pending;
} catch (error) {
    localShameStateError = error;
}

renderCountryOptions();
renderTemplates();
showStatus(
    listStatus,
    localShameStateError
        ? `No se pudieron leer los cambios locales: ${localShameStateError.message}`
        : 'Abre una categoría para cargar los países y luego un país para ver sus plantillas.',
    Boolean(localShameStateError)
);
