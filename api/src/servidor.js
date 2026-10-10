import { crearApp } from './app.js';
import { abrirBaseDatos } from './db.js';
import { config } from './config.js';
import { sembrarSiVacia } from './semilla.js';

export function iniciarApi() {
  const db = abrirBaseDatos(config.rutaDb);
  sembrarSiVacia(db);
  const app = crearApp({ db, claves: config.claves, origenes: config.origenes });
  return new Promise((resolve) => {
    const servidor = app.listen(config.puertoApi, () => {
      console.log(`API REST       → ${config.urlApi}/api/v1`);
      console.log(`Documentación  → ${config.urlApi}/api/docs`);
      resolve({ servidor, db });
    });
  });
}

if (process.argv[1]?.endsWith('servidor.js')) iniciarApi();
