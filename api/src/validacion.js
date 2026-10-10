import { z } from 'zod';
import { ErrorApi } from './errores.js';

z.config(z.locales.es());

// Valida `datos` contra un esquema Zod. Si falla, responde 400 con un detalle por campo.
export function validar(esquema, datos) {
  const resultado = esquema.safeParse(datos ?? {});
  if (resultado.success) return resultado.data;
  throw new ErrorApi(
    400,
    'VALIDACION',
    'La solicitud contiene datos inválidos',
    resultado.error.issues.map((i) => ({
      campo: i.path.join('.') || (i.keys ? i.keys.join(', ') : '(cuerpo)'),
      mensaje: i.message,
    })),
  );
}

export const esquemaId = z.object({ id: z.coerce.number().int().positive() });

export const esquemaPaginacion = {
  pagina: z.coerce.number().int().min(1).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(20),
};

export function paginacion(pagina, limite, total) {
  return { pagina, limite, total, totalPaginas: Math.max(1, Math.ceil(total / limite)) };
}

export { z };
