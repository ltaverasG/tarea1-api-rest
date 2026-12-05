# Mercadito RD — API REST que integra dos aplicaciones

Tarea #1 *Implementación de una API* — ISO-810 · Universidad APEC (UNAPEC)

**Presentado por:** Luis Eduardo Taveras Gonzalez · ID: A00116688

Una API REST conecta dos aplicaciones independientes de un colmado dominicano:

- **Inventario** (back-office): administra el catálogo y el stock, y despacha los pedidos.
- **Tienda en línea**: muestra el catálogo con stock en vivo, envía pedidos y deja seguir su estado.

Cada venta de la Tienda descuenta el stock del Inventario en una sola transacción. Cada cambio del Inventario (productos, stock, estado de los pedidos) llega a la Tienda.

![Arquitectura](docs/img/01-arquitectura.png)

## Documentación

| Documento | Contenido |
|---|---|
| 📘 [Documentación de la tarea](docs/DOCUMENTACION.md) | Los 9 pasos de la guía (preparación → pruebas de integración), con capturas |
| 📄 [Versión PDF](docs/Tarea1-API-REST-Luis-Taveras.pdf) | El mismo documento, listo para entregar |
| 🧾 [Contrato OpenAPI](api/openapi.yaml) | Especificación OpenAPI 3.0 (también en `/api/docs` con Swagger UI) |
| ✅ [Pruebas](tests/api.test.js) | 32 pruebas de integración (`npm test`) |

## Inicio rápido

Requiere **Node.js 22.13+**.

```bash
npm install
npm start
```

| Servicio | URL |
|---|---|
| App Inventario | http://localhost:5001 |
| App Tienda | http://localhost:5002 |
| Swagger UI | http://localhost:3000/api/docs |
| API | http://localhost:3000/api/v1 |

Otros comandos: `npm test` (pruebas), `npm run semilla` (reinicia los datos de ejemplo), `npm run capturas` (regenera las imágenes; requiere Chrome o Edge) y `npm run pdf` (genera el PDF).

## Endpoints

| Método | Endpoint | Quién lo usa |
|---|---|---|
| GET | `/api/v1/productos` · `/productos/{id}` · `/categorias` | Inventario y Tienda |
| POST · PUT · PATCH · DELETE | `/api/v1/productos[/{id}]` | Inventario |
| POST · DELETE | `/api/v1/productos/lote` · `/productos?ids=` | Inventario |
| GET | `/api/v1/pedidos` · `/pedidos/{id}` | Inventario y Tienda |
| POST | `/api/v1/pedidos` | Tienda |
| PATCH | `/api/v1/pedidos/{id}` (estado) | Inventario |
| POST | `/api/v1/pedidos/{id}/cancelar` | Tienda |

Cada aplicación se autentica con su propia clave en la cabecera `X-API-Key`. Las claves de desarrollo están en [`.env.example`](.env.example).

## Mensajería simulada

La API publica un mensaje después de cada cambio y lo empuja a la otra aplicación (Server-Sent Events). Cada app tiene un botón **🔔 Mensajes** y alertas emergentes. Con **Simular desconexión** los mensajes esperan en la cola y se entregan al reconectar.

Es una simulación didáctica: el broker vive en memoria (`api/src/eventos.js`), guarda los últimos 100 mensajes y los pierde al reiniciar. Un sistema real usaría RabbitMQ o Kafka.

| Mensaje | De → a |
|---|---|
| `pedido.creado` | Tienda → Inventario |
| `pedido.estado_cambiado` | Inventario → Tienda |
| `pedido.cancelado` | quien cancela → la otra app |
| `stock.bajo` · `stock.agotado` | API → Inventario |
| `producto.creado` · `producto.actualizado` · `producto.eliminado` · `producto.lote_creado` | Inventario → Tienda |

## Tecnologías

Node.js 24 · Express 5 · SQLite (`node:sqlite`) · Zod 4 · OpenAPI 3 + Swagger UI · `node:test` + Supertest · HTML/CSS/JS sin frameworks · Puppeteer (capturas y PDF)

## Estructura

```
api/
  openapi.yaml          contrato de la API
  src/
    app.js              configuración de Express (CORS, JSON, rutas, errores)
    autenticacion.js    API keys y permisos por aplicación
    db.js               esquema SQLite y transacciones
    errores.js          formato único de error
    validacion.js       validación con Zod
    rutas/productos.js  productos, lotes y categorías
    rutas/pedidos.js    pedidos y su ciclo de vida
apps/
  inventario/           aplicación 1 (back-office)
  tienda/               aplicación 2 (tienda en línea)
docs/                   documentación, diagramas e imágenes
scripts/                arranque, capturas y PDF
tests/                  pruebas de integración
```
