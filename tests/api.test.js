import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { crearApp } from '../api/src/app.js';
import { abrirBaseDatos } from '../api/src/db.js';
import { sembrar } from '../api/src/semilla.js';

const INVENTARIO = { 'X-API-Key': 'clave-inventario-test' };
const TIENDA = { 'X-API-Key': 'clave-tienda-test' };
const PEDIDO = {
  cliente: { nombre: 'Ana Pérez', telefono: '809-555-1234' },
  direccion: 'Calle El Sol 25, Santiago',
  items: [{ productoId: 1, cantidad: 2 }, { productoId: 4, cantidad: 1 }],
};

let app;
beforeEach(() => {
  const db = abrirBaseDatos(':memory:');
  sembrar(db);
  app = crearApp({ db, claves: { inventario: INVENTARIO['X-API-Key'], tienda: TIENDA['X-API-Key'] } });
});

const stockDe = async (id) => (await request(app).get(`/api/v1/productos/${id}`).set(TIENDA)).body.datos.stock;

describe('Seguridad: API keys y permisos por aplicación', () => {
  test('la ruta de salud es pública', async () => {
    const res = await request(app).get('/api/v1/salud').expect(200);
    assert.equal(res.body.datos.estado, 'ok');
  });

  test('sin X-API-Key → 401 NO_AUTENTICADO', async () => {
    const res = await request(app).get('/api/v1/productos').expect(401);
    assert.equal(res.body.error.codigo, 'NO_AUTENTICADO');
  });

  test('API key inválida → 401', async () => {
    await request(app).get('/api/v1/productos').set('X-API-Key', 'no-existe').expect(401);
  });

  test('la Tienda no puede crear productos → 403 SIN_PERMISO', async () => {
    const res = await request(app)
      .post('/api/v1/productos')
      .set(TIENDA)
      .send({ sku: 'X-1', nombre: 'Prueba', categoria: 'Otros', precio: 1, stock: 1 })
      .expect(403);
    assert.equal(res.body.error.codigo, 'SIN_PERMISO');
  });

  test('el Inventario no puede crear pedidos → 403', async () => {
    await request(app).post('/api/v1/pedidos').set(INVENTARIO).send(PEDIDO).expect(403);
  });
});

describe('Productos (CRUD)', () => {
  test('lista paginada con el formato { datos, paginacion }', async () => {
    const res = await request(app).get('/api/v1/productos?limite=5&pagina=2').set(TIENDA).expect(200);
    assert.equal(res.body.datos.length, 5);
    assert.deepEqual(res.body.paginacion, { pagina: 2, limite: 5, total: 12, totalPaginas: 3 });
  });

  test('filtros: búsqueda, categoría y solo disponibles', async () => {
    const buscar = await request(app).get('/api/v1/productos?buscar=habichuelas').set(TIENDA);
    assert.equal(buscar.body.datos.length, 2);
    const categoria = await request(app).get('/api/v1/productos?categoria=bebidas').set(TIENDA);
    assert.deepEqual(categoria.body.datos.map((p) => p.sku), ['BEB-AGUA-GAL']);
    const disponibles = await request(app).get('/api/v1/productos?disponibles=true').set(TIENDA);
    assert.ok(disponibles.body.datos.every((p) => p.stock > 0));
    assert.equal(disponibles.body.paginacion.total, 11);
  });

  test('crear → 201 con cabecera Location y campos en camelCase', async () => {
    const res = await request(app)
      .post('/api/v1/productos')
      .set(INVENTARIO)
      .send({ sku: 'des-sal-1', nombre: 'Sal refinada 1 lb', categoria: 'Despensa', precio: 25, stock: 40 })
      .expect(201);
    assert.equal(res.headers.location, `/api/v1/productos/${res.body.datos.id}`);
    assert.equal(res.body.datos.sku, 'DES-SAL-1');
    assert.equal(res.body.datos.activo, true);
    assert.ok(res.body.datos.creadoEn);
  });

  test('validación → 400 con detalle por campo', async () => {
    const res = await request(app)
      .post('/api/v1/productos')
      .set(INVENTARIO)
      .send({ sku: 'a', nombre: '', categoria: 'Despensa', precio: -5, stock: 1.5, color: 'rojo' })
      .expect(400);
    assert.equal(res.body.error.codigo, 'VALIDACION');
    const campos = res.body.error.detalles.map((d) => d.campo);
    for (const c of ['sku', 'nombre', 'precio', 'stock', 'color']) assert.ok(campos.includes(c), `falta ${c}`);
  });

  test('SKU duplicado → 409', async () => {
    const res = await request(app)
      .post('/api/v1/productos')
      .set(INVENTARIO)
      .send({ sku: 'GRA-ARROZ-10', nombre: 'Otro arroz', categoria: 'Granos', precio: 1, stock: 1 })
      .expect(409);
    assert.equal(res.body.error.codigo, 'SKU_DUPLICADO');
  });

  test('PUT reemplaza y PATCH actualiza solo lo enviado', async () => {
    const put = await request(app)
      .put('/api/v1/productos/2')
      .set(INVENTARIO)
      .send({ sku: 'GRA-HAB-ROJ', nombre: 'Habichuelas rojas 2 lb', categoria: 'Granos', precio: 180, stock: 10 })
      .expect(200);
    assert.equal(put.body.datos.descripcion, '');
    const patch = await request(app).patch('/api/v1/productos/2').set(INVENTARIO).send({ stock: 99 }).expect(200);
    assert.equal(patch.body.datos.stock, 99);
    assert.equal(patch.body.datos.precio, 180);
  });

  test('PATCH vacío → 400', async () => {
    await request(app).patch('/api/v1/productos/2').set(INVENTARIO).send({}).expect(400);
  });

  test('producto inexistente → 404 NO_ENCONTRADO; id no numérico → 400', async () => {
    const res = await request(app).get('/api/v1/productos/999').set(TIENDA).expect(404);
    assert.equal(res.body.error.codigo, 'NO_ENCONTRADO');
    await request(app).get('/api/v1/productos/abc').set(TIENDA).expect(400);
  });

  test('desactivar oculta el producto de la Tienda', async () => {
    await request(app).patch('/api/v1/productos/1').set(INVENTARIO).send({ activo: false }).expect(200);
    const tienda = await request(app).get('/api/v1/productos?limite=100').set(TIENDA);
    assert.ok(!tienda.body.datos.some((p) => p.id === 1));
    const inventario = await request(app).get('/api/v1/productos?limite=100&incluirInactivos=true').set(INVENTARIO);
    assert.ok(inventario.body.datos.some((p) => p.id === 1));
  });

  test('DELETE → 204; con pedidos → 409 PRODUCTO_CON_PEDIDOS', async () => {
    await request(app).delete('/api/v1/productos/12').set(INVENTARIO).expect(204);
    await request(app).get('/api/v1/productos/12').set(INVENTARIO).expect(404);
    await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO).expect(201);
    const res = await request(app).delete('/api/v1/productos/1').set(INVENTARIO).expect(409);
    assert.equal(res.body.error.codigo, 'PRODUCTO_CON_PEDIDOS');
  });
});

describe('Operaciones por lotes', () => {
  test('POST /productos/lote crea todos', async () => {
    const res = await request(app)
      .post('/api/v1/productos/lote')
      .set(INVENTARIO)
      .send({
        productos: [
          { sku: 'BEB-JUGO-1', nombre: 'Jugo de china 1 L', categoria: 'Bebidas', precio: 120, stock: 20 },
          { sku: 'BEB-MALTA', nombre: 'Malta 12 oz', categoria: 'Bebidas', precio: 60, stock: 48 },
        ],
      })
      .expect(201);
    assert.equal(res.body.total, 2);
  });

  test('POST /productos/lote es todo o nada: un error y no se guarda ninguno', async () => {
    const res = await request(app)
      .post('/api/v1/productos/lote')
      .set(INVENTARIO)
      .send({
        productos: [
          { sku: 'BEB-JUGO-1', nombre: 'Jugo de china 1 L', categoria: 'Bebidas', precio: 120, stock: 20 },
          { sku: 'GRA-ARROZ-10', nombre: 'Duplicado', categoria: 'Granos', precio: 1, stock: 1 },
          { sku: 'BEB-X', nombre: 'Sin precio', categoria: 'Bebidas', stock: 1 },
        ],
      })
      .expect(400);
    assert.deepEqual(res.body.error.detalles.map((d) => d.indice), [1, 2]);
    const lista = await request(app).get('/api/v1/productos?buscar=jugo').set(INVENTARIO);
    assert.equal(lista.body.datos.length, 0);
  });

  test('DELETE /productos?ids= devuelve el resultado por id', async () => {
    await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO).expect(201);
    const res = await request(app).delete('/api/v1/productos?ids=1,11,12,999').set(INVENTARIO).expect(200);
    assert.deepEqual(res.body.datos, { eliminados: [11, 12], noEncontrados: [999], conPedidos: [1] });
  });
});

describe('Integración Tienda → API → Inventario (pedidos)', () => {
  test('crear pedido descuenta el stock y calcula el total en el servidor', async () => {
    const antes = [await stockDe(1), await stockDe(4)];
    const res = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO).expect(201);
    const pedido = res.body.datos;
    assert.equal(pedido.estado, 'pendiente');
    assert.equal(pedido.total, 2 * 395 + 210);
    assert.equal(pedido.items[0].subtotal, 790);
    assert.equal(res.headers.location, `/api/v1/pedidos/${pedido.id}`);
    assert.deepEqual([await stockDe(1), await stockDe(4)], [antes[0] - 2, antes[1] - 1]);
  });

  test('el Inventario ve el pedido creado por la Tienda', async () => {
    const { body } = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO);
    const lista = await request(app).get('/api/v1/pedidos?estado=pendiente').set(INVENTARIO).expect(200);
    assert.equal(lista.body.datos[0].id, body.datos.id);
    assert.equal(lista.body.datos[0].cliente.nombre, 'Ana Pérez');
  });

  test('líneas repetidas del mismo producto se suman', async () => {
    const res = await request(app)
      .post('/api/v1/pedidos')
      .set(TIENDA)
      .send({ ...PEDIDO, items: [{ productoId: 2, cantidad: 1 }, { productoId: 2, cantidad: 2 }] })
      .expect(201);
    assert.equal(res.body.datos.items.length, 1);
    assert.equal(res.body.datos.items[0].cantidad, 3);
  });

  test('stock insuficiente → 409 y no se descuenta nada', async () => {
    const res = await request(app)
      .post('/api/v1/pedidos')
      .set(TIENDA)
      .send({ ...PEDIDO, items: [{ productoId: 1, cantidad: 1 }, { productoId: 3, cantidad: 10 }] })
      .expect(409);
    assert.equal(res.body.error.codigo, 'STOCK_INSUFICIENTE');
    assert.deepEqual(res.body.error.detalles, [
      { productoId: 3, nombre: 'Habichuelas negras 1 lb', solicitado: 10, disponible: 4 },
    ]);
    assert.equal(await stockDe(1), 40);
  });

  test('producto agotado o inexistente → 409 / 422', async () => {
    await request(app).post('/api/v1/pedidos').set(TIENDA).send({ ...PEDIDO, items: [{ productoId: 9, cantidad: 1 }] }).expect(409);
    const res = await request(app)
      .post('/api/v1/pedidos')
      .set(TIENDA)
      .send({ ...PEDIDO, items: [{ productoId: 999, cantidad: 1 }] })
      .expect(422);
    assert.equal(res.body.error.codigo, 'PRODUCTO_NO_DISPONIBLE');
  });

  test('teléfono no dominicano y carrito vacío → 400', async () => {
    const res = await request(app)
      .post('/api/v1/pedidos')
      .set(TIENDA)
      .send({ ...PEDIDO, cliente: { nombre: 'Ana', telefono: '305-555-1234' }, items: [] })
      .expect(400);
    const campos = res.body.error.detalles.map((d) => d.campo);
    assert.deepEqual(campos.sort(), ['cliente.telefono', 'items']);
  });

  test('ciclo de vida: pendiente → preparando → enviado → entregado', async () => {
    const { body } = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO);
    for (const estado of ['preparando', 'enviado', 'entregado']) {
      const res = await request(app).patch(`/api/v1/pedidos/${body.datos.id}`).set(INVENTARIO).send({ estado }).expect(200);
      assert.equal(res.body.datos.estado, estado);
    }
    const tienda = await request(app).get(`/api/v1/pedidos/${body.datos.id}`).set(TIENDA).expect(200);
    assert.equal(tienda.body.datos.estado, 'entregado');
  });

  test('transición inválida → 409 TRANSICION_INVALIDA', async () => {
    const { body } = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO);
    const res = await request(app).patch(`/api/v1/pedidos/${body.datos.id}`).set(INVENTARIO).send({ estado: 'entregado' }).expect(409);
    assert.equal(res.body.error.codigo, 'TRANSICION_INVALIDA');
    assert.deepEqual(res.body.error.detalles.permitidos, ['preparando', 'cancelado']);
  });

  test('cancelar desde el Inventario devuelve el stock', async () => {
    const { body } = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO);
    await request(app).patch(`/api/v1/pedidos/${body.datos.id}`).set(INVENTARIO).send({ estado: 'preparando' });
    await request(app).patch(`/api/v1/pedidos/${body.datos.id}`).set(INVENTARIO).send({ estado: 'cancelado' }).expect(200);
    assert.equal(await stockDe(1), 40);
  });

  test('el cliente cancela un pedido pendiente; luego de prepararse ya no puede', async () => {
    const a = (await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO)).body.datos;
    await request(app).post(`/api/v1/pedidos/${a.id}/cancelar`).set(TIENDA).expect(200);
    assert.equal(await stockDe(1), 40);

    const b = (await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO)).body.datos;
    await request(app).patch(`/api/v1/pedidos/${b.id}`).set(INVENTARIO).send({ estado: 'preparando' });
    const res = await request(app).post(`/api/v1/pedidos/${b.id}/cancelar`).set(TIENDA).expect(409);
    assert.equal(res.body.error.codigo, 'TRANSICION_INVALIDA');
  });

  test('la Tienda no puede cambiar el estado de un pedido → 403', async () => {
    const { body } = await request(app).post('/api/v1/pedidos').set(TIENDA).send(PEDIDO);
    await request(app).patch(`/api/v1/pedidos/${body.datos.id}`).set(TIENDA).send({ estado: 'entregado' }).expect(403);
  });
});

describe('Errores generales', () => {
  test('JSON mal formado → 400 JSON_INVALIDO', async () => {
    const res = await request(app)
      .post('/api/v1/productos')
      .set(INVENTARIO)
      .set('Content-Type', 'application/json')
      .send('{"sku": ')
      .expect(400);
    assert.equal(res.body.error.codigo, 'JSON_INVALIDO');
  });

  test('ruta inexistente → 404 RUTA_NO_ENCONTRADA', async () => {
    const res = await request(app).get('/api/v1/clientes').expect(404);
    assert.equal(res.body.error.codigo, 'RUTA_NO_ENCONTRADA');
  });

  test('la especificación OpenAPI se publica en /api/v1/openapi.json', async () => {
    const res = await request(app).get('/api/v1/openapi.json').expect(200);
    assert.equal(res.body.openapi, '3.0.3');
    assert.ok(res.body.paths['/pedidos/{id}/cancelar']);
  });
});
