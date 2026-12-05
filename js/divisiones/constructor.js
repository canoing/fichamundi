let catalogoDivisiones = null;
let regimientosDivision = [];
let apoyosDivision = [];
let armasDivision = [];
let armasPersonalizadasAprobadas = [];
let nivelesInvestigacionDivision = { medicina: null, ingenieria: null };
let estadoInvestigacionDivision = '';
const MAX_APOYOS_DIVISION = 4;
// Plantillas de tanques aprobadas en plantillas.html, disponibles como
// vehículos para los regimientos motorizados y blindados.
let vehiculosAprobados = [];

/* ============================================================
   VEHÍCULOS (PLANTILLAS DE TANQUE APROBADAS)
   Los regimientos compatibles pueden elegir un vehículo aprobado en
   plantillas.html y usar sus estadísticas ya calculadas.
   ============================================================ */

// Detecta si una plantilla es un tanque y devuelve sus estadísticas.
function extraerVehiculoPlantilla(template) {
    const content = template?.content;
    if (!content || typeof content !== 'object') return null;
    const esTanque = typeof template.file_name === 'string' && template.file_name.startsWith('tanque-')
        || Boolean(content.modulos_seleccionados?.chasis)
        || Boolean(content.componentes_seleccionados?.chasis);
    if (!esTanque) return null;

    const stats = content.estadisticas || content.comprobante_modulos || {};
    const info = content.informacion_general || {};
    return {
        id: template.id,
        nombre: content.titulo || info.nombre || template.file_name,
        pais: template.country,
        hp: numeroSeguro(stats.hp),
        ataque: numeroSeguro(stats.ataque),
        defensa: numeroSeguro(stats.defensa),
        velocidad: numeroSeguro(stats.velocidad),
        coste: numeroSeguro(stats.coste)
    };
}

// Busca un vehículo aprobado por id.
function buscarVehiculoAprobado(id) {
    if (!id) return null;
    return vehiculosAprobados.find(vehiculo => vehiculo.id === id) || null;
}

function tipoPermiteVehiculo(tipo) {
    return Boolean(tipo?.permite_chasis || tipo?.permite_vehiculo);
}

function numeroSeguro(valor) {
    const numero = typeof valor === 'string' ? Number(valor.replace(',', '.')) : Number(valor);
    return Number.isFinite(numero) ? numero : 0;
}

function escaparHtml(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, caracter => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[caracter]);
}

function extraerArmasDivision(datos) {
    const armas = [];
    const agregar = (entrada) => {
        if (!entrada || typeof entrada !== 'object') return;
        const informacion = entrada.seccion_1_informacion_general || {};
        const estadisticas = entrada.seccion_2_estadisticas_primarias || {};
        const nombre = entrada.nombre || entrada.Nombre || entrada.nombre_del_arma || informacion.nombre_del_arma;
        if (!nombre) return;
        armas.push({
            id_arma: entrada.id_arma || `arma-${armas.length}-${String(nombre).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            tipo_ficha: entrada.tipo_ficha || datos.tipo_ficha || 'Arma personalizada',
            nombre: String(nombre).trim(),
            hp_a_regimiento: numeroSeguro(entrada.hp_a_regimiento ?? entrada.hp ?? estadisticas.hp_a_regimiento),
            ataque: numeroSeguro(entrada.ataque ?? entrada.Ataque ?? estadisticas.ataque ?? entrada.buffs?.atk),
            defensa: numeroSeguro(entrada.defensa ?? entrada.Defensa ?? estadisticas.defensa ?? entrada.buffs?.def),
            nivel_tech_tree: numeroSeguro(entrada.nivel_tech_tree ?? entrada.nivel_tech ?? estadisticas.nivel_tech_tree),
            mov_propio: numeroSeguro(entrada.mov_propio ?? entrada.mov_arma),
            sup_costo: numeroSeguro(entrada.sup_costo ?? entrada.sup_arma),
            precio: numeroSeguro(entrada.precio ?? entrada.price ?? entrada.coste ?? entrada.costo),
            penetracion: numeroSeguro(entrada.penetracion ?? entrada.penetracion_arma)
        });
    };

    if (Array.isArray(datos)) {
        datos.forEach(agregar);
    } else if (datos && Array.isArray(datos.armas)) {
        datos.armas.forEach(agregar);
    } else if (datos && Array.isArray(datos.armamentos)) {
        datos.armamentos.forEach(agregar);
    } else if (datos && Array.isArray(datos.ejemplo_armas_equipables)) {
        datos.ejemplo_armas_equipables.forEach(agregar);
    } else {
        agregar(datos);
    }

    return armas;
}

function resolverTipoDivision(guardado, tipos) {
    const tipoGuardado = String(guardado || '');
    return Object.entries(tipos).find(([id, tipo]) =>
        id === tipoGuardado || tipo.nombre === tipoGuardado
    )?.[0] || tipoGuardado;
}

function resolverArmaDivision(guardado) {
    if (!guardado || typeof guardado !== 'object') return null;
    return armasDivision.find(arma =>
        (guardado.id_arma && arma.id_arma === guardado.id_arma)
        || (guardado.id && arma.id_arma === guardado.id)
        || (guardado.nombre && arma.nombre === guardado.nombre)
    ) || null;
}

if (typeof window !== 'undefined') {
    window.cargarActualizacionPlantilla = function () {
        const content = window.contextoActualizacionPlantilla?.content;
        const ficha = content?.ficha_unidad;
        if (!ficha || !catalogoDivisiones) return;

        const info = ficha.informacion_general || {};
        document.getElementById('nombre-unidad').value = info.nombre_unidad || content.titulo || '';
        document.getElementById('pais-operador').value = window.contextoActualizacionPlantilla.country || info.pais_operador || '';
        document.getElementById('tipo-unidad').value = info.tipo_unidad || '';
        const description = document.getElementById('descripcion');
        if (description) description.value = content.descripcion || '';

        regimientosDivision = (ficha.regimientos_principales || []).map(regimiento => {
            const tipo = resolverTipoDivision(regimiento.tipo_regimiento, catalogoDivisiones.regimientos_principales);
            const arma = resolverArmaDivision(regimiento.arma_equipada);
            return {
                tipo_regimiento: tipo,
                arma_equipada: arma,
                vehiculo_id: regimiento.vehiculo?.plantilla_id || null,
                mov_arma: numeroSeguro(regimiento.mov_arma ?? arma?.mov_propio),
                sup_arma: numeroSeguro(regimiento.sup_arma ?? arma?.sup_costo)
            };
        });
        apoyosDivision = (ficha.batallones_apoyo || []).map(apoyo => ({
            ...apoyo,
            tipo_apoyo: resolverTipoDivision(apoyo.tipo_apoyo, catalogoDivisiones.batallones_apoyo),
            arma_antitanque: resolverArmaDivision(apoyo.arma_o_equipo_asignado)
        }));
        if (!regimientosDivision.length) agregarRegimiento();
        renderizarConstructor();
        document.dispatchEvent(new CustomEvent('division:buscar-investigaciones', {
            detail: { pais: document.getElementById('pais-operador').value }
        }));
    };
}

function calcularEstadisticasDivision(regimientos, apoyos, catalogo) {
    const tiposRegimiento = catalogo.regimientos_principales || {};
    const tiposApoyo = catalogo.batallones_apoyo || {};
    let hp = 0;
    let ataque = 0;
    let defensa = 0;
    let suministros = 0;
    let coste = 0;
    const movimientos = [];
    const habilidades = [];
    let cantidadMontanistas = 0;

    (regimientos || []).forEach(regimiento => {
        const tipo = tiposRegimiento[regimiento.tipo_regimiento];
        if (!tipo) return;

        const armaSeleccionada = regimiento.arma_equipada || {};
        const arma = tipo.arma_permitida === 'fusil' && !armaEsFusil(armaSeleccionada)
            ? {}
            : armaSeleccionada;

        // Los regimientos con vehículo aprobado suman sus estadísticas a las
        // del tipo de regimiento.
        const vehiculo = tipoPermiteVehiculo(tipo) ? buscarVehiculoAprobado(regimiento.vehiculo_id) : null;

        const penalizacionHpArma = regimiento.arma_equipada && arma === armaSeleccionada
            && tipo.arma_permitida === 'fusil'
            ? numeroSeguro(tipo.hp_penalty_arma)
            : 0;
        const hpRegimiento = numeroSeguro(tipo.hp_base) + numeroSeguro(arma.hp_a_regimiento) + (vehiculo ? vehiculo.hp : 0);
        hp += penalizacionHpArma ? Math.max(1, hpRegimiento - penalizacionHpArma) : hpRegimiento;
        ataque += numeroSeguro(tipo.atk_base) + numeroSeguro(tipo.buffs?.atk_bonus) + numeroSeguro(arma.ataque) + (vehiculo ? vehiculo.ataque : 0);
        defensa += numeroSeguro(tipo.def_base) + numeroSeguro(tipo.buffs?.def_bonus) + numeroSeguro(arma.defensa) + (vehiculo ? vehiculo.defensa : 0);
        coste += numeroSeguro(arma.precio ?? arma.coste ?? arma.costo) + (vehiculo ? vehiculo.coste : 0);
        if (tipo.buffs?.atk_bonus_vs_units) {
            habilidades.push(`+${numeroSeguro(tipo.buffs.atk_bonus_vs_units)} ATK contra unidades (${tipo.nombre})`);
        }
        if (tipo.habilidad_pasiva?.rango_atk) {
            habilidades.push(`Rango de ataque: ${tipo.habilidad_pasiva.rango_atk}`);
        }

        if (tipo.sup_depende_de_arma) suministros += numeroSeguro(regimiento.sup_arma);
        else suministros += numeroSeguro(tipo.sup_base);

        if (tipo.mov_depende_de_arma) {
            movimientos.push(vehiculo ? vehiculo.velocidad : numeroSeguro(regimiento.mov_arma));
        } else if (tipo.mov_base !== null && tipo.mov_base !== undefined) {
            movimientos.push(numeroSeguro(tipo.mov_base));
        }

        if (regimiento.tipo_regimiento === 'montanistas') cantidadMontanistas += 1;
        if (tipo.habilidad_pasiva?.ignora_def_ametralladoras) {
            habilidades.push('Ignora la defensa otorgada por ametralladoras enemigas');
        }
    });

    let bonusMovimiento = 0;
    (apoyos || []).forEach(apoyo => {
        const tipo = tiposApoyo[apoyo.tipo_apoyo];
        if (!tipo) return;
        const buffs = tipo.buffs || {};
        hp += numeroSeguro(tipo.hp_base);
        ataque += numeroSeguro(buffs.atk_bonus) + numeroSeguro(buffs.atk);
        if (apoyo.tipo_apoyo === 'antitanque') {
            ataque += numeroSeguro(apoyo.arma_antitanque?.ataque);
        }
        defensa += numeroSeguro(buffs.def_bonus);
        defensa += numeroSeguro(tipo.def_base);
        if (tipo.mov_base !== null && tipo.mov_base !== undefined) {
            movimientos.push(numeroSeguro(tipo.mov_base));
        }
        if (apoyo.tipo_apoyo === 'logistica') {
            suministros -= calcularReduccionLogistica(apoyo);
        } else {
            suministros += numeroSeguro(tipo.sup_costo);
        }
        hp += numeroSeguro(buffs.hp_bonus_base);
        bonusMovimiento += numeroSeguro(buffs.mov_bonus_global);

        if (buffs.atk_trincheras) {
            habilidades.push(`+${numeroSeguro(buffs.atk_trincheras)} ATK en trincheras (${tipo.nombre})`);
        }
        const ataqueFortificacion = buffs.fortificación_atk ?? buffs.fortificacion_atk;
        if (ataqueFortificacion) {
            const armasPermitidas = tipo.armas_fortificacion_permitidas;
            const requisito = Array.isArray(armasPermitidas) ? ` con ${armasPermitidas.join(', ')}` : '';
            habilidades.push(`${numeroSeguro(ataqueFortificacion)} ATK contra fortificaciones${requisito} (${tipo.nombre})`);
        }
        if (buffs.ignora_debuff_fortificaciones) {
            habilidades.push(`Ignora penalizadores defensivos de fortificaciones (${tipo.nombre})`);
        }
        if (buffs.ignora_fortificaciones) {
            habilidades.push(`Ignora todas las fortificaciones (${tipo.nombre})`);
        }
        if (buffs.reduccion_def_enemiga) {
            habilidades.push(`Reduce la DEF enemiga ${buffs.reduccion_def_enemiga}`);
        }
        const modificadorArma = numeroSeguro(buffs.atk_modificador);
        const modificadorDefensaArma = numeroSeguro(buffs.def_modificador);
        if (modificadorArma || modificadorDefensaArma) {
            const armasEquipadas = (regimientos || []).filter(regimiento => regimiento.arma_equipada).length;
            ataque += modificadorArma * armasEquipadas;
            defensa += modificadorDefensaArma * armasEquipadas;
        }

        const terrenos = tipo.habilidad_pasiva?.ignora_debuff_mov_terrenos;
        if (Array.isArray(terrenos) && terrenos.length) {
            habilidades.push(`Ingenieros: ignora penalizadores de MOV en ${terrenos.join(', ')}`);
        }
        if (apoyo.tipo_apoyo === 'reconocimiento') {
            habilidades.push(' +1 MOV en todos los terrenos (Reconocimiento)'.trim());
        }
        if (apoyo.tipo_apoyo === 'antitanque') {
            habilidades.push('Especializada en neutralizar blindados enemigos (Antitanque)');
        }
    });

    if (regimientos?.length > 0 && cantidadMontanistas / regimientos.length >= 0.5) {
        habilidades.push('Ignora penalizadores de MOV en montaña y colinas (50% o más de Montañistas)');
    }

    if (movimientos.length) {
        return {
            HP: hp,
            ATK: ataque,
            DEF: defensa,
            MOV: Math.max(0, Math.min(...movimientos) + bonusMovimiento),
            SUP: Math.max(0, suministros),
            coste,
            habilidades_especiales: [...new Set(habilidades)]
        };
    }

    return {
        HP: hp,
        ATK: ataque,
        DEF: defensa,
        MOV: 0,
        SUP: Math.max(0, suministros),
        coste,
        habilidades_especiales: [...new Set(habilidades)]
    };
}

function calcularNSTDivision(regimientos, catalogo, apoyos = []) {
    const niveles = new Map();
    (regimientos || []).forEach((regimiento, indice) => {
        const arma = regimiento.arma_equipada;
        if (!arma) return;
        const nivel = Math.max(0, Math.floor(numeroSeguro(arma.nivel_tech_tree)));
        const tipo = catalogo?.regimientos_principales?.[regimiento.tipo_regimiento];
        if (!tipo) return;
        if (nivel <= 0) return;
        const nombreArma = String(arma.nombre || arma.nombre_del_arma || 'Arma de infantería');
        const clave = `${nivel}|${nombreArma}`;
        if (!niveles.has(clave)) {
            niveles.set(clave, {
                arma: nombreArma,
                nivel_tecnologico: nivel,
                companias_afectadas: []
            });
        }
        niveles.get(clave).companias_afectadas.push(
            `Regimiento ${indice + 1} (${tipo.nombre || regimiento.tipo_regimiento})`
        );
    });

    const armas = [...niveles.values()].sort((a, b) =>
        b.nivel_tecnologico - a.nivel_tecnologico || a.arma.localeCompare(b.arma, 'es')
    );

    const apoyosTecnologicos = [];
    (apoyos || []).forEach((apoyo, indice) => {
        const tipo = catalogo?.batallones_apoyo?.[apoyo.tipo_apoyo];
        if (!tipo) return;

        let tecnologia = null;
        let nivel = 0;
        if (apoyo.tipo_apoyo === 'hospital_campana') {
            tecnologia = 'Medicina moderna';
            nivel = obtenerNivelTecnologico(apoyo, 'medicina').nivel;
        } else if (apoyo.tipo_apoyo === 'mantenimiento') {
            tecnologia = 'Ingeniería';
            nivel = obtenerNivelTecnologico(apoyo, 'ingenieria').nivel;
        } else if (apoyo.tipo_apoyo === 'logistica') {
            tecnologia = 'Ingeniería';
            const nivelIngenieria = nivelesInvestigacionDivision.ingenieria;
            nivel = Number.isInteger(nivelIngenieria)
                ? nivelIngenieria
                : Math.floor(numeroSeguro(apoyo.nivel_ingenieria_manual));
        }

        nivel = Math.max(0, Math.min(3, Math.floor(numeroSeguro(nivel))));
        if (!tecnologia || nivel <= 0) return;
        apoyosTecnologicos.push({
            compania_afectada: `Apoyo ${indice + 1} (${tipo.nombre || apoyo.tipo_apoyo})`,
            tecnologia,
            nivel_tecnologico: nivel
        });
    });

    const todosLosNiveles = [
        ...armas.map(entrada => entrada.nivel_tecnologico),
        ...apoyosTecnologicos.map(entrada => entrada.nivel_tecnologico)
    ];
    return {
        niveles_no_sumados: true,
        nivel_mas_alto: todosLosNiveles.reduce((maximo, nivel) =>
            Math.max(maximo, nivel), 0),
        armas,
        apoyos: apoyosTecnologicos
    };
}

function crearFichaDivision(informacion, regimientos, apoyos, catalogo) {
    const estadisticas = calcularEstadisticasDivision(regimientos, apoyos, catalogo);
    const NST = calcularNSTDivision(regimientos, catalogo, apoyos);
    return {
        titulo: informacion.nombre_unidad,
        version: '1920 (Gran Guerra)',
        NST,
        ficha_unidad: {
            informacion_general: {
                nombre_unidad: informacion.nombre_unidad,
                pais_operador: informacion.pais_operador,
                tipo_unidad: informacion.tipo_unidad
            },
            regimientos_principales: regimientos.map((regimiento, indice) => {
                const tipo = catalogo.regimientos_principales[regimiento.tipo_regimiento];
                const vehiculo = tipoPermiteVehiculo(tipo) ? buscarVehiculoAprobado(regimiento.vehiculo_id) : null;
                return {
                    slot: indice + 1,
                    tipo_regimiento: tipo?.nombre || regimiento.tipo_regimiento,
                    arma_equipada: regimiento.arma_equipada || null,
                    ...(vehiculo
                        ? {
                            vehiculo: {
                                plantilla_id: vehiculo.id,
                                nombre: vehiculo.nombre,
                                pais: vehiculo.pais,
                                hp: vehiculo.hp,
                                ataque: vehiculo.ataque,
                                defensa: vehiculo.defensa,
                                velocidad: vehiculo.velocidad,
                                coste: vehiculo.coste
                            }
                        }
                        : {}),
                    ...(regimiento.mov_arma !== undefined ? { mov_arma: numeroSeguro(regimiento.mov_arma) } : {}),
                    ...(regimiento.sup_arma !== undefined ? { sup_arma: numeroSeguro(regimiento.sup_arma) } : {})
                };
            }),
            batallones_apoyo: apoyos.map((apoyo, indice) => ({
                slot: indice + 1,
                tipo_apoyo: catalogo.batallones_apoyo[apoyo.tipo_apoyo]?.nombre || apoyo.tipo_apoyo,
                arma_o_equipo_asignado: apoyo.tipo_apoyo === 'antitanque' ? apoyo.arma_antitanque || null : null,
                ...(apoyo.tipo_apoyo === 'logistica' ? { reduccion_sup_tecnologica: calcularReduccionLogistica(apoyo) } : {}),
                ...(['hospital_campana', 'mantenimiento'].includes(apoyo.tipo_apoyo)
                    ? {
                        nivel_tecnologico: obtenerNivelTecnologico(apoyo, apoyo.tipo_apoyo === 'hospital_campana' ? 'medicina' : 'ingenieria').nivel,
                        origen_nivel_tecnologico: obtenerNivelTecnologico(
                            apoyo,
                            apoyo.tipo_apoyo === 'hospital_campana' ? 'medicina' : 'ingenieria'
                        ).automatico ? 'investigacion' : 'manual'
                    }
                    : {})
            }))
        },
        estadisticas_acumuladas: estadisticas
    };
}

function obtenerNivelTecnologico(apoyo, tecnologia) {
    const nivelInvestigado = nivelesInvestigacionDivision[tecnologia];
    const automatico = Number.isInteger(nivelInvestigado);
    const campoManual = tecnologia === 'medicina' ? 'nivel_medicina_manual' : 'nivel_ingenieria_manual';
    const nivel = automatico ? nivelInvestigado : numeroSeguro(apoyo[campoManual]);
    return { nivel: Math.max(0, Math.min(3, Math.floor(nivel))), automatico };
}

function calcularReduccionLogistica(apoyo, nivelInvestigado = nivelesInvestigacionDivision.ingenieria) {
    if (Number.isInteger(nivelInvestigado)) {
        return Math.max(1, 1 + Math.max(0, Math.min(3, nivelInvestigado)));
    }
    return Math.max(1, numeroSeguro(apoyo.reduccion_sup ?? apoyo.reduccion_sup_tecnologica) || 1);
}

async function cargarCatalogoDivision() {
    const [respuestaUnidad, respuestaPlantilla] = await Promise.all([
        fetch('../data/referencias/divi/unida.json'),
        fetch('../data/referencias/divisiones.json')
    ]);
    if (!respuestaUnidad.ok || !respuestaPlantilla.ok) throw new Error('No se pudieron cargar los datos de divisiones.');
    const [catalogo, plantilla] = await Promise.all([respuestaUnidad.json(), respuestaPlantilla.json()]);
    catalogoDivisiones = catalogo;
    armasDivision = [...armasPersonalizadasAprobadas];
    document.getElementById('version-plantilla').textContent = `${plantilla.titulo} · ${plantilla.version}`;
    agregarRegimiento();
    renderizarConstructor();
}

function opcionesTiposRegimiento(seleccionado) {
    return Object.entries(catalogoDivisiones.regimientos_principales).map(([id, tipo]) =>
        `<option value="${escaparHtml(id)}" ${id === seleccionado ? 'selected' : ''}>${escaparHtml(tipo.nombre)}</option>`
    ).join('');
}

function opcionesVehiculos(seleccionado) {
    if (!vehiculosAprobados.length) {
        return '<option value="">No hay vehículos aprobados</option>';
    }
    return '<option value="">Sin vehículo</option>' + vehiculosAprobados.map(vehiculo =>
        `<option value="${escaparHtml(vehiculo.id)}" ${vehiculo.pais ? `data-pais-modulo="${escaparHtml(vehiculo.pais)}"` : ''} ${vehiculo.id === seleccionado ? 'selected' : ''}>${escaparHtml(vehiculo.nombre)}${vehiculo.pais ? ` · ${escaparHtml(vehiculo.pais)}` : ''} · HP ${vehiculo.hp}, ATK ${vehiculo.ataque}, DEF ${vehiculo.defensa}, MOV ${vehiculo.velocidad} · ${vehiculo.coste} M</option>`
    ).join('');
}

function armaEsFusil(arma) {
    return /fusil|rifle/i.test(`${arma?.tipo_ficha || ''} ${arma?.nombre || ''}`);
}

function renderizarRegimientos() {
    const contenedor = document.getElementById('regimientos-container');
    contenedor.innerHTML = regimientosDivision.map((regimiento, indice) => {
        const tipo = catalogoDivisiones.regimientos_principales[regimiento.tipo_regimiento];
        const permiteVehiculo = tipoPermiteVehiculo(tipo);
        const vehiculoReemplazaArma = Boolean(tipo.permite_chasis);
        const armasDisponibles = tipo.arma_permitida === 'fusil'
            ? armasDivision.filter(armaEsFusil)
            : armasDivision;
        const opcionesArmas = '<option value="">Sin arma</option>' + armasDisponibles.map(arma =>
            `<option value="${escaparHtml(arma.id_arma)}" ${arma.pais_modulo ? `data-pais-modulo="${escaparHtml(arma.pais_modulo)}"` : ''} ${regimiento.arma_equipada?.id_arma === arma.id_arma ? 'selected' : ''}>${escaparHtml(arma.nombre)}${arma.pais_modulo ? ` · ${escaparHtml(arma.pais_modulo)}` : ''} · ATK ${arma.ataque}, DEF ${arma.defensa} · ${numeroSeguro(arma.precio)} M</option>`
        ).join('');
        return `<article class="opcion-modulo">
            <div class="modulo-topline"><strong>Regimiento ${indice + 1}</strong>
                <button type="button" class="btn btn-secondary" data-duplicar-regimiento="${indice}" ${regimientosDivision.length >= 16 ? 'disabled' : ''} aria-label="Duplicar configuración del regimiento ${indice + 1}">Duplicar configuración</button>
                <button type="button" class="btn btn-secondary" data-quitar-regimiento="${indice}" ${regimientosDivision.length <= 1 ? 'disabled' : ''} aria-label="Quitar regimiento ${indice + 1}">Quitar</button>
            </div>
            <div class="formulario">
                <div class="campo"><label for="tipo-regimiento-${indice}">Tipo de regimiento</label>
                    <select id="tipo-regimiento-${indice}" data-regimiento="${indice}" data-campo="tipo_regimiento">${opcionesTiposRegimiento(regimiento.tipo_regimiento)}</select>
                </div>
                ${!vehiculoReemplazaArma ? `<div class="campo"><label for="arma-regimiento-${indice}">Arma equipada</label>
                    <select id="arma-regimiento-${indice}" data-regimiento="${indice}" data-campo="arma_equipada">${opcionesArmas}</select>
                </div>` : ''}
                ${permiteVehiculo ? `<div class="campo"><label for="vehiculo-regimiento-${indice}">Tanque o vehículo aprobado</label>
                    <select id="vehiculo-regimiento-${indice}" data-regimiento="${indice}" data-campo="vehiculo_id">${opcionesVehiculos(regimiento.vehiculo_id)}</select>
                </div>` : ''}
                <p class="inicio-descripcion">Base: ${tipo.sup_base ?? 'SUP por arma'} SUP · ${tipo.mov_base ?? 'MOV por arma'} MOV · ${tipo.hp_base} HP · ${tipo.atk_base || 0} ATK · ${tipo.def_base || 0} DEF</p>
            </div>
        </article>`;
    }).join('');
}

function renderizarApoyos() {
    const contenedor = document.getElementById('apoyos-container');
    contenedor.innerHTML = apoyosDivision.map((apoyo, indice) => {
        const tipo = catalogoDivisiones.batallones_apoyo[apoyo.tipo_apoyo];
        let extra = '';
        if (apoyo.tipo_apoyo === 'logistica') {
            const nivelIngenieria = nivelesInvestigacionDivision.ingenieria;
            const reduccion = calcularReduccionLogistica(apoyo);
            extra = `<div class="campo"><label for="logistica-${indice}">Reducción total de SUP</label>
                <input id="logistica-${indice}" type="number" min="1" step="1" value="${reduccion}" data-apoyo="${indice}" data-campo="reduccion_sup" ${Number.isInteger(nivelIngenieria) ? 'disabled' : ''}>
                <small>${Number.isInteger(nivelIngenieria) ? `Ingeniería ${nivelIngenieria}: reduce ${reduccion} SUP.` : 'Sin nivel de Ingeniería investigado; ajuste manual (base: 1 SUP).'}</small>
            </div>`;
        } else if (['hospital_campana', 'mantenimiento'].includes(apoyo.tipo_apoyo)) {
            const tecnologia = apoyo.tipo_apoyo === 'hospital_campana' ? 'medicina' : 'ingenieria';
            const nombreTecnologia = tecnologia === 'medicina' ? 'Medicina moderna' : 'Ingeniería';
            const nivel = obtenerNivelTecnologico(apoyo, tecnologia);
            extra = `<div class="campo"><label for="nivel-apoyo-${indice}">Nivel manual de ${nombreTecnologia} (0-3)</label>
                <input id="nivel-apoyo-${indice}" type="number" min="0" max="3" step="1" value="${numeroSeguro(apoyo[`nivel_${tecnologia}_manual`])}" data-apoyo="${indice}" data-campo="nivel_${tecnologia}_manual" ${nivel.automatico ? 'disabled' : ''}>
                <small>${nivel.automatico ? `Nivel ${nivel.nivel} registrado en NST; no modifica el HP acumulado.` : 'Nivel manual registrado en NST; no modifica el HP acumulado.'}</small>
            </div>`;
        } else if (apoyo.tipo_apoyo === 'antitanque') {
            extra = `<div class="campo"><label for="arma-antitanque-${indice}">Arma antitanque asignada</label>
                <select id="arma-antitanque-${indice}" data-apoyo="${indice}" data-campo="arma_antitanque">
                    <option value="">Sin arma asignada</option>
                    ${armasDivision.map(arma => `<option value="${escaparHtml(arma.id_arma)}" ${apoyo.arma_antitanque?.id_arma === arma.id_arma ? 'selected' : ''}>${escaparHtml(arma.nombre)}${arma.pais_modulo ? ` · ${escaparHtml(arma.pais_modulo)}` : ''} · ATK ${numeroSeguro(arma.ataque)}${numeroSeguro(arma.penetracion) ? ` · PEN ${numeroSeguro(arma.penetracion)}` : ''}</option>`).join('')}
                </select>
                <small id="penetracion-antitanque-${indice}">${apoyo.arma_antitanque?.penetracion
                    ? `Penetración: ${numeroSeguro(apoyo.arma_antitanque.penetracion)}`
                    : 'Sin penetración registrada'}</small>
            </div>`;
        }
        return `<article class="opcion-modulo">
            <div class="modulo-topline"><strong>Apoyo ${indice + 1}</strong>
                <button type="button" class="btn btn-secondary" data-quitar-apoyo="${indice}" aria-label="Quitar apoyo ${indice + 1}">Quitar</button>
            </div>
            <div class="formulario"><div class="campo"><label for="tipo-apoyo-${indice}">Batallón</label>
                <select id="tipo-apoyo-${indice}" data-apoyo="${indice}" data-campo="tipo_apoyo">${Object.entries(catalogoDivisiones.batallones_apoyo).map(([id, item]) => `<option value="${escaparHtml(id)}" ${id === apoyo.tipo_apoyo ? 'selected' : ''}>${escaparHtml(item.nombre)}</option>`).join('')}</select>
            </div>${extra}<p class="inicio-descripcion">${escaparHtml(tipo.descripcion)} · ${tipo.sup_costo < 0 ? `Reducción base: ${Math.abs(tipo.sup_costo)} SUP` : `Consumo: ${tipo.sup_costo} SUP`}</p></div>
        </article>`;
    }).join('');
}

function renderizarConstructor() {
    renderizarRegimientos();
    renderizarApoyos();
    document.getElementById('contador-regimientos').textContent = `${regimientosDivision.length} / 16`;
    document.getElementById('contador-apoyos').textContent = `${apoyosDivision.length} / ${MAX_APOYOS_DIVISION}`;
    document.getElementById('btn-agregar-regimiento').disabled = regimientosDivision.length >= 16;
    document.getElementById('btn-agregar-apoyo').disabled = apoyosDivision.length >= MAX_APOYOS_DIVISION;
    const estadoInvestigacion = document.getElementById('estado-investigaciones-division');
    estadoInvestigacion.textContent = estadoInvestigacionDivision;
    estadoInvestigacion.hidden = !estadoInvestigacionDivision;
    actualizarEstadisticas();
}

function actualizarEstadisticas() {
    const estadisticas = calcularEstadisticasDivision(regimientosDivision, apoyosDivision, catalogoDivisiones);
    document.getElementById('hp-total').textContent = estadisticas.HP;
    document.getElementById('atk-total').textContent = estadisticas.ATK;
    document.getElementById('def-total').textContent = estadisticas.DEF;
    document.getElementById('mov-total').textContent = estadisticas.MOV;
    document.getElementById('sup-total').textContent = estadisticas.SUP;
    document.getElementById('coste-total').textContent = `${estadisticas.coste.toFixed(2)} M`;
    document.getElementById('habilidades-total').innerHTML = estadisticas.habilidades_especiales.length
        ? estadisticas.habilidades_especiales.map(habilidad => `<li>${escaparHtml(habilidad)}</li>`).join('')
        : '<li>Sin habilidades especiales</li>';
    const NST = calcularNSTDivision(regimientosDivision, catalogoDivisiones, apoyosDivision);
    const entradasNST = [
        ...NST.armas.map(entrada =>
            `<li><strong>${escaparHtml(entrada.arma)}</strong> · Nivel ${entrada.nivel_tecnologico}<br><span>${entrada.companias_afectadas.map(escaparHtml).join(', ')}</span></li>`
        ),
        ...NST.apoyos.map(entrada =>
            `<li><strong>${escaparHtml(entrada.tecnologia)}</strong> · Nivel ${entrada.nivel_tecnologico}<br><span>${escaparHtml(entrada.compania_afectada)}</span></li>`
        )
    ];
    document.getElementById('nst-lista').innerHTML = entradasNST.length
        ? entradasNST.join('')
        : '<li>Sin niveles tecnológicos asignados</li>';
}

function agregarRegimiento() {
    if (regimientosDivision.length >= 16) return;
    regimientosDivision.push({ tipo_regimiento: 'infanteria', arma_equipada: null, vehiculo_id: null, mov_arma: 1, sup_arma: 0 });
}

function duplicarRegimiento(indice) {
    if (regimientosDivision.length >= 16 || !regimientosDivision[indice]) return;
    const original = regimientosDivision[indice];
    const copia = {
        ...original,
        arma_equipada: original.arma_equipada ? { ...original.arma_equipada } : null
    };
    regimientosDivision.splice(indice + 1, 0, copia);
}

function agregarApoyo() {
    if (apoyosDivision.length >= MAX_APOYOS_DIVISION) return;
    apoyosDivision.push({
        tipo_apoyo: 'ingenieros',
        reduccion_sup: 1,
        nivel_medicina_manual: 0,
        nivel_ingenieria_manual: 0
    });
}

function inicializarEventos() {
    const menuToggle = document.getElementById('menu-toggle');
    const navMenu = document.getElementById('nav-menu');
    if (menuToggle && navMenu) {
        menuToggle.addEventListener('click', () => {
            const abierto = navMenu.classList.toggle('abierto');
            menuToggle.classList.toggle('open', abierto);
            menuToggle.setAttribute('aria-expanded', String(abierto));
            menuToggle.setAttribute('aria-label', abierto ? 'Cerrar menú' : 'Abrir menú');
        });
        navMenu.querySelectorAll('.nav-link').forEach(link => {
            link.addEventListener('click', () => {
                navMenu.classList.remove('abierto');
                menuToggle.classList.remove('open');
                menuToggle.setAttribute('aria-expanded', 'false');
                menuToggle.setAttribute('aria-label', 'Abrir menú');
            });
        });
    }

    document.addEventListener('division:investigaciones', evento => {
        nivelesInvestigacionDivision = evento.detail?.niveles || { medicina: null, ingenieria: null };
        estadoInvestigacionDivision = evento.detail?.mensaje || '';
        if (catalogoDivisiones) renderizarConstructor();
    });
    document.getElementById('btn-agregar-regimiento').addEventListener('click', () => {
        agregarRegimiento();
        renderizarConstructor();
    });
    document.getElementById('btn-agregar-apoyo').addEventListener('click', () => {
        agregarApoyo();
        renderizarConstructor();
    });

    document.getElementById('regimientos-container').addEventListener('click', evento => {
        const botonDuplicar = evento.target.closest('[data-duplicar-regimiento]');
        if (botonDuplicar) {
            duplicarRegimiento(Number(botonDuplicar.dataset.duplicarRegimiento));
            renderizarConstructor();
            return;
        }
        const boton = evento.target.closest('[data-quitar-regimiento]');
        if (!boton || regimientosDivision.length <= 1) return;
        regimientosDivision.splice(Number(boton.dataset.quitarRegimiento), 1);
        renderizarConstructor();
    });
    document.getElementById('apoyos-container').addEventListener('click', evento => {
        const boton = evento.target.closest('[data-quitar-apoyo]');
        if (!boton) return;
        apoyosDivision.splice(Number(boton.dataset.quitarApoyo), 1);
        renderizarConstructor();
    });

    document.getElementById('regimientos-container').addEventListener('change', evento => {
        const control = evento.target.closest('[data-regimiento]');
        if (!control) return;
        const regimiento = regimientosDivision[Number(control.dataset.regimiento)];
        const campo = control.dataset.campo;
        if (campo === 'arma_equipada') {
            regimiento.arma_equipada = armasDivision.find(arma => arma.id_arma === control.value) || null;
            regimiento.mov_arma = numeroSeguro(regimiento.arma_equipada?.mov_propio);
            regimiento.sup_arma = numeroSeguro(regimiento.arma_equipada?.sup_costo);
        } else if (campo === 'vehiculo_id') {
            regimiento.vehiculo_id = control.value || null;
            renderizarConstructor();
            return;
        } else if (campo === 'tipo_regimiento') {
            regimiento.tipo_regimiento = control.value;
            // Los regimientos blindados usan vehículo en lugar de arma.
            const nuevoTipo = catalogoDivisiones.regimientos_principales[control.value];
            if (nuevoTipo?.permite_chasis) {
                regimiento.arma_equipada = null;
            }
            if (!tipoPermiteVehiculo(nuevoTipo)) {
                regimiento.vehiculo_id = null;
            }
            if (catalogoDivisiones.regimientos_principales[control.value]?.arma_permitida === 'fusil'
                && regimiento.arma_equipada && !armaEsFusil(regimiento.arma_equipada)) {
                regimiento.arma_equipada = null;
            }
            renderizarConstructor();
            return;
        } else {
            regimiento[campo] = numeroSeguro(control.value);
        }

        actualizarEstadisticas();
    });
    document.getElementById('regimientos-container').addEventListener('input', evento => {
        const control = evento.target.closest('[data-regimiento][type="number"]');
        if (!control) return;
        regimientosDivision[Number(control.dataset.regimiento)][control.dataset.campo] = numeroSeguro(control.value);
        actualizarEstadisticas();
    });
    document.getElementById('apoyos-container').addEventListener('change', evento => {
        const control = evento.target.closest('[data-apoyo]');
        if (!control) return;
        const apoyo = apoyosDivision[Number(control.dataset.apoyo)];
        if (control.dataset.campo === 'tipo_apoyo') {
            apoyo.tipo_apoyo = control.value;
            renderizarConstructor();
            return;
        }
        if (control.dataset.campo === 'arma_antitanque') {
            apoyo.arma_antitanque = armasDivision.find(arma => arma.id_arma === control.value) || null;
            const detalle = document.getElementById(`penetracion-antitanque-${control.dataset.apoyo}`);
            if (detalle) {
                detalle.textContent = apoyo.arma_antitanque?.penetracion
                    ? `Penetración: ${numeroSeguro(apoyo.arma_antitanque.penetracion)}`
                    : 'Sin penetración registrada';
            }
            actualizarEstadisticas();
            return;
        }
        apoyo[control.dataset.campo] = numeroSeguro(control.value);
        actualizarEstadisticas();
    });
    document.getElementById('apoyos-container').addEventListener('input', evento => {
        const control = evento.target.closest('[data-apoyo][type="number"]');
        if (!control) return;
        apoyosDivision[Number(control.dataset.apoyo)][control.dataset.campo] = numeroSeguro(control.value);
        actualizarEstadisticas();
    });

    document.getElementById('btn-publicar-ficha').addEventListener('click', () => {
        const formulario = document.getElementById('informacion-division');
        if (!formulario.reportValidity()) return;
        if (apoyosDivision.length > MAX_APOYOS_DIVISION) {
            const aviso = document.getElementById('aviso-guardado');
            aviso.textContent = `Una división puede tener como máximo ${MAX_APOYOS_DIVISION} batallones de apoyo. Quita los sobrantes antes de publicar.`;
            aviso.hidden = false;
            aviso.style.display = 'flex';
            aviso.setAttribute('role', 'alert');
            return;
        }
        if (!catalogoDivisiones) {
            const aviso = document.getElementById('aviso-guardado');
            aviso.textContent = 'No se puede publicar hasta que termine de cargar la plantilla de divisiones.';
            aviso.hidden = false;
            aviso.style.display = 'flex';
            aviso.setAttribute('role', 'alert');
            return;
        }

        const ficha = crearFichaDivision({
            nombre_unidad: document.getElementById('nombre-unidad').value.trim(),
            pais_operador: document.getElementById('pais-operador').value.trim(),
            tipo_unidad: document.getElementById('tipo-unidad').value.trim()
        }, regimientosDivision, apoyosDivision, catalogoDivisiones);
        window.publicarPlantilla({
            country: document.getElementById('pais-operador').value,
            filePrefix: 'division',
            content: ficha,
            button: document.getElementById('btn-publicar-ficha'),
            status: document.getElementById('aviso-guardado')
        });
    });

    document.getElementById('btn-limpiar-division').addEventListener('click', () => {
        document.getElementById('informacion-division').reset();
        regimientosDivision = [];
        apoyosDivision = [];
        nivelesInvestigacionDivision = { medicina: null, ingenieria: null };
        armasDivision = [...armasPersonalizadasAprobadas];
        agregarRegimiento();
        document.getElementById('aviso-guardado').hidden = true;
        document.getElementById('aviso-guardado').style.display = 'none';
        document.dispatchEvent(new CustomEvent('division:buscar-investigaciones', { detail: { pais: '' } }));
        renderizarConstructor();
    });
}

if (typeof window !== 'undefined') {
    // Recibe las plantillas de tanques aprobadas en plantillas.html y las
    // expone como vehículos disponibles para los regimientos motorizados y blindados.
    window.establecerVehiculosDivisionAprobados = (templates) => {
        vehiculosAprobados = (templates || [])
            .map(extraerVehiculoPlantilla)
            .filter(Boolean);
        // Si un regimiento apuntaba a un vehículo que ya no está aprobado, se limpia.
        regimientosDivision.forEach(regimiento => {
            if (regimiento.vehiculo_id && !buscarVehiculoAprobado(regimiento.vehiculo_id)) {
                regimiento.vehiculo_id = null;
            }
        });
        if (catalogoDivisiones) {
            renderizarRegimientos();
            actualizarEstadisticas();
            window.cargarActualizacionPlantilla();
        }
    };

    window.establecerArmasDivisionAprobadas = (modules) => {
        const fields = ['nombre', 'tipo', 'hp_a_regimiento', 'ataque', 'defensa', 'nivel_tech_tree', 'mov_propio', 'sup_costo', 'penetracion'];
        armasPersonalizadasAprobadas = modules
            .filter(module => module?.content && typeof module.content === 'object' && !Array.isArray(module.content))
            .map(module => {
                const normalizada = extraerArmasDivision(module.content)[0];
                const content = normalizada || Object.fromEntries(fields
                    .filter(field => Object.hasOwn(module.content, field))
                    .map(field => [field, module.content[field]]));
                return {
                    ...content,
                    id_arma: module.id,
                    tipo_ficha: 'Arma personalizada aprobada',
                    pais_modulo: module.country,
                    precio: numeroSeguro(module.price)
                };
            })
            .filter(module => module.nombre);
        if (catalogoDivisiones) {
            armasDivision = [...armasPersonalizadasAprobadas];
            renderizarConstructor();
            window.cargarActualizacionPlantilla();
        }
    };
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', async () => {
        inicializarEventos();
        try {
            await cargarCatalogoDivision();
            window.cargarActualizacionPlantilla();
        } catch (error) {
            document.getElementById('error-carga').textContent = error.message;
            document.getElementById('error-carga').hidden = false;
            document.getElementById('error-carga').style.display = 'flex';
        }
    });
}

if (typeof module !== 'undefined') {
    module.exports = {
        calcularEstadisticasDivision,
        calcularReduccionLogistica,
        crearFichaDivision,
        calcularNSTDivision,
        extraerArmasDivision,
        MAX_APOYOS_DIVISION
    };
}