// Formato único de error para toda la API:
// { "error": { "codigo": "NO_ENCONTRADO", "mensaje": "...", "detalles": [...] } }
export class ErrorApi extends Error {
  constructor(estado, codigo, mensaje, detalles) {
    super(mensaje);
    this.estado = estado;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

export const noEncontrado = (recurso, id) =>
  new ErrorApi(404, 'NO_ENCONTRADO', `${recurso} con id ${id} no existe`);

export function rutaNoEncontrada(req, res) {
  res.status(404).json({
    error: { codigo: 'RUTA_NO_ENCONTRADA', mensaje: `No existe la ruta ${req.method} ${req.path}` },
  });
}

// eslint-disable-next-line no-unused-vars
export function manejadorErrores(err, req, res, next) {
  if (err instanceof ErrorApi) {
    const error = { codigo: err.codigo, mensaje: err.message };
    if (err.detalles) error.detalles = err.detalles;
    return res.status(err.estado).json({ error });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: { codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo de la solicitud no es un JSON válido' },
    });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: { codigo: 'CUERPO_DEMASIADO_GRANDE', mensaje: 'El cuerpo de la solicitud excede 100 KB' },
    });
  }
  console.error(err);
  res.status(500).json({ error: { codigo: 'ERROR_INTERNO', mensaje: 'Ocurrió un error inesperado' } });
}
