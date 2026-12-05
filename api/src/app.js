import express from 'express';
import cors from 'cors';
import swaggerUi from 'swagger-ui-express';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { crearAutenticacion } from './autenticacion.js';
import { manejadorErrores, rutaNoEncontrada } from './errores.js';
import { rutasCategorias, rutasProductos } from './rutas/productos.js';
import { rutasPedidos } from './rutas/pedidos.js';
import { crearBroker, rutasEventos } from './eventos.js';

const especificacion = parse(readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'));

export function crearApp({ db, claves, origenes = [], broker = crearBroker() }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: origenes, exposedHeaders: ['Location'] }));
  app.use(express.json({ limit: '100kb' }));

  // Públicas: estado del servicio y documentación
  app.get('/api/v1/salud', (req, res) => {
    res.json({ datos: { estado: 'ok', version: especificacion.info.version, hora: new Date().toISOString() } });
  });
  app.get('/api/v1/openapi.json', (req, res) => res.json(especificacion));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(especificacion, {
      customSiteTitle: 'Mercadito RD · API v1',
      swaggerOptions: { persistAuthorization: true, docExpansion: 'list' },
    }),
  );
  app.get('/', (req, res) => res.redirect('/api/docs'));

  // Protegidas: requieren X-API-Key de una de las dos aplicaciones
  const autenticar = crearAutenticacion(claves);
  app.use('/api/v1/productos', autenticar, rutasProductos(db, broker));
  app.use('/api/v1/categorias', autenticar, rutasCategorias(db));
  app.use('/api/v1/pedidos', autenticar, rutasPedidos(db, broker));
  app.use('/api/v1/eventos', autenticar, rutasEventos(broker));

  app.use(rutaNoEncontrada);
  app.use(manejadorErrores);
  return app;
}
