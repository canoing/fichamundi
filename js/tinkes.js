import { supabase } from './supabase.js';

const categoryDetails = {
    templates: { code: 9, label: 'Plantillas' },
    modules: { code: 0, label: 'Módulos' },
    naval: { code: 1, label: 'Naval' },
    tank: { code: 2, label: 'Tanques' },
    division: { code: 3, label: 'Armamento de división' },
    general: { code: 5, label: 'General para la página' },
    other: { code: 6, label: 'Otros' }
};

const form = document.getElementById('formulario-tinke');
const categorySelect = document.getElementById('categoria-tinke');
const tagPreview = document.getElementById('vista-etiqueta');
const publishStatus = document.getElementById('estado-publicacion');
const publishButton = document.getElementById('boton-publicar');
const approvedStatus = document.getElementById('estado-aprobadas');
const approvedList = document.getElementById('lista-tinkes-aprobados');
const accessToggle = document.getElementById('mostrar-acceso');
const accessSection = document.getElementById('acceso-moderacion');
const accessForm = document.getElementById('formulario-acceso');
const moderatorStatus = document.getElementById('estado-moderador');
const moderatorPanel = document.getElementById('panel-moderacion');
const pendingList = document.getElementById('lista-tinkes-pendientes');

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

function renderTinkeCard(tinke, pending = false) {
    const card = createElement('article', undefined, 'opcion-modulo');
    const summary = createElement('div', undefined, 'opcion-modulo-resumen');
    const category = categoryDetails[tinke.category]?.label || 'Otros';
    summary.append(createElement('strong', tinke.tag));
    summary.append(document.createTextNode(` · ${category} · ${formatDate(tinke.created_at)}`));
    card.append(summary);

    const content = createElement('div', undefined, 'plantilla-contenido');
    content.append(createElement('h3', tinke.title));
    content.append(createElement('p', tinke.suggestion, 'inicio-descripcion'));
    card.append(content);

    if (pending) {
        const actions = createElement('div', undefined, 'acciones');
        const approve = createElement('button', 'Aprobar', 'btn btn-primary');
        const reject = createElement('button', 'Rechazar', 'btn btn-secondary');
        approve.type = reject.type = 'button';
        actions.append(approve, reject);
        card.append(actions);

        const review = async (status, button) => {
            approve.disabled = reject.disabled = true;
            button.disabled = true;
            try {
                const { error } = await supabase.rpc('review_tinke', {
                    p_tinke_id: tinke.id,
                    p_status: status,
                    p_moderator_key: moderatorKey
                });
                if (error) throw error;
                showStatus(moderatorStatus, status === 'approved'
                    ? 'Sugerencia aprobada.'
                    : 'Sugerencia rechazada.');
                await Promise.all([loadPendingTinkes(), loadApprovedTinkes()]);
            } catch (error) {
                showStatus(moderatorStatus, `No se pudo guardar la revisión: ${error.message}`, true);
                approve.disabled = reject.disabled = false;
            }
        };
        approve.addEventListener('click', () => review('approved', approve));
        reject.addEventListener('click', () => review('rejected', reject));
    }

    return card;
}

async function loadApprovedTinkes() {
    showStatus(approvedStatus, 'Cargando sugerencias aprobadas...');
    try {
        const { data, error } = await supabase
            .from('tinkes')
            .select('id, tag, category, title, suggestion, created_at')
            .eq('status', 'approved')
            .order('publication_number', { ascending: true });
        if (error) throw error;
        approvedList.replaceChildren();
        if (!data.length) {
            approvedList.append(createElement('p', 'Todavía no hay sugerencias aprobadas.', 'inicio-descripcion'));
        } else {
            data.forEach(tinke => approvedList.append(renderTinkeCard(tinke)));
        }
        showStatus(approvedStatus, '');
    } catch (error) {
        showStatus(approvedStatus, `No se pudieron cargar las sugerencias: ${error.message}`, true);
    }
}

async function loadPendingTinkes() {
    try {
        const { data, error } = await supabase.rpc('get_pending_tinkes', {
            p_moderator_key: moderatorKey
        });
        if (error) throw error;
        pendingList.replaceChildren();
        if (!data.length) {
            pendingList.append(createElement('p', 'No hay sugerencias pendientes.', 'inicio-descripcion'));
        } else {
            data.forEach(tinke => pendingList.append(renderTinkeCard(tinke, true)));
        }
    } catch (error) {
        showStatus(moderatorStatus, `No se pudo cargar la cola: ${error.message}`, true);
    }
}

categorySelect.addEventListener('change', () => {
    const category = categoryDetails[categorySelect.value];
    tagPreview.textContent = category
        ? `Código de categoría: ${category.code}. El número de publicación se asignará al enviar.`
        : 'Selecciona un tipo para ver su código de etiqueta.';
});

form.addEventListener('submit', async event => {
    event.preventDefault();
    publishButton.disabled = true;
    showStatus(publishStatus, 'Publicando sugerencia...');
    try {
        const { data, error } = await supabase.rpc('submit_tinke', {
            p_title: document.getElementById('titulo-tinke').value.trim(),
            p_category: categorySelect.value,
            p_suggestion: document.getElementById('sugerencia-tinke').value.trim()
        });
        if (error) throw error;
        form.reset();
        tagPreview.textContent = 'Selecciona un tipo para ver su código de etiqueta.';
        showStatus(publishStatus, `Sugerencia enviada a revisión con la etiqueta ${data.tag}.`);
    } catch (error) {
        showStatus(publishStatus, `No se pudo publicar la sugerencia: ${error.message}`, true);
    } finally {
        publishButton.disabled = false;
    }
});

accessToggle.addEventListener('click', () => {
    accessSection.hidden = !accessSection.hidden;
    accessToggle.setAttribute('aria-expanded', String(!accessSection.hidden));
});

accessForm.addEventListener('submit', async event => {
    event.preventDefault();
    const submittedKey = document.getElementById('clave-moderador').value;
    try {
        const { data, error } = await supabase.rpc('check_moderator_key', {
            p_moderator_key: submittedKey
        });
        if (error) throw error;
        if (!data) {
            showStatus(moderatorStatus, 'La clave de moderador no es válida.', true);
            return;
        }
        moderatorKey = submittedKey;
        moderatorPanel.hidden = false;
        showStatus(moderatorStatus, 'Acceso de moderador habilitado.');
        await loadPendingTinkes();
    } catch (error) {
        moderatorKey = '';
        showStatus(moderatorStatus, `No se pudo validar el acceso: ${error.message}`, true);
    }
});

document.getElementById('cerrar-sesion').addEventListener('click', () => {
    moderatorKey = '';
    moderatorPanel.hidden = true;
    pendingList.replaceChildren();
    document.getElementById('clave-moderador').value = '';
    showStatus(moderatorStatus, 'Acciones de moderación ocultas.');
});

loadApprovedTinkes();
