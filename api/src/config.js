import { fileURLToPath } from 'node:url';

try {
  process.loadEnvFile();
} catch {
  // Sin archivo .env: se usan los valores por defecto de desarrollo.
}

const raiz = fileURLToPath(new URL('../../', import.meta.url));

export const config = {
  puertoApi: Number(process.env.PUERTO_API ?? 3000),
  puertoInventario: Number(process.env.PUERTO_INVENTARIO ?? 5001),
  puertoTienda: Number(process.env.PUERTO_TIENDA ?? 5002),
  rutaDb: process.env.RUTA_DB ?? `${raiz}data/mercadito.db`,
  claves: {
    inventario: process.env.API_KEY_INVENTARIO ?? 'dev-inventario-7f3a9c',
    tienda: process.env.API_KEY_TIENDA ?? 'dev-tienda-2b8e41',
  },
};

config.urlApi = process.env.URL_API ?? `http://localhost:${config.puertoApi}`;
config.origenes = [
  `http://localhost:${config.puertoInventario}`,
  `http://localhost:${config.puertoTienda}`,
];
