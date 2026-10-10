import { rmSync } from 'node:fs';
import { abrirBaseDatos, transaccion } from './db.js';
import { config } from './config.js';

// Catálogo inicial de ejemplo (datos ficticios).
export const PRODUCTOS_INICIALES = [
  ['GRA-ARROZ-10', 'Arroz selecto 10 lb', 'Arroz de grano largo, saco de 10 libras', 'Granos', 395, 40],
  ['GRA-HAB-ROJ', 'Habichuelas rojas 1 lb', 'Habichuelas rojas secas', 'Granos', 95, 60],
  ['GRA-HAB-NEG', 'Habichuelas negras 1 lb', 'Habichuelas negras secas', 'Granos', 90, 4],
  ['DES-ACEITE-1L', 'Aceite de soya 1 L', 'Aceite vegetal de soya', 'Despensa', 210, 25],
  ['DES-AZUCAR-5', 'Azúcar crema 5 lb', 'Azúcar crema refinada', 'Despensa', 230, 18],
  ['DES-CAFE-1', 'Café molido 1 lb', 'Café dominicano tostado y molido', 'Despensa', 380, 12],
  ['EMB-SALAMI-1', 'Salami 1 lb', 'Salami tipo cocido', 'Embutidos', 220, 15],
  ['VIV-PLATANO', 'Plátano verde (unidad)', 'Plátano verde para tostones o mangú', 'Víveres', 25, 120],
  ['VIV-YUCA-1', 'Yuca 1 lb', 'Yuca fresca', 'Víveres', 35, 0],
  ['LAC-LECHE-1L', 'Leche entera 1 L', 'Leche UHT entera', 'Lácteos y huevos', 85, 30],
  ['LAC-HUEVOS-30', 'Huevos (cartón de 30)', 'Huevos frescos de granja', 'Lácteos y huevos', 290, 10],
  ['BEB-AGUA-GAL', 'Agua purificada 1 galón', 'Agua purificada en botellón de 1 galón', 'Bebidas', 60, 50],
];

export function sembrar(db) {
  const insertar = db.prepare(`
    INSERT INTO productos (sku, nombre, descripcion, categoria, precio, stock) VALUES (?, ?, ?, ?, ?, ?)`);
  transaccion(db, () => PRODUCTOS_INICIALES.forEach((p) => insertar.run(...p)));
}

export function sembrarSiVacia(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM productos').get().n === 0) sembrar(db);
}

// `npm run semilla` reinicia la base de datos con el catálogo de ejemplo.
if (process.argv[1]?.endsWith('semilla.js')) {
  for (const sufijo of ['', '-wal', '-shm']) rmSync(config.rutaDb + sufijo, { force: true });
  const db = abrirBaseDatos(config.rutaDb);
  sembrar(db);
  db.close();
  console.log(`Base de datos reiniciada en ${config.rutaDb} con ${PRODUCTOS_INICIALES.length} productos`);
}
