// Arranca los tres procesos del sistema: la API y las dos aplicaciones cliente.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { config } from '../api/src/config.js';
import { iniciarApi } from '../api/src/servidor.js';

function servirApp(nombre, puerto) {
  const app = express();
  // Cada aplicación recibe la URL de la API y SU propia API key.
  app.get('/config.js', (req, res) => {
    res.type('application/javascript').send(
      `window.CONFIG = ${JSON.stringify({ urlApi: `${config.urlApi}/api/v1`, apiKey: config.claves[nombre] })};`,
    );
  });
  app.use('/comun', express.static(fileURLToPath(new URL('../apps/comun/', import.meta.url))));
  app.use(express.static(fileURLToPath(new URL(`../apps/${nombre}/`, import.meta.url))));
  return new Promise((resolve) => {
    const servidor = app.listen(puerto, () => {
      console.log(`App ${nombre.padEnd(10)} → http://localhost:${puerto}`);
      resolve(servidor);
    });
  });
}

export async function iniciarTodo() {
  const api = await iniciarApi();
  const inventario = await servirApp('inventario', config.puertoInventario);
  const tienda = await servirApp('tienda', config.puertoTienda);
  return {
    db: api.db,
    cerrar: () =>
      Promise.all(
        [api.servidor, inventario, tienda].map((s) => new Promise((r) => (s.close(r), s.closeAllConnections()))),
      ),
  };
}

if (process.argv[1]?.endsWith('iniciar.js')) iniciarTodo();
