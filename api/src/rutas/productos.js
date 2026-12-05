import { Router } from 'express';
import { ahora, redondear, transaccion } from '../db.js';
import { ErrorApi, noEncontrado } from '../errores.js';
import { requierePermiso } from '../autenticacion.js';
import { esquemaId, esquemaPaginacion, paginacion, validar, z } from '../validacion.js';

const campos = {
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{3,30}$/, 'Debe tener de 3 a 30 caracteres: letras, números o guiones'),
  nombre: z.string().trim().min(2).max(100),
  descripcion: z.string().trim().max(500),
  categoria: z.string().trim().min(2).max(50),
  precio: z.number().nonnegative().max(1_000_000),
  stock: z.number().int().nonnegative().max(1_000_000),
  activo: z.boolean(),
};

const esquemaCrear = z
  .object({ ...campos, descripcion: campos.descripcion.default(''), activo: campos.activo.default(true) })
  .strict();
const esquemaReemplazar = esquemaCrear;
const esquemaActualizar = z
  .object(campos)
  .partial()
  .strict()
  .refine((o) => Object.keys(o).length > 0, 'Debe enviar al menos un campo');
const esquemaLote = z.object({ productos: z.array(z.unknown()).min(1).max(50) }).strict();
const esquemaListado = z.object({
  buscar: z.string().trim().max(100).optional(),
  categoria: z.string().trim().max(50).optional(),
  disponibles: z.enum(['true', 'false']).optional(),
  incluirInactivos: z.enum(['true', 'false']).optional(),
  ...esquemaPaginacion,
});
const esquemaIds = z.object({
  ids: z
    .string()
    .regex(/^\d+(,\d+)*$/, 'Use una lista de ids separados por coma, ej. ?ids=1,2,3')
    .transform((s) => [...new Set(s.split(',').map(Number))]),
});

export const aProducto = (f) => ({
  id: f.id,
  sku: f.sku,
  nombre: f.nombre,
  descripcion: f.descripcion,
  categoria: f.categoria,
  precio: f.precio,
  stock: f.stock,
  activo: f.activo === 1,
  creadoEn: f.creado_en,
  actualizadoEn: f.actualizado_en,
});

export function rutasProductos(db, broker) {
  const r = Router();
  const buscarPorId = db.prepare('SELECT * FROM productos WHERE id = ?');
  const buscarPorSku = db.prepare('SELECT id FROM productos WHERE sku = ?');
  const insertar = db.prepare(`
    INSERT INTO productos (sku, nombre, descripcion, categoria, precio, stock, activo)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);
  const tienePedidos = db.prepare('SELECT 1 FROM pedido_items WHERE producto_id = ? LIMIT 1');
  const eliminar = db.prepare('DELETE FROM productos WHERE id = ?');

  const obtener = (id) => {
    const fila = buscarPorId.get(id);
    if (!fila) throw noEncontrado('El producto', id);
    return fila;
  };

  // Avisa a la Tienda de un cambio en el catálogo.
  const avisarTienda = (tipo, mensaje, datos) =>
    broker.publicar({ tipo, origen: 'inventario', destino: 'tienda', mensaje, datos });
  const avisarCambio = (p) => {
    const detalle = p.activo ? `${p.stock} en stock a RD$ ${p.precio.toFixed(2)}` : 'ya no está a la venta';
    avisarTienda('producto.actualizado', `${p.nombre}: ${detalle}`, { productoId: p.id });
    return p;
  };

  const exigirSkuLibre = (sku, idPropio) => {
    const existente = buscarPorSku.get(sku);
    if (existente && existente.id !== idPropio) {
      throw new ErrorApi(409, 'SKU_DUPLICADO', `Ya existe un producto con el SKU ${sku}`);
    }
  };

  const crear = (p) => {
    const { lastInsertRowid } = insertar.run(
      p.sku, p.nombre, p.descripcion, p.categoria, redondear(p.precio), p.stock, p.activo ? 1 : 0,
    );
    return aProducto(buscarPorId.get(Number(lastInsertRowid)));
  };

  const guardar = (id, p) => {
    const asignaciones = [];
    const valores = [];
    for (const [campo, valor] of Object.entries(p)) {
      asignaciones.push(`${campo} = ?`);
      valores.push(campo === 'activo' ? (valor ? 1 : 0) : campo === 'precio' ? redondear(valor) : valor);
    }
    db.prepare(`UPDATE productos SET ${asignaciones.join(', ')}, actualizado_en = ? WHERE id = ?`).run(
      ...valores, ahora(), id,
    );
    return aProducto(buscarPorId.get(id));
  };

  // GET /productos — listado con búsqueda, filtros y paginación
  r.get('/', requierePermiso('productos:leer'), (req, res) => {
    const q = validar(esquemaListado, req.query);
    const where = [];
    const params = [];
    if (q.incluirInactivos !== 'true') where.push('activo = 1');
    if (q.disponibles === 'true') where.push('stock > 0');
    if (q.categoria) {
      where.push('categoria = ? COLLATE NOCASE');
      params.push(q.categoria);
    }
    if (q.buscar) {
      where.push('(nombre LIKE ? OR sku LIKE ? OR descripcion LIKE ?)');
      params.push(`%${q.buscar}%`, `%${q.buscar}%`, `%${q.buscar}%`);
    }
    const condicion = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM productos ${condicion}`).get(...params);
    const filas = db
      .prepare(`SELECT * FROM productos ${condicion} ORDER BY categoria, nombre LIMIT ? OFFSET ?`)
      .all(...params, q.limite, (q.pagina - 1) * q.limite);
    res.json({ datos: filas.map(aProducto), paginacion: paginacion(q.pagina, q.limite, total) });
  });

  // POST /productos/lote — creación por lotes, todo o nada
  r.post('/lote', requierePermiso('productos:escribir'), (req, res) => {
    const { productos } = validar(esquemaLote, req.body);
    const detalles = [];
    const validos = [];
    const skusDelLote = new Set();
    productos.forEach((item, indice) => {
      const resultado = esquemaCrear.safeParse(item);
      if (!resultado.success) {
        for (const i of resultado.error.issues) {
          detalles.push({ indice, campo: i.path.join('.') || '(producto)', mensaje: i.message });
        }
        return;
      }
      const { sku } = resultado.data;
      if (skusDelLote.has(sku)) {
        detalles.push({ indice, campo: 'sku', mensaje: `SKU ${sku} repetido dentro del lote` });
      } else if (buscarPorSku.get(sku)) {
        detalles.push({ indice, campo: 'sku', mensaje: `Ya existe un producto con el SKU ${sku}` });
      }
      skusDelLote.add(sku);
      validos.push(resultado.data);
    });
    if (detalles.length) {
      throw new ErrorApi(400, 'VALIDACION', 'El lote no se guardó: hay productos con errores', detalles);
    }
    const creados = transaccion(db, () => validos.map(crear));
    avisarTienda('producto.lote_creado', `${creados.length} productos nuevos en el catálogo`, { ids: creados.map((p) => p.id) });
    res.status(201).json({ datos: creados, total: creados.length });
  });

  // DELETE /productos?ids=1,2,3 — eliminación por lotes con resultado por id
  r.delete('/', requierePermiso('productos:escribir'), (req, res) => {
    const { ids } = validar(esquemaIds, req.query);
    const resultado = { eliminados: [], noEncontrados: [], conPedidos: [] };
    transaccion(db, () => {
      for (const id of ids) {
        if (!buscarPorId.get(id)) resultado.noEncontrados.push(id);
        else if (tienePedidos.get(id)) resultado.conPedidos.push(id);
        else {
          eliminar.run(id);
          resultado.eliminados.push(id);
        }
      }
    });
    if (resultado.eliminados.length) {
      avisarTienda('producto.eliminado', `${resultado.eliminados.length} productos retirados del catálogo`, { ids: resultado.eliminados });
    }
    res.json({ datos: resultado });
  });

  r.get('/:id', requierePermiso('productos:leer'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    res.json({ datos: aProducto(obtener(id)) });
  });

  r.post('/', requierePermiso('productos:escribir'), (req, res) => {
    const datos = validar(esquemaCrear, req.body);
    exigirSkuLibre(datos.sku);
    const producto = crear(datos);
    avisarTienda('producto.creado', `Nuevo en el catálogo: ${producto.nombre}`, { productoId: producto.id });
    res.status(201).location(`/api/v1/productos/${producto.id}`).json({ datos: producto });
  });

  r.put('/:id', requierePermiso('productos:escribir'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    const datos = validar(esquemaReemplazar, req.body);
    obtener(id);
    exigirSkuLibre(datos.sku, id);
    res.json({ datos: avisarCambio(guardar(id, datos)) });
  });

  r.patch('/:id', requierePermiso('productos:escribir'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    const datos = validar(esquemaActualizar, req.body);
    obtener(id);
    if (datos.sku) exigirSkuLibre(datos.sku, id);
    res.json({ datos: avisarCambio(guardar(id, datos)) });
  });

  r.delete('/:id', requierePermiso('productos:escribir'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    const { nombre } = obtener(id);
    if (tienePedidos.get(id)) {
      throw new ErrorApi(
        409,
        'PRODUCTO_CON_PEDIDOS',
        'El producto aparece en pedidos y no se puede eliminar; desactívelo con PATCH { "activo": false }',
      );
    }
    eliminar.run(id);
    avisarTienda('producto.eliminado', `${nombre} fue retirado del catálogo`, { ids: [id] });
    res.status(204).end();
  });

  return r;
}

export function rutasCategorias(db) {
  const r = Router();
  r.get('/', requierePermiso('productos:leer'), (req, res) => {
    const filas = db
      .prepare(`
        SELECT categoria AS nombre, COUNT(*) AS productos
        FROM productos WHERE activo = 1
        GROUP BY categoria ORDER BY categoria`)
      .all();
    res.json({ datos: filas });
  });
  return r;
}
