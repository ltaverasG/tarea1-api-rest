// Tienda en línea — consume la API REST con la clave de la app "tienda".
const { urlApi, apiKey } = window.CONFIG;
const INTERVALO_MS = 5000;
const PASOS = ['pendiente', 'preparando', 'enviado', 'entregado'];
const ICONOS = {
  Granos: ['🫘', '#f6ead6'],
  Despensa: ['🫙', '#fdeedd'],
  Embutidos: ['🥓', '#fbe4e1'],
  'Víveres': ['🍌', '#eef6dc'],
  'Lácteos y huevos': ['🥚', '#eef3fb'],
  Bebidas: ['💧', '#e3f3f8'],
};

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const dinero = (n) => `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
  const json = await res.json();
  if (!res.ok) throw new ErrorApi(res.status, json.error);
  return json;
}

// Preferencias locales del navegador (carrito e ids de pedidos propios).
const local = {
  leer(clave, porDefecto) {
    try { return JSON.parse(localStorage.getItem(clave)) ?? porDefecto; } catch { return porDefecto; }
  },
  guardar(clave, valor) {
    try { localStorage.setItem(clave, JSON.stringify(valor)); } catch { /* sin almacenamiento */ }
  },
};

function aviso(texto, tipo = '') {
  const el = document.createElement('div');
  el.className = `aviso ${tipo}`;
  el.textContent = texto;
  $('#avisos').append(el);
  setTimeout(() => el.remove(), 4500);
}

const estado = {
  productos: [],
  categorias: [],
  categoria: '',
  carrito: new Map(local.leer('carrito', [])),
  misPedidos: local.leer('misPedidos', []),
};

// ---------- Catálogo ----------
async function cargarCatalogo() {
  const [productos, categorias] = await Promise.all([api('/productos?limite=100'), api('/categorias')]);
  estado.productos = productos.datos;
  estado.categorias = categorias.datos;
  pintarCategorias();
  pintarCatalogo();
  pintarCarrito();
}

function pintarCategorias() {
  const chips = [{ nombre: '', etiqueta: 'Todo' }, ...estado.categorias.map((c) => ({ nombre: c.nombre, etiqueta: c.nombre }))];
  $('#categorias').innerHTML = chips
    .map((c) => `<button class="chip ${estado.categoria === c.nombre ? 'activa' : ''}" data-categoria="${esc(c.nombre)}">${esc(c.etiqueta)}</button>`)
    .join('');
}

function pintarCatalogo() {
  const texto = $('#buscar').value.trim().toLowerCase();
  const visibles = estado.productos.filter(
    (p) => (!estado.categoria || p.categoria === estado.categoria) && (!texto || p.nombre.toLowerCase().includes(texto)),
  );
  $('#catalogo').innerHTML = visibles
    .map((p) => {
      const [icono, color] = ICONOS[p.categoria] ?? ['🛍️', '#f1ece4'];
      const enCarrito = estado.carrito.get(p.id) ?? 0;
      const disp = p.stock === 0 ? ['nada', 'Agotado'] : p.stock <= 5 ? ['poco', `¡Solo quedan ${p.stock}!`] : ['', `${p.stock} disponibles`];
      return `
      <article class="producto ${p.stock === 0 ? 'agotado' : ''}">
        <div class="imagen" style="background:${color}">${icono}</div>
        <span class="cat">${esc(p.categoria)}</span>
        <h3>${esc(p.nombre)}</h3>
        <span class="precio">${dinero(p.precio)}</span>
        <span class="disp ${disp[0]}">${disp[1]}</span>
        <button data-agregar="${p.id}" ${p.stock === 0 || enCarrito >= p.stock ? 'disabled' : ''}>
          ${p.stock === 0 ? 'Agotado' : enCarrito ? `En carrito (${enCarrito}) · Agregar` : 'Agregar al carrito'}
        </button>
      </article>`;
    })
    .join('') || '<p class="vacio">No encontramos productos.</p>';
}

$('#categorias').addEventListener('click', (e) => {
  const b = e.target.closest('[data-categoria]');
  if (!b) return;
  estado.categoria = b.dataset.categoria;
  pintarCategorias();
  pintarCatalogo();
});
$('#buscar').addEventListener('input', pintarCatalogo);
$('#catalogo').addEventListener('click', (e) => {
  const b = e.target.closest('[data-agregar]');
  if (!b) return;
  const id = Number(b.dataset.agregar);
  estado.carrito.set(id, (estado.carrito.get(id) ?? 0) + 1);
  guardarCarrito();
});

// ---------- Carrito ----------
function guardarCarrito() {
  local.guardar('carrito', [...estado.carrito]);
  pintarCarrito();
  pintarCatalogo();
}

function pintarCarrito() {
  const lineas = [...estado.carrito]
    .map(([id, cantidad]) => ({ producto: estado.productos.find((p) => p.id === id), cantidad }))
    .filter((l) => l.producto);
  const unidades = lineas.reduce((s, l) => s + l.cantidad, 0);
  $('#cuenta-carrito').textContent = unidades;
  $('#total-carrito').textContent = dinero(lineas.reduce((s, l) => s + l.cantidad * l.producto.precio, 0));
  $('#btn-pedir').disabled = lineas.length === 0;
  $('#lineas-carrito').innerHTML = lineas.length
    ? lineas
        .map(
          ({ producto: p, cantidad }) => `
      <div class="linea">
        <div><strong>${esc(p.nombre)}</strong><br><small>${dinero(p.precio)} c/u${cantidad > p.stock ? ` · <span style="color:var(--rojo)">solo quedan ${p.stock}</span>` : ''}</small></div>
        <div class="cant">
          <button data-cambiar="${p.id}" data-delta="-1">−</button>
          <strong>${cantidad}</strong>
          <button data-cambiar="${p.id}" data-delta="1" ${cantidad >= p.stock ? 'disabled' : ''}>+</button>
        </div>
      </div>`,
        )
        .join('')
    : '<p class="vacio">Tu carrito está vacío.</p>';
}

$('#lineas-carrito').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cambiar]');
  if (!b) return;
  const id = Number(b.dataset.cambiar);
  const nueva = (estado.carrito.get(id) ?? 0) + Number(b.dataset.delta);
  if (nueva <= 0) estado.carrito.delete(id);
  else estado.carrito.set(id, nueva);
  guardarCarrito();
});

$('#btn-carrito').addEventListener('click', () => $('#carrito').scrollIntoView({ behavior: 'smooth' }));

// ---------- Enviar pedido a la API ----------
function mostrarError(err) {
  const caja = $('#error-pedido');
  let lista = '';
  if (err.codigo === 'STOCK_INSUFICIENTE') {
    lista = err.detalles.map((d) => `<li>${esc(d.nombre)}: pediste ${d.solicitado}, quedan ${d.disponible}</li>`).join('');
  } else if (Array.isArray(err.detalles)) {
    lista = err.detalles.map((d) => `<li>${esc(d.campo ?? d.productoId)}: ${esc(d.mensaje)}</li>`).join('');
  }
  caja.innerHTML = `<strong>${esc(err.message)}</strong>${lista ? `<ul>${lista}</ul>` : ''}`;
  caja.hidden = false;
}

$('#form-pedido').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#error-pedido').hidden = true;
  const f = e.target.elements;
  const cuerpo = {
    cliente: { nombre: f.nombre.value, telefono: f.telefono.value },
    direccion: f.direccion.value,
    items: [...estado.carrito].map(([productoId, cantidad]) => ({ productoId, cantidad })),
  };
  $('#btn-pedir').disabled = true;
  try {
    const { datos } = await api('/pedidos', { metodo: 'POST', cuerpo });
    estado.misPedidos = [datos.id, ...estado.misPedidos];
    local.guardar('misPedidos', estado.misPedidos);
    estado.carrito.clear();
    guardarCarrito();
    aviso(`¡Pedido #${datos.id} recibido! Total ${dinero(datos.total)}`, 'exito');
    await Promise.all([cargarCatalogo(), cargarMisPedidos()]);
  } catch (err) {
    mostrarError(err);
    await cargarCatalogo();
  } finally {
    $('#btn-pedir').disabled = estado.carrito.size === 0;
  }
});

// ---------- Mis pedidos (estado en vivo desde el Inventario) ----------
async function cargarMisPedidos() {
  const pedidos = (
    await Promise.all(estado.misPedidos.slice(0, 10).map((id) => api(`/pedidos/${id}`).then((r) => r.datos).catch(() => null)))
  ).filter(Boolean);
  $('#mis-pedidos').innerHTML = pedidos.length
    ? pedidos
        .map((p) => {
          const indice = PASOS.indexOf(p.estado);
          return `
        <article class="mi-pedido">
          <header>
            <strong>Pedido #${p.id} · ${dinero(p.total)}</strong>
            ${p.estado === 'pendiente' ? `<button class="btn-texto" data-cancelar="${p.id}">Cancelar pedido</button>` : ''}
          </header>
          <div class="resumen">${p.items.map((i) => `${i.cantidad} × ${esc(i.nombre)}`).join(' · ')}</div>
          ${
            p.estado === 'cancelado'
              ? '<span class="cancelado-txt">Pedido cancelado</span>'
              : `<div class="pasos">${PASOS.map((s, i) => `<div class="paso ${i <= indice ? 'hecho' : ''}">${s[0].toUpperCase() + s.slice(1)}</div>`).join('')}</div>`
          }
        </article>`;
        })
        .join('')
    : '<p class="vacio">Aún no has hecho pedidos.</p>';
}

$('#mis-pedidos').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-cancelar]');
  if (!b) return;
  try {
    await api(`/pedidos/${b.dataset.cancelar}/cancelar`, { metodo: 'POST' });
    aviso(`Pedido #${b.dataset.cancelar} cancelado`, 'exito');
  } catch (err) {
    aviso(err.message, 'error');
  }
  await Promise.all([cargarCatalogo(), cargarMisPedidos()]);
});

async function sincronizar() {
  try {
    await Promise.all([cargarCatalogo(), cargarMisPedidos()]);
    $('#punto-conexion').className = 'punto ok';
    $('#texto-conexion').textContent = `Catálogo sincronizado con el inventario · ${new Date().toLocaleTimeString('es-DO')}`;
  } catch (err) {
    $('#punto-conexion').className = 'punto error';
    $('#texto-conexion').textContent = err instanceof ErrorApi ? err.message : 'API no disponible';
  }
}

// Mensajes que llegan del Inventario. De los pedidos, solo interesan los de este cliente.
iniciarAlertas({
  interesa: (e) => !e.tipo.startsWith('pedido.') || estado.misPedidos.includes(e.datos.pedidoId),
  alRecibir: (e) => {
    aviso(`🔔 ${e.mensaje}`);
    sincronizar();
  },
});

sincronizar();
setInterval(sincronizar, INTERVALO_MS);
