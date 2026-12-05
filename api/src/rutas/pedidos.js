import { Router } from 'express';
import { ahora, redondear, transaccion } from '../db.js';
import { ErrorApi, noEncontrado } from '../errores.js';
import { requierePermiso } from '../autenticacion.js';
import { esquemaId, esquemaPaginacion, paginacion, validar, z } from '../validacion.js';

export const ESTADOS = ['pendiente', 'preparando', 'enviado', 'entregado', 'cancelado'];

// Ciclo de vida de un pedido: qué estados pueden seguir a cada uno.
export const TRANSICIONES = {
  pendiente: ['preparando', 'cancelado'],
  preparando: ['enviado', 'cancelado'],
  enviado: ['entregado'],
  entregado: [],
  cancelado: [],
};

const STOCK_BAJO = 5;

const esquemaCrear = z
  .object({
    cliente: z
      .object({
        nombre: z.string().trim().min(2).max(100),
        telefono: z
          .string()
          .trim()
          .regex(/^(\+?1[\s-]?)?\(?8[024]9\)?[\s-]?\d{3}[\s-]?\d{4}$/, 'Debe ser un teléfono dominicano, ej. 809-555-1234'),
      })
      .strict(),
    direccion: z.string().trim().min(5).max(200),
    items: z
      .array(
        z.object({ productoId: z.number().int().positive(), cantidad: z.number().int().min(1).max(99) }).strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();

const esquemaEstado = z.object({ estado: z.enum(ESTADOS) }).strict();

const esquemaListado = z.object({
  estado: z.enum(ESTADOS).optional(),
  telefono: z.string().trim().max(20).optional(),
  ...esquemaPaginacion,
});

export function rutasPedidos(db, broker) {
  const r = Router();
  const buscarPedido = db.prepare('SELECT * FROM pedidos WHERE id = ?');
  const buscarProducto = db.prepare('SELECT * FROM productos WHERE id = ?');
  const itemsDe = db.prepare(`
    SELECT i.producto_id, i.cantidad, i.precio_unitario, p.sku, p.nombre
    FROM pedido_items i JOIN productos p ON p.id = i.producto_id
    WHERE i.pedido_id = ? ORDER BY i.id`);
  const descontarStock = db.prepare(`
    UPDATE productos SET stock = stock - ?, actualizado_en = ? WHERE id = ? AND stock >= ?`);
  const devolverStock = db.prepare(`
    UPDATE productos SET stock = stock + ?, actualizado_en = ? WHERE id = ?`);
  const insertarPedido = db.prepare(`
    INSERT INTO pedidos (cliente_nombre, cliente_telefono, direccion, total) VALUES (?, ?, ?, ?)`);
  const insertarItem = db.prepare(`
    INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES (?, ?, ?, ?)`);
  const cambiarEstado = db.prepare('UPDATE pedidos SET estado = ?, actualizado_en = ? WHERE id = ?');

  const aPedido = (f) => ({
    id: f.id,
    cliente: { nombre: f.cliente_nombre, telefono: f.cliente_telefono },
    direccion: f.direccion,
    estado: f.estado,
    total: f.total,
    items: itemsDe.all(f.id).map((i) => ({
      productoId: i.producto_id,
      sku: i.sku,
      nombre: i.nombre,
      cantidad: i.cantidad,
      precioUnitario: i.precio_unitario,
      subtotal: redondear(i.cantidad * i.precio_unitario),
    })),
    creadoEn: f.creado_en,
    actualizadoEn: f.actualizado_en,
  });

  const obtener = (id) => {
    const fila = buscarPedido.get(id);
    if (!fila) throw noEncontrado('El pedido', id);
    return fila;
  };

  // Avisa a la OTRA aplicación de que un pedido cambió. Se llama después del COMMIT.
  const notificarCambio = (pedido, origen) => {
    const cancelado = pedido.estado === 'cancelado';
    broker.publicar({
      tipo: cancelado ? 'pedido.cancelado' : 'pedido.estado_cambiado',
      origen,
      destino: origen === 'tienda' ? 'inventario' : 'tienda',
      mensaje: cancelado
        ? `Pedido #${pedido.id} cancelado; el stock volvió al inventario`
        : `Pedido #${pedido.id} ahora está "${pedido.estado}"`,
      datos: { pedidoId: pedido.id, estado: pedido.estado },
    });
    return pedido;
  };

  // Cambia el estado validando la transición; si se cancela, devuelve el stock al inventario.
  const transicionar = (id, nuevo) =>
    transaccion(db, () => {
      const pedido = obtener(id);
      const permitidos = TRANSICIONES[pedido.estado];
      if (!permitidos.includes(nuevo)) {
        throw new ErrorApi(
          409,
          'TRANSICION_INVALIDA',
          `Un pedido "${pedido.estado}" no puede pasar a "${nuevo}"`,
          { estadoActual: pedido.estado, permitidos },
        );
      }
      if (nuevo === 'cancelado') {
        for (const i of itemsDe.all(id)) devolverStock.run(i.cantidad, ahora(), i.producto_id);
      }
      cambiarEstado.run(nuevo, ahora(), id);
      return aPedido(buscarPedido.get(id));
    });

  r.get('/', requierePermiso('pedidos:leer'), (req, res) => {
    const q = validar(esquemaListado, req.query);
    const where = [];
    const params = [];
    if (q.estado) {
      where.push('estado = ?');
      params.push(q.estado);
    }
    if (q.telefono) {
      where.push('cliente_telefono = ?');
      params.push(q.telefono);
    }
    const condicion = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const { total } = db.prepare(`SELECT COUNT(*) AS total FROM pedidos ${condicion}`).get(...params);
    const filas = db
      .prepare(`SELECT * FROM pedidos ${condicion} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, q.limite, (q.pagina - 1) * q.limite);
    res.json({ datos: filas.map(aPedido), paginacion: paginacion(q.pagina, q.limite, total) });
  });

  r.get('/:id', requierePermiso('pedidos:leer'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    res.json({ datos: aPedido(obtener(id)) });
  });

  // POST /pedidos — la Tienda crea un pedido; el stock del Inventario se descuenta en la misma transacción.
  r.post('/', requierePermiso('pedidos:crear'), (req, res) => {
    const datos = validar(esquemaCrear, req.body);

    // Si el mismo producto viene en varias líneas, se suman las cantidades.
    const cantidades = new Map();
    for (const { productoId, cantidad } of datos.items) {
      cantidades.set(productoId, (cantidades.get(productoId) ?? 0) + cantidad);
    }

    const pedido = transaccion(db, () => {
      const lineas = [];
      const noDisponibles = [];
      const sinStock = [];
      for (const [productoId, cantidad] of cantidades) {
        const p = buscarProducto.get(productoId);
        if (!p || p.activo !== 1) noDisponibles.push({ productoId, mensaje: 'Producto inexistente o inactivo' });
        else if (p.stock < cantidad)
          sinStock.push({ productoId, nombre: p.nombre, solicitado: cantidad, disponible: p.stock });
        else lineas.push({ producto: p, cantidad });
      }
      if (noDisponibles.length) {
        throw new ErrorApi(422, 'PRODUCTO_NO_DISPONIBLE', 'Hay productos que no se pueden vender', noDisponibles);
      }
      if (sinStock.length) {
        throw new ErrorApi(409, 'STOCK_INSUFICIENTE', 'No hay stock suficiente para algunos productos', sinStock);
      }

      const total = redondear(lineas.reduce((s, l) => s + l.cantidad * l.producto.precio, 0));
      const { lastInsertRowid } = insertarPedido.run(
        datos.cliente.nombre, datos.cliente.telefono, datos.direccion, total,
      );
      const pedidoId = Number(lastInsertRowid);
      for (const { producto, cantidad } of lineas) {
        descontarStock.run(cantidad, ahora(), producto.id, cantidad);
        insertarItem.run(pedidoId, producto.id, cantidad, producto.precio);
      }
      return aPedido(buscarPedido.get(pedidoId));
    });

    broker.publicar({
      tipo: 'pedido.creado',
      origen: req.cliente.app,
      destino: 'inventario',
      mensaje: `Nuevo pedido #${pedido.id} de ${pedido.cliente.nombre} por RD$ ${pedido.total.toFixed(2)}`,
      datos: { pedidoId: pedido.id, total: pedido.total },
    });
    for (const { productoId, nombre } of pedido.items) {
      const { stock } = buscarProducto.get(productoId);
      if (stock > STOCK_BAJO) continue;
      broker.publicar({
        tipo: stock === 0 ? 'stock.agotado' : 'stock.bajo',
        origen: 'api',
        destino: 'inventario',
        mensaje: stock === 0 ? `${nombre} se agotó` : `Quedan solo ${stock} de ${nombre}`,
        datos: { productoId, stock },
      });
    }

    res.status(201).location(`/api/v1/pedidos/${pedido.id}`).json({ datos: pedido });
  });

  // PATCH /pedidos/:id — el Inventario avanza el pedido por su ciclo de vida.
  r.patch('/:id', requierePermiso('pedidos:gestionar'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    const { estado } = validar(esquemaEstado, req.body);
    res.json({ datos: notificarCambio(transicionar(id, estado), req.cliente.app) });
  });

  // POST /pedidos/:id/cancelar — acción del cliente; solo mientras el pedido está pendiente.
  r.post('/:id/cancelar', requierePermiso('pedidos:cancelar'), (req, res) => {
    const { id } = validar(esquemaId, req.params);
    const pedido = obtener(id);
    if (pedido.estado !== 'pendiente') {
      throw new ErrorApi(
        409,
        'TRANSICION_INVALIDA',
        `El cliente solo puede cancelar pedidos pendientes; este está "${pedido.estado}"`,
        { estadoActual: pedido.estado, permitidos: [] },
      );
    }
    res.json({ datos: notificarCambio(transicionar(id, 'cancelado'), req.cliente.app) });
  });

  return r;
}
