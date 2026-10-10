import { ErrorApi } from './errores.js';

// Cada aplicación cliente se identifica con su propia API key (cabecera X-API-Key)
// y solo puede hacer lo que sus permisos le permiten.
export const PERMISOS = {
  inventario: ['productos:leer', 'productos:escribir', 'pedidos:leer', 'pedidos:gestionar'],
  tienda: ['productos:leer', 'pedidos:leer', 'pedidos:crear', 'pedidos:cancelar'],
};

export function crearAutenticacion(clavesPorApp) {
  const clientes = new Map(
    Object.entries(clavesPorApp).map(([app, clave]) => [clave, { app, permisos: PERMISOS[app] }]),
  );

  return function autenticar(req, res, next) {
    const clave = req.get('X-API-Key');
    if (!clave) {
      throw new ErrorApi(401, 'NO_AUTENTICADO', 'Falta la cabecera X-API-Key');
    }
    const cliente = clientes.get(clave);
    if (!cliente) {
      throw new ErrorApi(401, 'NO_AUTENTICADO', 'La API key no es válida');
    }
    req.cliente = cliente;
    next();
  };
}

export const requierePermiso = (permiso) => (req, res, next) => {
  if (!req.cliente.permisos.includes(permiso)) {
    throw new ErrorApi(
      403,
      'SIN_PERMISO',
      `La aplicación "${req.cliente.app}" no tiene el permiso "${permiso}"`,
    );
  }
  next();
};
