import { supabase } from './supabase.js';
import { createCountryMenuButton, createModeratorEconomyMenu } from './economia-moderacion.js';

const vehicleTypes = {
    tank: [
        ['chassis', 'Chasis'],
        ['traccion', 'Tracción'],
        ['motor', 'Motor'],
        ['comunicacion', 'Comunicación'],
        ['blindaje', 'Blindaje'],
        ['armamento', 'Armamento']
    ],
    aircraft: [
        ['fuselaje', 'Fuselaje'],
        ['motores', 'Motor'],
        ['armamento', 'Armamento'],
        ['bombas', 'Bombas'],
        ['torpedos', 'Torpedos'],
        ['alas', 'Alas']
    ],
    naval: [
        ['hull_destructores', 'Casco de destructor'],
        ['hull_fragatas', 'Casco de fragata'],
        ['hull_cruceros_ligeros', 'Casco de crucero ligero'],
        ['hull_cruceros_pesados', 'Casco de crucero pesado'],
        ['hull_cruceros_de_batalla', 'Casco de crucero de batalla'],
        ['hull_acorazados_dreadnoughts', 'Casco de acorazado'],
        ['hull_submarinos', 'Casco de submarino'],
        ['propulsion', 'Propulsión'],
        ['armamento', 'Armamento'],
        ['blindaje', 'Blindaje']
    ],
    infantry: [['weapon', 'Arma de división']]
};

const sources = new Map();
const fieldDefinitions = new Map();
const vehicleSelect = document.getElementById('vehiculo-modulo');
const typeSelect = document.getElementById('tipo-modulo');
const sourceSelect = document.getElementById('modulo-base');
const countryInput = document.getElementById('pais-modulo');
const priceInput = document.getElementById('precio-modulo');
const countryFilter = document.getElementById('filtro-pais-modulos');
const economyMenu = createModeratorEconomyMenu(document.getElementById('menu-economia-moderacion'));
const moduleForm = document.getElementById('formulario-modulo');
const fieldsContainer = document.getElementById('campos-modulo');
const approvedLists = {
    naval: document.getElementById('lista-modulos-navales'),
    aircraft: document.getElementById('lista-modulos-aviones'),
    tank: document.getElementById('lista-modulos-tanques'),
    infantry: document.getElementById('lista-modulos-divisiones')
};
const rejectedLists = {
    naval: document.getElementById('lista-rechazados-navales'),
    aircraft: document.getElementById('lista-rechazados-aviones'),
    tank: document.getElementById('lista-rechazados-tanques'),
    infantry: document.getElementById('lista-rechazados-divisiones')
};
const catalogStatus = document.getElementById('estado-catalogo');
const rejectedCatalogStatus = document.getElementById('estado-catalogo-rechazados');
const legacyModulesList = document.getElementById('lista-modulos-viejo-valky');
const legacyModulesStatus = document.getElementById('estado-modulos-viejo-valky');
const submitStatus = document.getElementById('estado-envio-modulo');
const moderationStatus = document.getElementById('estado-moderacion');
const moderationPanel = document.getElementById('panel-moderacion-modulos');
const pendingList = document.getElementById('lista-pendientes-modulos');

let approvedModules = [];
let rejectedModules = [];
let approvedLegacyModules = [];
let divisionWeaponModules = [];
const catalogMetadata = new Map();
const countryContentCache = new Map();
const countryContentRequests = new Map();
const approvedSourceCountries = new Set();
const openCountryMenus = new Set();
let divisionWeaponSourcesLoaded = false;
let sourcesByKey = new Map();
let moderatorKey = '';
let pendingModules = [];
let revisionTargetId = null;

function setStatus(element, message, isError = false) {
    element.textContent = message;
    element.hidden = !message;
    element.style.display = message ? 'flex' : 'none';
    element.setAttribute('role', isError ? 'alert' : 'status');
}

function createStatusBadge(status, label) {
    const badge = document.createElement('span');
    badge.className = `inicio-estado inicio-estado-${status}`;
    badge.textContent = label;
    return badge;
}

function formatModuleDate(value, includeTime = false) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return includeTime
        ? date.toLocaleString('es')
        : date.toLocaleDateString('es');
}

function createModuleStatsGrid(module) {
    const content = module?.content;
    if (!content || typeof content !== 'object' || Array.isArray(content)) return null;

    const stats = [];
    const fields = fieldDefinitions.get(keyFor(module.vehicle, module.module_type)) || [];
    const labels = new Map(fields.map(field => [field.key, field.label]));
    const skipped = new Set(['nombre', 'name', 'descripcion', 'description', 'precio_solicitado']);

    if (module.price !== null && module.price !== undefined && module.price !== '') {
        stats.push(['Precio', `${Number(module.price).toFixed(2)} M`]);
    }
    Object.entries(content).forEach(([key, value]) => {
        if (skipped.has(key.toLocaleLowerCase('es')) || value === null || value === undefined || value === '') return;
        let displayValue;
        if (typeof value === 'object') displayValue = JSON.stringify(value);
        else if (typeof value === 'boolean') displayValue = value ? 'Sí' : 'No';
        else displayValue = String(value);
        if (!displayValue) return;
        const label = labels.get(key)
            || key.replace(/_/g, ' ').replace(/^./, character => character.toLocaleUpperCase('es'));
        stats.push([label, displayValue]);
    });
    if (!stats.length) return null;

    const grid = document.createElement('div');
    grid.className = 'modulo-info';
    stats.forEach(([label, value]) => {
        const item = document.createElement('div');
        item.className = 'info-item';
        const labelElement = document.createElement('span');
        labelElement.className = 'info-label';
        labelElement.textContent = `${label}: `;
        const valueElement = document.createElement('span');
        valueElement.className = 'info-value';
        valueElement.textContent = value;
        item.append(labelElement, valueElement);
        grid.append(item);
    });
    return grid;
}

function normalizeCountry(country) {
    return String(country || '').trim().toLocaleLowerCase('es');
}

function catalogKey(status, vehicle, country = '') {
    return `${status}:${vehicle}:${normalizeCountry(country)}`;
}

async function fetchAllRows(createQuery) {
    const rows = [];
    const pageSize = 500;
    for (let from = 0; ; from += pageSize) {
        const { data, error } = await createQuery().range(from, from + pageSize - 1);
        if (error) throw error;
        rows.push(...(data || []));
        if (!data || data.length < pageSize) return rows;
    }
}

function vehicleTypeOptions(vehicle) {
    return vehicleTypes[vehicle] || [];
}

function typeLabel(vehicle, type) {
    return vehicleTypeOptions(vehicle).find(([value]) => value === type)?.[1] || type;
}

function keyFor(vehicle, type) {
    return `${vehicle}:${type}`;
}

function moduleFields(vehicle, type, content = {}) {
    const definitions = fieldDefinitions.get(keyFor(vehicle, type)) || [];
    const excluded = ['id', 'inicial', 'price', 'precio', 'precio_solicitado', 'coste', 'costo'];
    const values = Object.keys(content).filter(key => !excluded.includes(key));
    const keys = (definitions.length ? definitions.map(field => field.key) : values)
        .filter(key => !excluded.includes(key));
    const fields = keys.map(key => {
        const value = content[key];
        const field = definitions.find(item => item.key === key);
        if (key === 'descripcion') {
            return {
                key,
                label: 'Descripción del módulo',
                type: 'textarea',
                defaultValue: '',
                placeholder: 'Describe las características o el funcionamiento del módulo.',
                required: false
            };
        }
        return {
            key,
            label: field?.label || key.replace(/_/g, ' ').replace(/^./, character => character.toLocaleUpperCase('es')),
            // Si el campo está definido a mano (armamento de tanque, armas de
            // división) su tipo manda: un texto vacío o un número copiado de otro
            // módulo no debe cambiar el control del formulario.
            type: field?.type || (typeof value === 'number' ? 'number' : value && typeof value === 'object' ? 'json' : typeof value === 'boolean' ? 'checkbox' : 'text'),
            defaultValue: field?.defaultValue ?? (typeof value === 'boolean' ? value : ''),
            placeholder: field?.placeholder || '',
            helpText: field?.helpText || '',
            required: key === 'nombre' || field?.required || false
        };
    });
    if (!fields.some(field => field.key === 'descripcion')) {
        fields.push({
            key: 'descripcion',
            label: 'Descripción del módulo',
            type: 'textarea',
            defaultValue: '',
            placeholder: 'Describe las características o el funcionamiento del módulo.',
            required: false
        });
    }
    return fields;
}

function createField(field, value, idPrefix) {
    const wrapper = document.createElement('div');
    wrapper.className = 'campo';
    const id = `${idPrefix}-${field.key}`;
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = field.label;
    wrapper.append(label);

    let input;
    if (field.type === 'json' || field.type === 'textarea') {
        input = document.createElement('textarea');
        input.rows = field.type === 'textarea' ? 3 : 4;
        input.value = field.type === 'json' ? JSON.stringify(value ?? {}, null, 2) : String(value ?? '');
        if (field.type === 'textarea') input.maxLength = 2000;
    } else {
        input = document.createElement('input');
        input.type = field.type;
        if (field.type === 'number') input.step = 'any';
        if (field.type === 'checkbox') input.checked = Boolean(value ?? field.defaultValue);
        else if (value !== undefined && value !== null) input.value = String(value);
        else if (field.defaultValue !== undefined && field.defaultValue !== '') input.value = String(field.defaultValue);
    }
    input.id = id;
    input.name = field.key;
    input.required = Boolean(field.required);
    if (field.placeholder) input.placeholder = field.placeholder;
    wrapper.append(input);
    if (field.helpText) {
        const helpText = document.createElement('small');
        helpText.className = 'inicio-descripcion';
        helpText.textContent = field.helpText;
        wrapper.append(helpText);
    }
    return wrapper;
}

function renderFields(container, vehicle, type, content = {}, idPrefix = 'modulo') {
    const fields = moduleFields(vehicle, type, content);
    container.replaceChildren(...fields.map(field =>
        createField(field, content[field.key] ?? field.defaultValue, idPrefix)
    ));
}

function lockReplacementIdentity(locked) {
    countryInput.readOnly = locked;
    vehicleSelect.disabled = locked;
    typeSelect.disabled = locked;
    const nameInput = fieldsContainer.querySelector('[name="nombre"]');
    if (nameInput) nameInput.readOnly = locked;
}

function snapshotFieldValues(container) {
    const values = new Map();
    container.querySelectorAll('[name]').forEach(input => {
        if (input.type === 'checkbox') values.set(input.name, input.checked);
        else values.set(input.name, input.value);
    });
    return values;
}

function restoreFieldValues(container, values) {
    container.querySelectorAll('[name]').forEach(input => {
        if (!values.has(input.name)) return;
        if (input.type === 'checkbox') input.checked = Boolean(values.get(input.name));
        else input.value = values.get(input.name);
    });
}

function readContent(container, vehicle, type) {
    return Object.fromEntries(moduleFields(vehicle, type).map(field => {
        const input = container.querySelector(`[name="${field.key}"]`);
        if (field.type === 'checkbox') return [field.key, input.checked];
        if (field.type === 'json') {
            try {
                return [field.key, JSON.parse(input.value)];
            } catch {
                input.setCustomValidity('Ingresa un objeto JSON válido.');
                input.reportValidity();
                input.setCustomValidity('');
                throw new Error(`El campo ${field.label} no contiene JSON válido.`);
            }
        }
        if (field.type === 'number') {
            const raw = input.value.trim();
            // Los números no obligatorios pueden dejarse vacíos: se omiten del módulo
            // en lugar de forzarlos a 0.
            if (raw === '' && !field.required) return [field.key, undefined];
            return [field.key, raw === '' ? 0 : Number(raw)];
        }
        return [field.key, input.value.trim()];
    }).filter(([, value]) => value !== undefined));
}

async function fetchJson(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`No se pudo cargar el catálogo ${path}.`);
    return response.json();
}

function recordSources(vehicle, type, modules) {
    const records = (modules || []).filter(module => module && typeof module === 'object' && module.nombre)
        .map(module => ({ label: module.nombre, content: module }));
    sources.set(keyFor(vehicle, type), records);
    const excluded = ['id', 'inicial', 'coste', 'costo', 'price', 'precio'];
    if (vehicle === 'tank') excluded.push('investigacion');
    // Se unen las claves de todos los módulos del tipo (no solo del primero) para no
    // perder campos que algunos módulos usan en lugar de otros (p. ej. las armas
    // navales usan "ataque" o "ataque_p_l" según el caso).
    const exampleEntries = new Map();
    records.forEach(({ content }) => Object.entries(content).forEach(([key, value]) => {
        if (excluded.includes(key) || value === undefined) return;
        const current = exampleEntries.get(key);
        // Se conserva el primer valor no vacío encontrado para inferir el tipo del campo.
        if (!current || current.value === '' || current.value === null) {
            exampleEntries.set(key, { value });
        } else {
            exampleEntries.set(key, current);
        }
    }));
    const fields = [...exampleEntries.entries()]
        .map(([key, { value }]) => ({
            key,
            type: vehicle === 'naval' && type === 'blindaje' && key === 'velocidad'
                ? 'text'
                : typeof value === 'number' ? 'number' : value && typeof value === 'object' ? 'json' : typeof value === 'boolean' ? 'checkbox' : 'text',
            label: key === 'nombre'
                ? 'Nombre'
                : key === 'dano_submarino'
                    ? 'Daño submarino'
                : key === 'defensa_p_l'
                    ? 'Defensa (P/L)'
                    : key === 'coste'
                        ? 'Coste de producción (M)'
                        : vehicle === 'naval' && type === 'blindaje' && key === 'velocidad'
                            ? 'Velocidad (P/L)'
                        : key.replace(/_/g, ' ').replace(/^./, character => character.toLocaleUpperCase('es')),
            placeholder: vehicle === 'naval' && type === 'blindaje' && key === 'velocidad'
                ? 'Ej.: -25(P) -10(L)'
                : vehicle === 'naval' && type === 'armamento' && key === 'dano_submarino'
                    ? 'Daño contra submarinos'
                : '',
            helpText: vehicle === 'naval' && type === 'armamento' && key === 'dano_submarino'
                ? 'Este campo es solo para cargas de profundidad. Se mostrará por separado y no se sumará al daño total.'
                : '',
            defaultValue: typeof value === 'boolean' || (value && typeof value === 'object') ? value : '',
            // Solo el nombre es obligatorio: hay módulos del catálogo (p. ej. armas
            // navales con ataque_p_l en vez de ataque) que omiten campos numéricos,
            // así que se permite dejar esos campos vacíos al crear un módulo nuevo.
            required: key === 'nombre'
        }));
    if (vehicle === 'naval' && type === 'armamento' && !fields.some(field => field.key === 'dano_submarino')) {
        fields.push({
            key: 'dano_submarino',
            type: 'number',
            label: 'Daño submarino',
            defaultValue: '',
            placeholder: 'Daño contra submarinos',
            helpText: 'Este campo es solo para cargas de profundidad. Se mostrará por separado y no se sumará al daño total.',
            required: false
        });
    }
    fieldDefinitions.set(keyFor(vehicle, type), fields);
}

/* Armamento de tanque: el catálogo base (data/vehiculos/tanque/modulo.json)
   NO incluye armamento, así que este tipo se crea siempre desde cero. Antes
   caía en el catálogo del resto de módulos y el formulario aparecía con los
   campos de otro módulo (chasis, motor…). Aquí se fijan los campos reales
   del armamento; todo lo que no esté en la lista se descarta. */
const camposArmamentoTanque = [
    { key: 'nombre', type: 'text', label: 'Nombre del armamento', defaultValue: '', required: true },
    { key: 'tipo', type: 'text', label: 'Tipo de armamento', defaultValue: '', required: false, placeholder: 'Ej.: Cañón, Ametralladora' },
    { key: 'ataque', type: 'number', label: 'Ataque', defaultValue: 0, required: true },
    // Peso y espacios de pieza son obligatorios: al convertir un arma de
    // división el usuario debe decidir cuánto pesa y cuántas piezas ocupa en
    // el tanque (el arma de división no trae esos datos).
    { key: 'peso', type: 'number', label: 'Peso', defaultValue: '', required: true },
    { key: 'espacios_piezas', type: 'number', label: 'Espacios de piezas', defaultValue: '', required: true }
];

function definirCamposArmamentoTanque() {
    // Sin fuentes "Base: ..." para armamento de tanque (no hay catálogo base).
    sources.set(keyFor('tank', 'armamento'), []);
    fieldDefinitions.set(keyFor('tank', 'armamento'), camposArmamentoTanque);
}

/* ============================================================
   CONVERTIR ARMAS DE DIVISIÓN EN ARMAMENTO DE TANQUE
   A un tanque se le coloca un arma ya hecha. Las armas de división
   aprobadas (custom_modules: vehicle=infantry, module_type=weapon)
   se ofrecen en "Copiar un módulo existente" para convertirlas en
   armamento de tanque. Un arma de división no trae `peso` ni
   `espacios_piezas`, así que esos dos los rellena el usuario; el
   resto de campos (nombre, ataque, coste) se copian del arma.
   ============================================================ */

// Devuelve las armas de división aprobadas como fuentes copiables.
function armasDivisionComoArmamentoTanque() {
    return divisionWeaponModules.map(module => ({
        // El prefijo "Arma de división:" deja claro el origen. No se filtra
        // por país: la lista muestra todas las armas aprobadas y el país
        // aparece en la propia opción.
        label: `Arma de división: ${module.content?.nombre || 'Sin nombre'}${module.country ? ` · ${module.country}` : ''} · ${Number(module.price || 0).toFixed(2)} M`,
        content: {
            nombre: module.content?.nombre || '',
            ataque: Number(module.content?.ataque) || 0,
            coste: Number(module.price) || 0,
            // peso y espacios_piezas quedan vacíos: los decide el usuario.
            peso: '',
            espacios_piezas: ''
        }
    }));
}

// Convierte el contenido de un arma de división al shape de armamento de tanque.
// Se usa al elegir una fuente "Arma de división" en el selector.
function contenidoArmamentoDesdeArma(content = {}) {
    return {
        nombre: content.nombre || '',
        ataque: content.ataque ?? 0,
        coste: content.coste ?? 0,
        // Dejar vacíos para que el usuario escriba peso y piezas.
        peso: '',
        espacios_piezas: ''
    };
}

async function loadBuiltInSources() {
    const [tankChassis, tankModules, aircraftFuselages, aircraftModules, navalHulls, navalModules, infantryData] = await Promise.all([
        fetchJson('../data/vehiculos/tanque/chazi.json'),
        fetchJson('../data/vehiculos/tanque/modulo.json'),
        fetchJson('../data/vehiculos/aviones/fuselaje.json'),
        fetchJson('../data/vehiculos/aviones/modulosaviones.json'),
        fetchJson('../data/vehiculos/naval/cascos.json'),
        fetchJson('../data/vehiculos/naval/modulos.json'),
        fetchJson('../data/referencias/divi/unida.json')
    ]);

    recordSources('tank', 'chassis', tankChassis.chasis);
    recordSources('tank', 'traccion', tankChassis.sistemas_traccion);
    recordSources('tank', 'motor', tankModules.motores);
    recordSources('tank', 'comunicacion', tankModules.comunicacion);
    recordSources('tank', 'blindaje', tankModules.blindajes);
    definirCamposArmamentoTanque();
    recordSources('aircraft', 'fuselaje', aircraftFuselages);
    Object.entries(aircraftModules).forEach(([type, modules]) => recordSources('aircraft', type, modules));
    Object.entries(navalHulls.cascos || {}).forEach(([group, modules]) => recordSources('naval', `hull_${group}`, modules));
    Object.entries(navalModules).forEach(([type, modules]) => recordSources('naval', type, modules));
    const infantryWeapons = infantryData.ejemplo_armas_equipables || [];
    recordSources('infantry', 'weapon', infantryWeapons);
    fieldDefinitions.set(keyFor('infantry', 'weapon'), [
        { key: 'nombre', type: 'text', label: 'Nombre', defaultValue: '', required: true },
        { key: 'tipo', type: 'text', label: 'Tipo de arma', defaultValue: '', required: true },
        { key: 'hp_a_regimiento', type: 'number', label: 'HP por regimiento', defaultValue: 0, required: true },
        { key: 'ataque', type: 'number', label: 'Ataque', defaultValue: 0, required: true },
        { key: 'defensa', type: 'number', label: 'Defensa', defaultValue: 0, required: true },
        { key: 'nivel_tech_tree', type: 'number', label: 'Nivel tecnológico', defaultValue: 0, required: true },
        { key: 'mov_propio', type: 'number', label: 'Movimiento propio', defaultValue: 0, required: true },
        { key: 'sup_costo', type: 'number', label: 'Costo de suministros', defaultValue: 0, required: true },
        { key: 'penetracion', type: 'number', label: 'Penetración (opcional)', defaultValue: '', required: false, helpText: 'Deja este campo vacío si el arma no tiene penetración antitanque.' }
    ]);
    sources.set(keyFor('infantry', 'weapon'), infantryWeapons.map(weapon => ({
        label: weapon.nombre,
        content: {
            nombre: weapon.nombre,
            tipo: weapon.tipo || '',
            hp_a_regimiento: 0,
            ataque: weapon.atk || 0,
            defensa: Number(weapon.buffs?.def) || 0,
            nivel_tech_tree: 0,
            mov_propio: Number(weapon.mov_propio) || 0,
            sup_costo: Number(weapon.sup_costo) || 0
        }
    })));
}

function updateModuleTypes() {
    const options = vehicleTypeOptions(vehicleSelect.value);
    typeSelect.replaceChildren(...options.map(([value, label]) => new Option(label, value)));
}

async function loadApprovedSourcesForCountry(country) {
    const countryName = String(country || '').trim();
    const countryKey = normalizeCountry(countryName);
    if (!countryKey || approvedSourceCountries.has(countryKey)) return;

    const data = await fetchAllRows(() => supabase
        .from('custom_modules')
        .select('id, revision_of, vehicle, module_type, country, content, price, status, is_current, created_at')
        .eq('status', 'approved')
        .eq('is_current', true)
        .eq('country', countryName.toLocaleUpperCase('es'))
        .order('created_at', { ascending: false })
        .order('id', { ascending: true }));

    approvedModules = approvedModules.filter(module => normalizeCountry(module.country) !== countryKey);
    approvedModules.push(...data);
    Object.keys(approvedLists).forEach(vehicle => {
        countryContentCache.set(
            catalogKey('approved', vehicle, countryName),
            data.filter(module => module.vehicle === vehicle)
        );
    });
    approvedSourceCountries.add(countryKey);
}

async function loadDivisionWeaponSources() {
    if (divisionWeaponSourcesLoaded) return;
    divisionWeaponModules = await fetchAllRows(() => supabase
        .from('custom_modules')
        .select('id, vehicle, module_type, country, content, price')
        .eq('status', 'approved')
        .eq('is_current', true)
        .eq('vehicle', 'infantry')
        .eq('module_type', 'weapon')
        .order('country', { ascending: true })
        .order('id', { ascending: true }));
    divisionWeaponSourcesLoaded = true;
}

async function refreshSources() {
    const vehicle = vehicleSelect.value;
    const type = typeSelect.value;
    const countryName = countryInput.value.trim();
    const draftValues = snapshotFieldValues(fieldsContainer);
    const draftPrice = priceInput.value;
    await loadApprovedSourcesForCountry(countryName);
    if (esArmamentoTanque(vehicle, type)) await loadDivisionWeaponSources();
    const country = normalizeCountry(countryName);
    const builtIn = sources.get(keyFor(vehicle, type)) || [];
    const approved = approvedModules.filter(module =>
        module.vehicle === vehicle && module.module_type === type &&
        module.country.trim().toLocaleLowerCase('es') === country
    );
    // Armamento de tanque: además de los armamentos aprobados, se pueden copiar
    // armas de división aprobadas (de cualquier país) para convertirlas.
    const armasDivision = esArmamentoTanque(vehicle, type) ? armasDivisionComoArmamentoTanque() : [];
    sourcesByKey = new Map();
    sourceSelect.replaceChildren(new Option('Crear desde cero', ''));
    builtIn.forEach((source, index) => {
        const key = `builtin:${index}`;
        sourcesByKey.set(key, source.content);
        sourceSelect.add(new Option(`Base: ${source.label}`, key));
    });
    approved.forEach(module => {
        const key = `approved:${module.id}`;
        sourcesByKey.set(key, module.content);
        sourceSelect.add(new Option(`Aprobado: ${module.content.nombre}`, key));
    });
    armasDivision.forEach((source, index) => {
        const key = `weapon:${index}`;
        sourcesByKey.set(key, source.content);
        sourceSelect.add(new Option(source.label, key));
    });
    renderFields(fieldsContainer, vehicle, type);
    restoreFieldValues(fieldsContainer, draftValues);
    priceInput.value = draftPrice;
}

function esArmamentoTanque(vehicle, type) {
    return vehicle === 'tank' && type === 'armamento';
}

function refreshCountryOptions() {
    const countriesByKey = new Map();
    [
        ...[...catalogMetadata.values()].flat(),
        ...approvedModules.map(module => module.country),
        ...rejectedModules.map(module => module.country),
        ...approvedLegacyModules.map(module => module.country)
    ].forEach(value => {
        const country = String(value || '').trim();
        const key = normalizeCountry(country);
        if (key && !countriesByKey.has(key)) countriesByKey.set(key, country);
    });
    const countries = [...countriesByKey.values()]
        .sort((left, right) => left.localeCompare(right, 'es'));
    const selected = countryFilter.value;
    countryFilter.replaceChildren(new Option('Todos los países', ''));
    countries.forEach(country => countryFilter.add(new Option(country, country)));
    const selectedOption = countries.find(country => normalizeCountry(country) === normalizeCountry(selected));
    if (selectedOption) countryFilter.value = selectedOption;
}

function catalogStatusElement(status) {
    if (status === 'rejected') return rejectedCatalogStatus;
    if (status === 'legacy') return legacyModulesStatus;
    return catalogStatus;
}

function renderCatalogForStatus(status) {
    if (status === 'rejected') renderRejectedModules();
    else renderApprovedModules();
}

async function loadCategoryMetadata(status, vehicle, force = false) {
    const key = `${status}:${vehicle}`;
    if (!force && catalogMetadata.has(key)) return catalogMetadata.get(key);

    const statusElement = catalogStatusElement(status);
    setStatus(statusElement, 'Cargando países...');
    let rows;
    if (status === 'legacy') {
        rows = await fetchAllRows(() => supabase
            .from('templates')
            .select('id, country')
            .eq('status', 'approved')
            .eq('content->>formato', 'viejo_valky')
            .eq('content->>destino', 'modulo')
            .order('country', { ascending: true })
            .order('id', { ascending: true }));
    } else {
        rows = await fetchAllRows(() => {
            let query = supabase
                .from('custom_modules')
                .select('id, country')
                .eq('status', status)
                .eq('vehicle', vehicle)
                .order('country', { ascending: true })
                .order('id', { ascending: true });
            if (status === 'approved') query = query.eq('is_current', true);
            return query;
        });
    }

    const countriesByKey = new Map();
    rows.forEach(row => {
        const country = String(row.country || '').trim();
        const countryKey = normalizeCountry(country);
        if (countryKey && !countriesByKey.has(countryKey)) countriesByKey.set(countryKey, country);
    });
    const countries = [...countriesByKey.values()].sort((left, right) => left.localeCompare(right, 'es'));
    catalogMetadata.set(key, countries);
    refreshCountryOptions();
    renderCatalogForStatus(status);
    setStatus(statusElement, '');
    return countries;
}

function createCountryAccordion(status, vehicle, country, cards, emptyMessage) {
    const key = catalogKey(status, vehicle, country);
    const countryMenu = document.createElement('details');
    countryMenu.className = 'publicaciones-pais';
    countryMenu.dataset.country = country;
    const summary = document.createElement('summary');
    summary.textContent = country;
    const content = document.createElement('div');
    content.className = 'opciones-modulo';
    if (cards.length) {
        content.append(...cards);
    } else {
        content.append(Object.assign(document.createElement('p'), {
            className: 'inicio-descripcion',
            textContent: countryContentCache.has(key)
                ? emptyMessage
                : 'Abre este país para cargar sus módulos.'
        }));
    }
    countryMenu.append(summary, content);
    countryMenu.open = openCountryMenus.has(key);
    countryMenu.addEventListener('toggle', () => {
        if (!countryMenu.open) {
            openCountryMenus.delete(key);
            return;
        }
        openCountryMenus.add(key);
        if (!countryContentCache.has(key)) {
            content.replaceChildren(Object.assign(document.createElement('p'), {
                className: 'inicio-descripcion',
                textContent: 'Cargando módulos...'
            }));
        }
        loadCountryContent(status, vehicle, country).catch(error => {
            setStatus(catalogStatusElement(status), `No se pudieron cargar los módulos de ${country}: ${error.message}`, true);
            content.replaceChildren(Object.assign(document.createElement('p'), {
                className: 'inicio-descripcion',
                textContent: 'No se pudieron cargar los módulos. Intenta actualizar el catálogo.'
            }));
        });
    });
    if (countryMenu.open) {
        loadCountryContent(status, vehicle, country).catch(error => {
            setStatus(catalogStatusElement(status), `No se pudieron cargar los módulos de ${country}: ${error.message}`, true);
        });
    }
    return countryMenu;
}

function renderCountryGroups(list, status, vehicle, groupedModules, emptyMessage) {
    list.replaceChildren();
    const countries = catalogMetadata.get(`${status}:${vehicle}`);
    if (!countries) {
        list.append(Object.assign(document.createElement('p'), {
            className: 'inicio-descripcion',
            textContent: 'Abre esta categoría para cargar sus países.'
        }));
        return;
    }
    const selectedCountry = normalizeCountry(countryFilter.value);
    const filteredCountries = countries.filter(country =>
        !selectedCountry || normalizeCountry(country) === selectedCountry
    );
    filteredCountries.forEach(country => {
        const group = groupedModules.get(normalizeCountry(country));
        list.append(createCountryAccordion(status, vehicle, country, group?.cards || [], emptyMessage));
    });
    if (!filteredCountries.length) {
        list.append(Object.assign(document.createElement('p'), {
            className: 'inicio-descripcion',
            textContent: countries.length
                ? 'No hay países que coincidan con este filtro.'
                : 'No hay módulos disponibles en esta categoría.'
        }));
    }
}

async function loadCountryContent(status, vehicle, country, force = false) {
    const key = catalogKey(status, vehicle, country);
    if (!force && countryContentCache.has(key)) return countryContentCache.get(key);
    if (countryContentRequests.has(key)) return countryContentRequests.get(key);

    const request = fetchAllRows(() => {
        if (status === 'legacy') {
            return supabase
                .from('templates')
                .select('id, country, content, created_at')
                .eq('status', 'approved')
                .eq('country', country)
                .eq('content->>formato', 'viejo_valky')
                .eq('content->>destino', 'modulo')
                .order('created_at', { ascending: false })
                .order('id', { ascending: true });
        }
        let query = supabase
            .from('custom_modules')
            .select(status === 'approved'
                ? 'id, revision_of, vehicle, module_type, country, content, price, status, is_current, created_at'
                : 'id, revision_of, vehicle, module_type, country, content, price, status, is_current, created_at, reviewed_at, review_comment')
            .eq('status', status)
            .eq('vehicle', vehicle)
            .eq('country', country);
        if (status === 'approved') query = query.eq('is_current', true);
        return query
            .order(status === 'rejected' ? 'reviewed_at' : 'created_at', { ascending: false })
            .order('id', { ascending: true });
    }).then(rows => {
        countryContentCache.set(key, rows);
        if (status === 'legacy') {
            approvedLegacyModules = approvedLegacyModules.filter(module =>
                normalizeCountry(module.country) !== normalizeCountry(country)
            );
            approvedLegacyModules.push(...rows);
        } else if (status === 'rejected') {
            rejectedModules = rejectedModules.filter(module =>
                module.vehicle !== vehicle || normalizeCountry(module.country) !== normalizeCountry(country)
            );
            rejectedModules.push(...rows);
        } else {
            approvedModules = approvedModules.filter(module =>
                module.vehicle !== vehicle || normalizeCountry(module.country) !== normalizeCountry(country)
            );
            approvedModules.push(...rows);
        }
        refreshCountryOptions();
        renderCatalogForStatus(status);
        setStatus(catalogStatusElement(status), '');
        return rows;
    }).finally(() => countryContentRequests.delete(key));
    countryContentRequests.set(key, request);
    return request;
}

function renderApprovedModules() {
    const country = normalizeCountry(countryFilter.value);
    const filtered = approvedModules.filter(module =>
        !country || normalizeCountry(module.country) === country
    );
    const filteredLegacy = approvedLegacyModules.filter(module =>
        !country || normalizeCountry(module.country) === country
    );
    const groupedModules = Object.fromEntries(
        Object.keys(approvedLists).map(vehicle => [vehicle, new Map()])
    );
    filtered.forEach(module => {
        const card = document.createElement('details');
        card.className = 'opcion-modulo';
        const summary = document.createElement('summary');
        summary.append(Object.assign(document.createElement('strong'), {
            textContent: module.content.nombre
        }));
        summary.append(document.createTextNode(` · ${module.country} · ${typeLabel(module.vehicle, module.module_type)} · ${formatModuleDate(module.created_at)} · `));
        summary.append(createStatusBadge('approved', 'Aprobado'));
        card.append(summary);

        const content = document.createElement('div');
        content.className = 'plantilla-contenido';
        if (module.content.descripcion) {
            const description = document.createElement('p');
            description.className = 'inicio-descripcion';
            description.textContent = module.content.descripcion;
            content.append(description);
        }
        const statsGrid = createModuleStatsGrid(module);
        if (statsGrid) content.append(statsGrid);
        const copyButton = document.createElement('button');
        copyButton.className = 'btn btn-secondary';
        copyButton.type = 'button';
        copyButton.textContent = 'Crear una revisión';
        copyButton.addEventListener('click', async () => {
            revisionTargetId = null;
            lockReplacementIdentity(false);
            vehicleSelect.value = module.vehicle;
            countryInput.value = module.country;
            updateModuleTypes();
            typeSelect.value = module.module_type;
            await refreshSources();
            sourceSelect.value = `approved:${module.id}`;
            renderFields(fieldsContainer, module.vehicle, module.module_type, module.content);
            priceInput.value = module.price !== null && module.price !== undefined
                ? String(module.price)
                : String(module.content?.coste ?? module.content?.costo ?? '');
            moduleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        const refuteButton = document.createElement('button');
        refuteButton.className = 'btn btn-primary';
        refuteButton.type = 'button';
        refuteButton.textContent = 'Refutar y reemplazar';
        refuteButton.addEventListener('click', async () => {
            revisionTargetId = module.id;
            vehicleSelect.value = module.vehicle;
            countryInput.value = module.country;
            updateModuleTypes();
            typeSelect.value = module.module_type;
            await refreshSources();
            sourceSelect.value = '';
            revisionTargetId = module.id;
            renderFields(fieldsContainer, module.vehicle, module.module_type, module.content);
            lockReplacementIdentity(true);
            priceInput.value = module.price !== null && module.price !== undefined
                ? String(module.price)
                : String(module.content?.coste ?? module.content?.costo ?? '');
            setStatus(submitStatus, `Proponiendo reemplazo de «${module.content.nombre}». El módulo actual seguirá publicado hasta aprobar la sustitución.`);
            moduleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
        content.append(copyButton, refuteButton);
        card.append(content);
        const countryName = String(module.country || '').trim() || 'Sin país';
        const countryKey = normalizeCountry(countryName);
        const countryGroup = groupedModules[module.vehicle]?.get(countryKey) || { name: countryName, cards: [] };
        const countryModules = countryGroup.cards;
        countryModules.push(card);
        groupedModules[module.vehicle]?.set(countryKey, countryGroup);
    });
    Object.entries(approvedLists).forEach(([vehicle, list]) => {
        renderCountryGroups(list, 'approved', vehicle, groupedModules[vehicle], 'No hay módulos aprobados para este país.');
    });

    const legacyCountries = new Map();
    filteredLegacy.forEach(module => {
        const card = document.createElement('details');
        card.className = 'opcion-modulo';
        const summary = document.createElement('summary');
        summary.append(Object.assign(document.createElement('strong'), {
            textContent: `El viejo Valky · ${module.country}`
        }));
        summary.append(document.createTextNode(` · ${formatModuleDate(module.created_at)} · `));
        summary.append(createStatusBadge('approved', 'Antiguo'));
        card.append(summary);
        const content = document.createElement('div');
        content.className = 'plantilla-contenido';
        const text = document.createElement('pre');
        text.className = 'legacy-valky-text';
        text.textContent = module.content?.texto || '';
        content.append(text);
        card.append(content);
        const countryName = String(module.country || '').trim() || 'Sin país';
        const countryKey = normalizeCountry(countryName);
        const group = legacyCountries.get(countryKey) || { name: countryName, cards: [] };
        group.cards.push(card);
        legacyCountries.set(countryKey, group);
    });
    legacyModulesList.replaceChildren();
    const legacyCountriesMetadata = catalogMetadata.get('legacy:legacy');
    if (!legacyCountriesMetadata) {
        legacyModulesList.append(Object.assign(document.createElement('p'), {
            className: 'inicio-descripcion',
            textContent: 'Abre esta categoría para cargar sus países.'
        }));
    } else {
        const selectedCountry = normalizeCountry(countryFilter.value);
        const countries = legacyCountriesMetadata.filter(name =>
            !selectedCountry || normalizeCountry(name) === selectedCountry
        );
        countries.forEach(name => {
            const group = legacyCountries.get(normalizeCountry(name));
            legacyModulesList.append(createCountryAccordion(
                'legacy',
                'legacy',
                name,
                group?.cards || [],
                'No hay módulos antiguos aprobados para este país.'
            ));
        });
        if (!countries.length) {
            legacyModulesList.append(Object.assign(document.createElement('p'), {
                className: 'inicio-descripcion',
                textContent: legacyCountriesMetadata.length
                    ? 'No hay países que coincidan con este filtro.'
                    : 'No hay módulos antiguos aprobados.'
            }));
        }
    }
}

function renderRejectedModules() {
    const country = normalizeCountry(countryFilter.value);
    const filtered = rejectedModules.filter(module =>
        !country || normalizeCountry(module.country) === country
    );
    const groupedModules = Object.fromEntries(
        Object.keys(rejectedLists).map(vehicle => [vehicle, new Map()])
    );

    filtered.forEach(module => {
        const card = document.createElement('details');
        card.className = 'opcion-modulo';
        const summary = document.createElement('summary');
        summary.append(Object.assign(document.createElement('strong'), {
            textContent: module.content.nombre || 'Módulo sin nombre'
        }));
        summary.append(document.createTextNode(` · ${module.country} · ${typeLabel(module.vehicle, module.module_type)} · ${formatModuleDate(module.reviewed_at || module.created_at)} · `));
        summary.append(createStatusBadge('rejected', 'Desaprobado'));
        if (module.review_comment) {
            const preview = module.review_comment.length > 120
                ? `${module.review_comment.slice(0, 117)}...`
                : module.review_comment;
            summary.append(document.createTextNode(` · Comentario: ${preview}`));
        }
        card.append(summary);

        const content = document.createElement('div');
        content.className = 'plantilla-contenido';

        if (module.content.descripcion) {
            const description = document.createElement('p');
            description.className = 'inicio-descripcion';
            description.textContent = module.content.descripcion;
            content.append(description);
        }
        const statsGrid = createModuleStatsGrid(module);
        if (statsGrid) content.append(statsGrid);

        const review = document.createElement('p');
        review.className = 'inicio-descripcion';
        review.textContent = module.review_comment
            ? `Motivo del rechazo: ${module.review_comment}`
            : 'No se añadió un motivo de rechazo.';
        content.append(review);

        const editButton = document.createElement('button');
        editButton.type = 'button';
        editButton.className = 'btn btn-secondary';
        editButton.textContent = 'Editar y reenviar';
        editButton.addEventListener('click', () => {
            revisionTargetId = null;
            lockReplacementIdentity(false);
            vehicleSelect.value = module.vehicle;
            countryInput.value = module.country;
            updateModuleTypes();
            typeSelect.value = module.module_type;
            sourceSelect.value = '';
            renderFields(fieldsContainer, module.vehicle, module.module_type, module.content);
            priceInput.value = module.price !== null && module.price !== undefined
                ? String(module.price)
                : String(module.content?.coste ?? module.content?.costo ?? '');
            moduleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
            fieldsContainer.querySelector('[name="nombre"]')?.focus();
            setStatus(submitStatus, `Edita «${module.content.nombre || 'Módulo sin nombre'}» y envíalo de nuevo a revisión.`);
        });
        const refuteButton = document.createElement('button');
        refuteButton.type = 'button';
        refuteButton.className = 'btn btn-primary';
        refuteButton.textContent = 'Refutar y reemplazar';
        refuteButton.disabled = !module.revision_of;
        refuteButton.title = module.revision_of
            ? ''
            : 'No existe una publicación aprobada original que se pueda reemplazar.';
        refuteButton.addEventListener('click', async () => {
            if (!module.revision_of) return;
            refuteButton.disabled = true;
            try {
                let original = approvedModules.find(item => item.id === module.revision_of);
                if (!original) {
                    const { data, error } = await supabase
                        .from('custom_modules')
                        .select('id, vehicle, module_type, country, content, price, status, is_current')
                        .eq('id', module.revision_of)
                        .eq('status', 'approved')
                        .eq('is_current', true)
                        .maybeSingle();
                    if (error) throw error;
                    original = data;
                }
                if (!original) throw new Error('La publicación original ya no está vigente.');

                revisionTargetId = original.id;
                vehicleSelect.value = original.vehicle;
                countryInput.value = original.country;
                updateModuleTypes();
                typeSelect.value = original.module_type;
                sourceSelect.value = '';
                renderFields(fieldsContainer, original.vehicle, original.module_type, {
                    ...module.content,
                    nombre: original.content.nombre
                });
                lockReplacementIdentity(true);
                priceInput.value = String(
                    module.price
                    ?? module.content?.precio_solicitado
                    ?? original.price
                    ?? ''
                );
                setStatus(submitStatus, `Proponiendo reemplazo de «${original.content.nombre}». El país y el nombre del módulo quedan bloqueados.`);
                moduleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
            } catch (error) {
                setStatus(submitStatus, `No se pudo preparar el reemplazo: ${error.message}`, true);
            } finally {
                refuteButton.disabled = false;
            }
        });
        content.append(editButton, refuteButton);
        card.append(content);

        const countryName = String(module.country || '').trim() || 'Sin país';
        const countryKey = normalizeCountry(countryName);
        const countryGroup = groupedModules[module.vehicle]?.get(countryKey) || { name: countryName, cards: [] };
        countryGroup.cards.push(card);
        groupedModules[module.vehicle]?.set(countryKey, countryGroup);
    });

    Object.entries(rejectedLists).forEach(([vehicle, list]) => {
        renderCountryGroups(list, 'rejected', vehicle, groupedModules[vehicle], 'No hay módulos rechazados para este país.');
    });
}

function renderReviewFields(container, module) {
    const contentContainer = document.createElement('div');
    contentContainer.className = 'formulario';
    const idPrefix = `revision-${module.id}`;
    const fields = moduleFields(module.vehicle, module.module_type, module.content);
    fields.forEach(field => contentContainer.append(createField(field, module.content[field.key], idPrefix)));
    const priceField = createField({
        key: 'price',
        label: 'Precio de producción (M)',
        type: 'number',
        required: true
    }, module.price ?? module.content?.precio_solicitado ?? module.content?.coste ?? '', idPrefix);
    priceField.querySelector('input').min = '0';
    priceField.querySelector('input').step = 'any';
    const commentField = createField({
        key: 'review_comment',
        label: 'Comentario de revisión',
        type: 'text'
    }, module.review_comment ?? '', idPrefix);
    commentField.querySelector('input').maxLength = 5000;
    container.replaceChildren(contentContainer, priceField, commentField);
}

function renderPendingModules() {
    pendingList.replaceChildren();
    pendingList.className = 'modulos-categorias';
    const categories = {
        naval: 'Barcos y submarinos',
        aircraft: 'Aviones',
        tank: 'Tanques y blindados',
        infantry: 'Divisiones'
    };
    const groupedModules = new Map(
        Object.keys(categories).map(vehicle => {
            const section = document.createElement('details');
            section.className = 'modulo-categoria-lista';
            const heading = document.createElement('summary');
            heading.textContent = categories[vehicle];
            const list = document.createElement('div');
            list.className = 'opciones-modulo';
            section.append(heading, list);
            pendingList.append(section);
            return [vehicle, { list, countries: new Map() }];
        })
    );

    pendingModules.forEach(module => {
        const card = document.createElement('details');
        card.className = 'opcion-modulo';
        const summary = document.createElement('summary');
        summary.append(Object.assign(document.createElement('strong'), {
            textContent: module.content.nombre
        }));
        summary.append(document.createTextNode(` · ${module.country} · ${typeLabel(module.vehicle, module.module_type)} · ${formatModuleDate(module.created_at, true)} · `));
        summary.append(createStatusBadge('pending', 'Pendiente'));
        card.append(summary);

        const content = document.createElement('div');
        content.className = 'plantilla-contenido';
        if (module.content.descripcion) {
            const description = document.createElement('p');
            description.className = 'inicio-descripcion';
            description.textContent = module.content.descripcion;
            content.append(description);
        }
        const statsGrid = createModuleStatsGrid(module);
        if (statsGrid) content.append(statsGrid);
        const editor = document.createElement('form');
        editor.addEventListener('submit', async event => {
            event.preventDefault();
            const reviewStatus = event.submitter?.dataset.status || 'approved';
            const priceInput = editor.querySelector('[name="price"]');
            if (reviewStatus === 'approved') priceInput.required = true;
            else priceInput.required = false;
            if (!editor.reportValidity()) return;

            let content;
            try {
                content = readContent(editor, module.vehicle, module.module_type);
            } catch (error) {
                setStatus(moderationStatus, error.message, true);
                return;
            }
            const priceValue = priceInput.value.trim();
            const price = priceValue ? Number(priceValue) : null;
            const comment = editor.querySelector('[name="review_comment"]').value.trim();
            const buttons = editor.querySelectorAll('[type="submit"]');
            buttons.forEach(button => { button.disabled = true; });
            try {
                const { error } = await supabase.rpc('review_custom_module', {
                    p_module_id: module.id,
                    p_status: reviewStatus,
                    p_content: content,
                    p_price: price,
                    p_review_comment: comment || null,
                    p_moderator_key: moderatorKey
                });
                if (error) throw error;
                setStatus(moderationStatus, 'Revisión guardada.');
                invalidateCountryData(module.country);
                await loadPendingModules();
                await refreshOpenCatalog();
                if (normalizeCountry(countryInput.value) === normalizeCountry(module.country)) {
                    await refreshSources();
                }
            } catch (error) {
                setStatus(moderationStatus, `No se pudo guardar la revisión: ${error.message}`, true);
            } finally {
                buttons.forEach(button => { button.disabled = false; });
            }
        });
        renderReviewFields(editor, module);
        const actions = document.createElement('div');
        actions.className = 'acciones';
        const approve = document.createElement('button');
        approve.type = 'submit';
        approve.dataset.status = 'approved';
        approve.className = 'btn btn-primary';
        approve.textContent = 'Aprobar';
        const reject = document.createElement('button');
        reject.type = 'submit';
        reject.dataset.status = 'rejected';
        reject.className = 'btn btn-secondary';
        reject.textContent = 'Rechazar';
        actions.append(approve, reject);
        editor.append(actions);
        content.append(editor);
        card.append(content);
        const vehicleGroup = groupedModules.get(module.vehicle);
        if (vehicleGroup) {
            const country = String(module.country || '').trim() || 'Sin país';
            const countryKey = normalizeCountry(country);
            const countryGroup = vehicleGroup.countries.get(countryKey) || { name: country, cards: [] };
            const countryModules = countryGroup.cards;
            countryModules.push(card);
            vehicleGroup.countries.set(countryKey, countryGroup);
        }
    });
    groupedModules.forEach(({ list, countries }) => {
        [...countries.values()]
            .sort((left, right) => left.name.localeCompare(right.name, 'es'))
            .forEach(({ name: country, cards }) => {
                const countrySection = document.createElement('details');
                countrySection.className = 'publicaciones-pais';
                countrySection.dataset.country = country;
                const countryHeading = document.createElement('summary');
                countryHeading.textContent = country;
                const countryList = document.createElement('div');
                countryList.className = 'opciones-modulo';
                countryList.append(createCountryMenuButton(country, () => {
                    economyMenu.show(country, Boolean(moderatorKey))
                        .catch(error => setStatus(moderationStatus, `No se pudo cargar la guía económica: ${error.message}`, true));
                }), ...cards);
                countrySection.append(countryHeading, countryList);
                list.append(countrySection);
            });
        if (!countries.size) {
            list.append(Object.assign(document.createElement('p'), {
                className: 'inicio-descripcion',
                textContent: pendingModules.length
                    ? 'No hay módulos pendientes en esta categoría.'
                    : 'No hay módulos pendientes de revisión.'
            }));
        }
    });
}

function invalidateCountryData(country) {
    const countryKey = normalizeCountry(country);
    approvedModules = approvedModules.filter(module => normalizeCountry(module.country) !== countryKey);
    rejectedModules = rejectedModules.filter(module => normalizeCountry(module.country) !== countryKey);
    approvedLegacyModules = approvedLegacyModules.filter(module => normalizeCountry(module.country) !== countryKey);
    approvedSourceCountries.delete(countryKey);
    Object.keys(approvedLists).forEach(vehicle => {
        catalogMetadata.delete(`approved:${vehicle}`);
        catalogMetadata.delete(`rejected:${vehicle}`);
    });
    ['approved', 'rejected', 'legacy'].forEach(status => {
        Object.keys(approvedLists).forEach(vehicle => countryContentCache.delete(catalogKey(status, vehicle, country)));
    });
    countryContentCache.delete(catalogKey('legacy', 'legacy', country));
}

async function refreshOpenCatalog() {
    const openCategories = [...document.querySelectorAll('details[data-catalog-status][open]')];
    if (!openCategories.length) {
        setStatus(catalogStatus, 'Abre una categoría para actualizar sus países y módulos.');
        return;
    }
    const results = await Promise.all(openCategories.map(async category => {
        const status = category.dataset.catalogStatus;
        const vehicle = category.dataset.catalogVehicle || 'legacy';
        try {
            await loadCategoryMetadata(status, vehicle, true);
            const openCountries = [...category.querySelectorAll('details[data-country][open]')];
            await Promise.all(openCountries.map(countryMenu =>
                loadCountryContent(status, vehicle, countryMenu.dataset.country, true)
            ));
            return true;
        } catch (error) {
            setStatus(catalogStatusElement(status), `No se pudo actualizar el catálogo: ${error.message}`, true);
            return false;
        }
    }));
    refreshCountryOptions();
    renderApprovedModules();
    renderRejectedModules();
    if (results.every(Boolean)) {
        setStatus(catalogStatus, 'Los menús abiertos se actualizaron.');
        setStatus(rejectedCatalogStatus, '');
        setStatus(legacyModulesStatus, '');
    }
}

async function loadPendingModules() {
    const { data, error } = await supabase.rpc('get_pending_custom_modules', {
        p_moderator_key: moderatorKey
    });
    if (error) throw error;
    pendingModules = Array.isArray(data) ? data : [];
    renderPendingModules();
}

document.querySelectorAll('details[data-catalog-status]').forEach(category => {
    category.addEventListener('toggle', () => {
        if (!category.open) return;
        const status = category.dataset.catalogStatus;
        const vehicle = category.dataset.catalogVehicle || 'legacy';
        loadCategoryMetadata(status, vehicle)
            .catch(error => setStatus(catalogStatusElement(status), `No se pudieron cargar los países: ${error.message}`, true));
    });
});

vehicleSelect.addEventListener('change', () => {
    revisionTargetId = null;
    lockReplacementIdentity(false);
    updateModuleTypes();
    refreshSources().catch(error => setStatus(submitStatus, error.message, true));
});
typeSelect.addEventListener('change', () => {
    revisionTargetId = null;
    lockReplacementIdentity(false);
    refreshSources().catch(error => setStatus(submitStatus, error.message, true));
});
countryInput.addEventListener('change', () => {
    revisionTargetId = null;
    lockReplacementIdentity(false);
    refreshSources().catch(error => setStatus(submitStatus, error.message, true));
});
countryFilter.addEventListener('change', () => {
    renderApprovedModules();
    renderRejectedModules();
});
sourceSelect.addEventListener('change', () => {
    const source = sourcesByKey.get(sourceSelect.value);
    // Al copiar un arma de división se vuelve a mapear al shape de armamento de
    // tanque para que peso y espacios de pieza queden vacíos y se rellenen a mano.
    const content = sourceSelect.value.startsWith('weapon:')
        ? contenidoArmamentoDesdeArma(source || {})
        : (source || {});
    renderFields(fieldsContainer, vehicleSelect.value, typeSelect.value, content);
    if (sourceSelect.value.startsWith('approved:')) {
        lockReplacementIdentity(false);
        const module = approvedModules.find(item => item.id === sourceSelect.value.slice('approved:'.length));
        if (module) {
            revisionTargetId = null;
            countryInput.value = module.country;
            priceInput.value = module.price !== null && module.price !== undefined
                ? String(module.price)
                : String(module.content?.coste ?? module.content?.costo ?? '');
        }
    } else if (sourceSelect.value.startsWith('weapon:') && source) {
        revisionTargetId = null;
        lockReplacementIdentity(false);
        priceInput.value = source.coste !== null && source.coste !== undefined
            ? String(source.coste)
            : '';
    } else if (!sourceSelect.value) {
        revisionTargetId = null;
        lockReplacementIdentity(false);
    } else {
        revisionTargetId = null;
        lockReplacementIdentity(false);
    }
});

moduleForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!moduleForm.reportValidity()) return;
    const price = Number(priceInput.value);
    if (!Number.isFinite(price) || price < 0) {
        priceInput.setCustomValidity('Ingresa un precio válido igual o mayor que cero.');
        priceInput.reportValidity();
        priceInput.setCustomValidity('');
        return;
    }
    let content;
    try {
        content = readContent(fieldsContainer, vehicleSelect.value, typeSelect.value);
    } catch (error) {
        setStatus(submitStatus, error.message, true);
        return;
    }
    const button = moduleForm.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const proposedContent = {
            ...content,
            precio_solicitado: price
        };
        const { error } = await supabase.from('custom_modules').insert({
            vehicle: vehicleSelect.value,
            module_type: typeSelect.value,
            country: countryInput.value.trim().toLocaleUpperCase('es'),
            content: proposedContent,
            price: null,
            revision_of: revisionTargetId
        });
        if (error) throw error;
        setStatus(submitStatus, 'Módulo enviado a moderación; aparecerá en el generador del país cuando sea aprobado.');
        sourceSelect.value = '';
        revisionTargetId = null;
        lockReplacementIdentity(false);
        priceInput.value = '';
        renderFields(fieldsContainer, vehicleSelect.value, typeSelect.value);
    } catch (error) {
        setStatus(submitStatus, `No se pudo enviar el módulo: ${error.message}`, true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById('limpiar-modulo').addEventListener('click', () => {
    revisionTargetId = null;
    lockReplacementIdentity(false);
    window.setTimeout(() => {
        updateModuleTypes();
        refreshSources().catch(error => setStatus(submitStatus, error.message, true));
    });
});
document.getElementById('actualizar-catalogo').addEventListener('click', () => {
    refreshOpenCatalog()
        .catch(error => setStatus(catalogStatus, `No se pudo actualizar el catálogo: ${error.message}`, true));
});

const moderatorAccess = document.getElementById('acceso-moderacion');
const moderatorToggle = document.getElementById('mostrar-acceso-moderacion');
moderatorToggle.addEventListener('click', () => {
    moderatorAccess.hidden = !moderatorAccess.hidden;
    moderatorToggle.setAttribute('aria-expanded', String(!moderatorAccess.hidden));
});
document.getElementById('formulario-acceso-moderacion').addEventListener('submit', async event => {
    event.preventDefault();
    const key = document.getElementById('clave-moderador-modulos').value;
    try {
        const { data, error } = await supabase.rpc('check_moderator_key', { p_moderator_key: key });
        if (error) throw error;
        if (!data) {
            setStatus(moderationStatus, 'La clave de moderador no es válida.', true);
            return;
        }
        moderatorKey = key;
        await loadPendingModules();
        moderationPanel.hidden = false;
        setStatus(moderationStatus, 'Acceso de moderador habilitado.');
    } catch (error) {
        moderatorKey = '';
        setStatus(moderationStatus, `No se pudo validar el acceso o cargar la cola: ${error.message}`, true);
    }
});
document.getElementById('cerrar-moderacion-modulos').addEventListener('click', () => {
    moderatorKey = '';
    pendingModules = [];
    pendingList.replaceChildren();
    moderationPanel.hidden = true;
    document.getElementById('clave-moderador-modulos').value = '';
    setStatus(moderationStatus, 'Acciones de moderación ocultas.');
    economyMenu.hide();
});

const params = new URLSearchParams(window.location.search);
if (['tank', 'aircraft', 'naval', 'infantry'].includes(params.get('vehicle'))) {
    vehicleSelect.value = params.get('vehicle');
}
updateModuleTypes();
if (vehicleTypeOptions(vehicleSelect.value).some(([type]) => type === params.get('type'))) {
    typeSelect.value = params.get('type');
}

Promise.all([loadBuiltInSources()])
    .then(() => refreshSources())
    .catch(error => setStatus(submitStatus, `No se pudieron cargar las fuentes de módulos: ${error.message}`, true));
