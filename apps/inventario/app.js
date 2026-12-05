// Inventario (back-office) — consume la API REST con la clave de la app "inventario".
const { urlApi, apiKey } = window.CONFIG;
const INTERVALO_MS = 4000;
const SIGUIENTES = { pendiente: ['preparando', 'cancelado'], preparando: ['enviado', 'cancelado'], enviado: ['entregado'] };
const ETIQUETA_ACCION = { preparando: 'Preparar', enviado: 'Marcar enviado', entregado: 'Marcar entregado', cancelado: 'Cancelar' };

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dinero = (n) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (iso) => new Date(iso).toLocaleString('es-DO', { dateStyle: 'medium', timeStyle: 'short' });

class ErrorApi extends Error {
  constructor(estado, error) {
    super(error?.mensaje ?? `Error HTTP ${estado}`);
    this.estado = estado;
    this.codigo = error?.codigo;
    this.detalles = error?.detalles;
  }
}

async function api(ruta, { metodo = 'GET', cuerpo } = {}) {
  const res = await fetch(urlApi + ruta, {
    method: metodo,
    headers: { 'X-API-Key': apiKey, ...(cuerpo && { 'Content-Type': 'application/json' }) },
    body: cuerpo && JSON.stringify(cuerpo),
  });
  if (res.status === 204) return null;
  const json = await res.json();
  if (!res.ok) throw new ErrorApi(res.status, json.error);
  return json;
}

function aviso(texto, tipo = '') {
  const el = document.createElement('div');
  el.className = `aviso ${tipo}`;
  el.textContent = texto;
  $('#avisos').append(el);
  setTimeout(() => el.remove(), 4500);
}

const estado = { productos: [], pedidos: [], pedidosVistos: null, editando: null, cambiados: new Set() };

// ---------- Productos ----------
async function cargarProductos() {
  const { datos } = await api('/productos?incluirInactivos=true&limite=100');
  const antes = new Map(estado.productos.map((p) => [p.id, p.stock]));
  estado.cambiados = new Set(datos.filter((p) => antes.has(p.id) && antes.get(p.id) !== p.stock).map((p) => p.id));
  estado.productos = datos;
  pintarProductos();
}

function etiquetaStock(p) {
  if (!p.activo) return '<span class="etiqueta e-inactivo">Inactivo</span>';
  if (p.stock === 0) return '<span class="etiqueta e-agotado">Agotado</span>';
  if (p.stock <= 5) return '<span class="etiqueta e-bajo">Stock bajo</span>';
  return '<span class="etiqueta e-ok">Disponible</span>';
}

function pintarProductos() {
  const activos = estado.productos.filter((p) => p.activo);
  $('#m-productos').textContent = activos.length;
  $('#m-unidades').textContent = activos.reduce((s, p) => s + p.stock, 0).toLocaleString('es-DO');
  $('#m-bajo').textContent = activos.filter((p) => p.stock <= 5).length;
  $('#m-valor').textContent = dinero(activos.reduce((s, p) => s + p.stock * p.precio, 0));

  const filtro = $('#buscar').value.trim().toLowerCase();
  const visibles = estado.productos.filter(
    (p) => !filtro || p.nombre.toLowerCase().includes(filtro) || p.sku.toLowerCase().includes(filtro),
  );
  $('#tabla-productos').innerHTML = visibles
    .map(
      (p) => `
      <tr class="${p.activo ? '' : 'inactivo'} ${estado.cambiados.has(p.id) ? 'destello' : ''}">
        <td><code class="sku">${esc(p.sku)}</code></td>
        <td><strong>${esc(p.nombre)}</strong></td>
        <td>${esc(p.categoria)}</td>
        <td class="num">${dinero(p.precio)}</td>
        <td class="num">
          <span class="stock">
            <button class="btn chico" data-ajuste="-1" data-id="${p.id}" title="Restar 1" ${p.stock === 0 ? 'disabled' : ''}>−</button>
            <strong>${p.stock}</strong>
            <button class="btn chico" data-ajuste="1" data-id="${p.id}" title="Sumar 1">+</button>
          </span>
        </td>
        <td>${etiquetaStock(p)}</td>
        <td><div class="acciones-fila">
          <button class="btn chico" data-editar="${p.id}">Editar</button>
          <button class="btn chico peligro" data-eliminar="${p.id}">Eliminar</button>
        </div></td>
      </tr>`,
    )
    .join('') || '<tr><td colspan="7" class="vacio">Sin resultados</td></tr>';

  $('#lista-categorias').innerHTML = [...new Set(estado.productos.map((p) => p.categoria))]
    .map((c) => `<option value="${esc(c)}">`)
    .join('');
}

$('#tabla-productos').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  try {
    if (b.dataset.ajuste) {
      const p = estado.productos.find((x) => x.id === Number(b.dataset.id));
      await api(`/productos/${p.id}`, { metodo: 'PATCH', cuerpo: { stock: p.stock + Number(b.dataset.ajuste) } });
      await cargarProductos();
    } else if (b.dataset.editar) {
      abrirDialogo(estado.productos.find((x) => x.id === Number(b.dataset.editar)));
    } else if (b.dataset.eliminar) {
      const p = estado.productos.find((x) => x.id === Number(b.dataset.eliminar));
      if (!confirm(`¿Eliminar "${p.nombre}"?`)) return;
      await api(`/productos/${p.id}`, { metodo: 'DELETE' });
      aviso(`Producto "${p.nombre}" eliminado`, 'exito');
      await cargarProductos();
    }
  } catch (err) {
    aviso(`${err.codigo ?? 'ERROR'}: ${err.message}`, 'error');
  }
});

$('#buscar').addEventListener('input', pintarProductos);

// ---------- Formulario de producto ----------
const form = $('#form-producto');

function abrirDialogo(producto = null) {
  estado.editando = producto;
  form.reset();
  limpiarErrores();
  $('#titulo-dialogo').textContent = producto ? `Editar ${producto.nombre}` : 'Nuevo producto';
  if (producto) {
    for (const campo of ['sku', 'nombre', 'descripcion', 'categoria', 'precio', 'stock']) form.elements[campo].value = producto[campo];
    form.elements.activo.checked = producto.activo;
  }
  $('#dialogo-producto').showModal();
}

function limpiarErrores() {
  $('#errores-form').hidden = true;
  form.querySelectorAll('.invalido').forEach((i) => i.classList.remove('invalido'));
}

function mostrarErrores(err) {
  const caja = $('#errores-form');
  const lista = Array.isArray(err.detalles) ? err.detalles : [];
  caja.innerHTML = `<strong>${esc(err.codigo)}</strong> — ${esc(err.message)}${
    lista.length ? `<ul>${lista.map((d) => `<li><code>${esc(d.campo)}</code> ${esc(d.mensaje)}</li>`).join('')}</ul>` : ''
  }`;
  caja.hidden = false;
  for (const d of lista) form.elements[d.campo]?.classList.add('invalido');
  if (err.codigo === 'SKU_DUPLICADO') form.elements.sku.classList.add('invalido');
}

const numeroONulo = (v) => (v === '' ? null : Number(v));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  limpiarErrores();
  const f = form.elements;
  const cuerpo = {
    sku: f.sku.value,
    nombre: f.nombre.value,
    descripcion: f.descripcion.value,
    categoria: f.categoria.value,
    precio: numeroONulo(f.precio.value),
    stock: numeroONulo(f.stock.value),
    activo: f.activo.checked,
  };
  try {
    if (estado.editando) {
      await api(`/productos/${estado.editando.id}`, { metodo: 'PUT', cuerpo });
      aviso(`Producto "${cuerpo.nombre}" actualizado`, 'exito');
    } else {
      await api('/productos', { metodo: 'POST', cuerpo });
      aviso(`Producto "${cuerpo.nombre}" creado — ya aparece en la Tienda`, 'exito');
    }
    $('#dialogo-producto').close();
    await cargarProductos();
  } catch (err) {
    mostrarErrores(err);
  }
});

$('#btn-nuevo').addEventListener('click', () => abrirDialogo());
$('#btn-cancelar').addEventListener('click', () => $('#dialogo-producto').close());

// ---------- Pedidos ----------
async function cargarPedidos() {
  const { datos } = await api('/pedidos?limite=50');
  const ids = new Set(datos.map((p) => p.id));
  estado.nuevos = estado.pedidosVistos ? new Set(datos.filter((p) => !estado.pedidosVistos.has(p.id)).map((p) => p.id)) : new Set();
  estado.pedidosVistos = ids;
  estado.pedidos = datos;
  pintarPedidos();
}

function pintarPedidos() {
  const pendientes = estado.pedidos.filter((p) => p.estado === 'pendiente').length;
  const globo = $('#contador-pendientes');
  globo.hidden = pendientes === 0;
  globo.textContent = pendientes;

  const filtro = $('#filtro-estado').value;
  const visibles = estado.pedidos.filter((p) => !filtro || p.estado === filtro);
  $('#lista-pedidos').innerHTML = visibles.length
    ? visibles
        .map(
          (p) => `
      <article class="pedido ${estado.nuevos?.has(p.id) ? 'nuevo' : ''}">
        <div>
          <h3>Pedido #${p.id} <span class="etiqueta es-${p.estado}">${p.estado}</span></h3>
          <div class="meta">${esc(p.cliente.nombre)} · ${esc(p.cliente.telefono)} · ${esc(p.direccion)} · ${fecha(p.creadoEn)}</div>
          <ul>${p.items.map((i) => `<li>${i.cantidad} × ${esc(i.nombre)} <span class="meta">(${dinero(i.precioUnitario)})</span></li>`).join('')}</ul>
        </div>
        <div class="lado">
          <span class="total">${dinero(p.total)}</span>
          <div class="acciones-fila">
            ${(SIGUIENTES[p.estado] ?? [])
              .map((s) => `<button class="btn chico ${s === 'cancelado' ? 'peligro' : 'primario'}" data-pedido="${p.id}" data-estado="${s}">${ETIQUETA_ACCION[s]}</button>`)
              .join('')}
          </div>
        </div>
      </article>`,
        )
        .join('')
    : '<div class="vacio">No hay pedidos en este estado.</div>';
}

$('#lista-pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-pedido]');
  if (!b) return;
  try {
    const { datos } = await api(`/pedidos/${b.dataset.pedido}`, { metodo: 'PATCH', cuerpo: { estado: b.dataset.estado } });
    aviso(`Pedido #${datos.id} → ${datos.estado}${datos.estado === 'cancelado' ? ' (stock devuelto)' : ''}`, 'exito');
    await Promise.all([cargarPedidos(), cargarProductos()]);
  } catch (err) {
    aviso(`${err.codigo ?? 'ERROR'}: ${err.message}`, 'error');
  }
});
$('#filtro-estado').addEventListener('change', pintarPedidos);

// ---------- Navegación y sincronización ----------
document.querySelectorAll('.pestana').forEach((b) =>
  b.addEventListener('click', () => {
    document.querySelectorAll('.pestana').forEach((x) => x.classList.toggle('activa', x === b));
    document.querySelectorAll('.vista').forEach((v) => (v.hidden = v.id !== `vista-${b.dataset.vista}`));
  }),
);

async function sincronizar() {
  try {
    await Promise.all([cargarProductos(), cargarPedidos()]);
    $('#punto-conexion').className = 'punto ok';
    $('#texto-conexion').textContent = `Sincronizado ${new Date().toLocaleTimeString('es-DO')}`;
  } catch (err) {
    $('#punto-conexion').className = 'punto error';
    $('#texto-conexion').textContent = err instanceof ErrorApi ? err.message : 'API no disponible';
  }
}

// Mensajes que llegan de la Tienda (y alertas de stock): se avisa y se refresca al instante.
iniciarAlertas({
  alRecibir: (e) => {
    aviso(`🔔 ${e.mensaje}`, e.tipo.startsWith('stock.') ? 'error' : '');
    sincronizar();
  },
});

sincronizar();
setInterval(sincronizar, INTERVALO_MS);
