import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { crearApp } from '../api/src/app.js';
import { abrirBaseDatos } from '../api/src/db.js';
import { sembrar } from '../api/src/semilla.js';
import { crearBroker } from '../api/src/eventos.js';

const INVENTARIO = { 'X-API-Key': 'clave-inventario-test' };
const TIENDA = { 'X-API-Key': 'clave-tienda-test' };
const pedido = (cantidad = 1) => ({
  cliente: { nombre: 'Ana Pérez', telefono: '809-555-1234' },
  direccion: 'Calle El Sol 25, Santiago',
  items: [{ productoId: 1, cantidad }],
});

let app;
let db;
beforeEach(() => {
  db = abrirBaseDatos(':memory:');
  sembrar(db);
  app = crearApp({ db, claves: { inventario: INVENTARIO['X-API-Key'], tienda: TIENDA['X-API-Key'] } });
});

const mensajes = async (quien, desde = '') =>
  (await request(app).get(`/api/v1/eventos?desde=${desde}`).set(quien).expect(200)).body.datos;

describe('Mensajería simulada entre las aplicaciones', () => {
  test('los mensajes requieren X-API-Key', async () => {
    await request(app).get('/api/v1/eventos').expect(401);
    await request(app).get('/api/v1/eventos/flujo').expect(401);
  });

  test('un pedido de la Tienda llega como mensaje solo al Inventario', async () => {
    await request(app).post('/api/v1/pedidos').set(TIENDA).send(pedido()).expect(201);
    const [m] = await mensajes(INVENTARIO);
    assert.equal(m.tipo, 'pedido.creado');
    assert.equal(m.origen, 'tienda');
    assert.deepEqual(await mensajes(TIENDA), []);
  });

  test('el cambio de estado llega a la Tienda y la cancelación del cliente al Inventario', async () => {
    const a = (await request(app).post('/api/v1/pedidos').set(TIENDA).send(pedido())).body.datos;
    await request(app).patch(`/api/v1/pedidos/${a.id}`).set(INVENTARIO).send({ estado: 'preparando' }).expect(200);
    assert.equal((await mensajes(TIENDA)).at(-1).tipo, 'pedido.estado_cambiado');
    const b = (await request(app).post('/api/v1/pedidos').set(TIENDA).send(pedido())).body.datos;
    await request(app).post(`/api/v1/pedidos/${b.id}/cancelar`).set(TIENDA).expect(200);
    assert.equal((await mensajes(INVENTARIO)).at(-1).tipo, 'pedido.cancelado');
  });

  test('agotar un producto genera la alerta stock.agotado', async () => {
    db.prepare('UPDATE productos SET stock = 2 WHERE id = 1').run();
    await request(app).post('/api/v1/pedidos').set(TIENDA).send(pedido(2)).expect(201);
    assert.equal((await mensajes(INVENTARIO)).at(-1).tipo, 'stock.agotado');
  });

  test('un pedido rechazado no publica mensajes', async () => {
    db.prepare('UPDATE productos SET stock = 0 WHERE id = 1').run();
    await request(app).post('/api/v1/pedidos').set(TIENDA).send(pedido()).expect(409);
    assert.deepEqual(await mensajes(INVENTARIO), []);
  });

  test('un cambio de producto llega a la Tienda y `desde` devuelve solo lo nuevo', async () => {
    await request(app).patch('/api/v1/productos/1').set(INVENTARIO).send({ stock: 9 }).expect(200);
    const [primero] = await mensajes(TIENDA);
    assert.equal(primero.tipo, 'producto.actualizado');
    await request(app).patch('/api/v1/productos/1').set(INVENTARIO).send({ stock: 8 }).expect(200);
    assert.equal((await mensajes(TIENDA, primero.id)).length, 1);
  });

  test('el broker entrega lo encolado al suscribirse y luego en vivo', () => {
    const broker = crearBroker();
    const recibidos = [];
    const base = { origen: 'tienda', destino: 'inventario', datos: {} };
    broker.publicar({ ...base, tipo: 'a', mensaje: 'en cola' });
    const baja = broker.suscribir('inventario', '', (e) => recibidos.push(e.tipo));
    broker.publicar({ ...base, tipo: 'b', mensaje: 'en vivo' });
    baja();
    broker.publicar({ ...base, tipo: 'c', mensaje: 'tras la baja' });
    assert.deepEqual(recibidos, ['a', 'b']);
  });
});
