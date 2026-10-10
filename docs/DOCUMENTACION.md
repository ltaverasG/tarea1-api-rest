# Tarea #1 — Implementación de una API REST

**Proyecto:** Mercadito RD — integración de un *Inventario* (back-office) y una *Tienda en línea* mediante una API REST  
**Autor:** Luis Eduardo Taveras Gonzalez · ID: A00116688  
**Asignatura:** ISO-810 · Universidad APEC (UNAPEC)

Este documento recorre los nueve pasos de la guía de la tarea, desde la preparación hasta las pruebas de integración. Todas las capturas se tomaron del sistema funcionando; las genera el script `npm run capturas`, que recorre el flujo real con un navegador automatizado.

## Contenido

1. [Preparación](#1-preparación)
2. [Análisis de requisitos de negocio](#2-análisis-de-requisitos-de-negocio)
3. [Semántica del dominio](#3-semántica-del-dominio)
4. [Evaluación de la arquitectura técnica](#4-evaluación-de-la-arquitectura-técnica)
5. [Estándares y directrices](#5-estándares-y-directrices)
6. [Diseño](#6-diseño)
7. [Planificación de endpoints](#7-planificación-de-endpoints)
8. [Documentación de la API (OpenAPI)](#8-documentación-de-la-api-openapi)
9. [Pruebas de integración](#9-pruebas-de-integración)
10. [Cómo ejecutar el proyecto](#10-cómo-ejecutar-el-proyecto)

---

## 1. Preparación

El objetivo es construir una API que **vincule dos aplicaciones y les permita intercambiar datos**. Ambas aplicaciones son de mi dominio: las diseñé y programé para este proyecto, igual que la API.

| | Aplicación 1: **Inventario** | Aplicación 2: **Tienda** |
|---|---|---|
| Usuario | Encargado del colmado | Cliente |
| Propósito | Administrar productos, precios y stock; despachar pedidos | Ver el catálogo, comprar y seguir el pedido |
| Dirección | `http://localhost:5001` | `http://localhost:5002` |
| Datos que **envía** | Productos, ajustes de stock, cambios de estado del pedido | Pedidos nuevos, cancelaciones |
| Datos que **recibe** | Pedidos de la Tienda | Catálogo con stock en vivo, estado de sus pedidos |

Las dos aplicaciones **no comparten código ni base de datos**: todo intercambio pasa por la API (`http://localhost:3000/api/v1`).

Decisiones tomadas en esta etapa (se detallan en los pasos 4 y 5):

- Estilo arquitectónico: **REST** sobre HTTP con JSON.
- Versionado en la URL: `/api/v1`.
- Nomenclatura en español, recursos en plural, campos en camelCase.
- Un formato único para respuestas y errores.
- Documentación con **OpenAPI 3** y pruebas automatizadas desde el inicio.

![Arquitectura de la integración](img/01-arquitectura.png)

## 2. Análisis de requisitos de negocio

**Escenario.** Un colmado dominicano quiere vender en línea sin perder el control de su inventario. Hoy el stock se lleva aparte de las ventas, así que se pueden vender productos que ya no hay. La API debe mantener **una sola fuente de verdad** para el stock y los pedidos.

> Los requisitos los definí yo como desarrollador a partir de este escenario; no hubo partes interesadas externas.

**¿Cuál es el propósito de la API?** Conectar la tienda en línea con el inventario para que cada venta descuente el stock en el acto, y para que el colmado reciba y despache los pedidos.

**Objetivos de negocio**

| # | Objetivo | Cómo lo cumple la API |
|---|---|---|
| O1 | No vender lo que no hay | El pedido valida y descuenta el stock en **una transacción**; si falta stock responde `409 STOCK_INSUFICIENTE` |
| O2 | Que el cliente vea precios y existencias reales | La Tienda lee el catálogo de la API cada 5 s |
| O3 | Que el colmado se entere de los pedidos al momento | El Inventario consulta los pedidos cada 4 s y avisa de los nuevos |
| O4 | Que el cliente sepa en qué va su pedido | Ciclo de estados `pendiente → preparando → enviado → entregado` |
| O5 | Que cada aplicación solo haga lo que le corresponde | Una API key por aplicación, con permisos distintos (`403 SIN_PERMISO`) |

**Usuarios y escenarios de uso**

| Usuario (aplicación) | Escenario |
|---|---|
| Encargado (Inventario) | Agrega un producto nuevo, corrige un precio, ajusta el stock tras recibir mercancía, desactiva un producto |
| Encargado (Inventario) | Ve un pedido nuevo, lo prepara, lo envía y lo marca como entregado; o lo cancela y el stock vuelve |
| Cliente (Tienda) | Busca y filtra productos por categoría, arma un carrito y envía el pedido con su nombre, teléfono y dirección |
| Cliente (Tienda) | Sigue el estado de su pedido y lo cancela mientras siga pendiente |

**Requisitos no funcionales:** respuestas en JSON; mensajes de error comprensibles y en español; validación de todos los datos de entrada; documentación interactiva; pruebas automatizadas reproducibles.

## 3. Semántica del dominio

Antes de diseñar los endpoints, definí qué significa cada término del negocio para que la API los use siempre igual.

| Término | Definición en este sistema |
|---|---|
| **Producto** | Artículo que el colmado vende. Lo identifica un **SKU** único (ej. `GRA-ARROZ-10`). Tiene precio en RD$, categoría y stock. |
| **Stock** | Unidades disponibles para vender. Nunca puede ser negativo. Solo lo cambian el Inventario (ajustes) y los pedidos (descuento/devolución). |
| **Producto activo** | Visible y vendible en la Tienda. Un producto con historial de pedidos no se borra: se **desactiva** para conservar el historial. |
| **Categoría** | Agrupación para navegar el catálogo (Granos, Despensa, Bebidas…). Se deriva de los productos activos. |
| **Pedido** | Solicitud de compra de un cliente: datos de contacto, dirección y una o más líneas. El **total lo calcula el servidor**, nunca el cliente. |
| **Línea de pedido (item)** | Producto + cantidad + **precio unitario congelado** al momento de la compra (si el precio cambia después, el pedido no cambia). |
| **Estado del pedido** | `pendiente` (recién creado) → `preparando` → `enviado` → `entregado`. `cancelado` es posible desde pendiente o preparando y devuelve el stock. |
| **Cliente** | Persona que compra en la Tienda; se identifica por nombre y teléfono dominicano (809/829/849). No requiere cuenta. |
| **Aplicación cliente** | Programa que consume la API (Inventario o Tienda). Se identifica con su API key. |

![Modelo de dominio y ciclo de vida del pedido](img/02-modelo-dominio.png)

## 4. Evaluación de la arquitectura técnica

Comparé los tres estilos que propone la guía según las necesidades de este proyecto:

| Criterio | **REST** | GraphQL | gRPC |
|---|---|---|---|
| Ajuste al dominio (CRUD de productos + acciones sobre pedidos) | ✅ Natural: recursos y verbos HTTP | ✅ Posible, pero más esquema que escribir | ⚠️ Pensado para servicio a servicio |
| Consumo desde el navegador | ✅ `fetch` nativo | ✅ Requiere cliente o consultas a mano | ❌ Necesita gRPC-Web y un proxy |
| Caché HTTP, códigos de estado, herramientas (curl, Swagger) | ✅ Todo estándar | ⚠️ Todo va por `POST /graphql` y siempre devuelve 200 | ❌ Binario (Protobuf) |
| Complejidad para dos clientes con necesidades simples | ✅ Baja | ⚠️ Media | ⚠️ Media/alta |
| Documentación interactiva | ✅ OpenAPI / Swagger UI | ✅ GraphiQL | ⚠️ Limitada |

**Decisión: REST con JSON.** Los dos clientes son aplicaciones web con necesidades de datos sencillas y predecibles. REST aprovecha los métodos y códigos de HTTP para expresar las reglas de negocio (`201`, `404`, `409`…), se prueba con cualquier herramienta y se documenta con OpenAPI, que pide la tarea. GraphQL no resolvería un problema real aquí (no hay sobre-consulta) y gRPC no corre directamente en el navegador.

**Tecnologías elegidas**

| Capa | Tecnología | Motivo |
|---|---|---|
| Servidor | **Node.js 24 + Express 5** | Ligero; Express 5 captura errores en rutas sin código extra |
| Base de datos | **SQLite** (`node:sqlite`, incluido en Node) | Transacciones ACID y restricciones `CHECK`/`FOREIGN KEY` sin instalar un servidor |
| Validación | **Zod 4** (mensajes en español) | Un esquema por operación; errores por campo |
| Seguridad | API key por aplicación (`X-API-Key`) + permisos | Identifica qué aplicación llama y limita lo que puede hacer |
| CORS | `cors` | Solo admite los orígenes de las dos aplicaciones |
| Documentación | **OpenAPI 3.0** + Swagger UI | Documentación interactiva en `/api/docs` |
| Pruebas | `node:test` + **Supertest** | Pruebas de integración HTTP sin levantar puertos |
| Clientes | HTML + CSS + JavaScript (sin frameworks) | Dos apps independientes; muestran que cualquier cliente HTTP puede integrarse |

**Comunicación entre las apps:** cada aplicación consulta la API periódicamente (*polling*: 4 s el Inventario, 5 s la Tienda). Se descartaron WebSockets por simplicidad; la sección de mejoras lo retoma.

![Flujo de intercambio de datos](img/03-flujo-integracion.png)

## 5. Estándares y directrices

Las reglas siguientes aplican a todos los endpoints.

**Nomenclatura**

| Pregunta de la guía | Regla adoptada | Ejemplo |
|---|---|---|
| ¿Plural o singular? | **Plural**, sustantivos en español | `/productos`, `/pedidos`, `/categorias` |
| ¿camelCase o snake_case? | **camelCase** en el JSON; snake_case solo dentro de la base de datos | `precioUnitario`, `creadoEn` |
| URLs con varias palabras | kebab-case, minúsculas | `/productos/lote` |
| Códigos de error | MAYÚSCULAS_CON_GUION_BAJO | `STOCK_INSUFICIENTE` |

**Diseño de URLs**

- Base versionada: `/api/v1`. Un cambio incompatible crearía `/api/v2` sin romper a los clientes actuales.
- **Máximo un nivel de anidamiento** (`/pedidos/{id}/cancelar`); las relaciones se resuelven en el cuerpo (`items[].productoId`), no con rutas largas.
- Los filtros, la búsqueda y la paginación van en la *query string*: `?buscar=`, `?categoria=`, `?estado=`, `?pagina=1&limite=20` (límite máximo: 100).

**Uso de los métodos HTTP:** se siguen las convenciones RESTful; no se envía todo por POST.

| Método | Uso | Respuesta exitosa |
|---|---|---|
| `GET` | Leer (seguro e idempotente) | `200` |
| `POST` | Crear o ejecutar una acción | `201` + cabecera `Location` (creación) / `200` (acción) |
| `PUT` | Reemplazar el recurso completo | `200` |
| `PATCH` | Modificar solo los campos enviados | `200` |
| `DELETE` | Eliminar | `204` sin cuerpo (o `200` con resultado en lotes) |

**Formato de respuestas**

```json
// Éxito: un recurso
{ "datos": { "id": 1, "nombre": "Arroz selecto 10 lb", "...": "..." } }

// Éxito: una colección
{ "datos": [ ... ], "paginacion": { "pagina": 1, "limite": 20, "total": 12, "totalPaginas": 1 } }

// Error: siempre la misma forma
{ "error": { "codigo": "VALIDACION", "mensaje": "La solicitud contiene datos inválidos",
             "detalles": [ { "campo": "precio", "mensaje": "Demasiado pequeño: ..." } ] } }
```

**Catálogo de errores**

| HTTP | `codigo` | Cuándo |
|---|---|---|
| 400 | `VALIDACION` | Campos faltantes, tipos incorrectos, campos no permitidos, id no numérico |
| 400 | `JSON_INVALIDO` | El cuerpo no es JSON válido |
| 401 | `NO_AUTENTICADO` | Falta `X-API-Key` o no es válida |
| 403 | `SIN_PERMISO` | La aplicación no tiene permiso para esa operación |
| 404 | `NO_ENCONTRADO` / `RUTA_NO_ENCONTRADA` | El recurso o la ruta no existen |
| 409 | `SKU_DUPLICADO` | Ya existe un producto con ese SKU |
| 409 | `STOCK_INSUFICIENTE` | El pedido pide más unidades de las disponibles |
| 409 | `PRODUCTO_CON_PEDIDOS` | Se intenta borrar un producto que aparece en pedidos |
| 409 | `TRANSICION_INVALIDA` | Cambio de estado no permitido (ej. `entregado → pendiente`) |
| 413 | `CUERPO_DEMASIADO_GRANDE` | Cuerpo mayor de 100 KB |
| 422 | `PRODUCTO_NO_DISPONIBLE` | El pedido incluye un producto inexistente o inactivo |
| 500 | `ERROR_INTERNO` | Error inesperado (no expone detalles internos) |

**Seguridad: permisos por aplicación**

| Permiso | Inventario | Tienda |
|---|:-:|:-:|
| `productos:leer` | ✅ | ✅ |
| `productos:escribir` | ✅ | |
| `pedidos:leer` | ✅ | ✅ |
| `pedidos:crear` | | ✅ |
| `pedidos:gestionar` (cambiar estado) | ✅ | |
| `pedidos:cancelar` (acción del cliente) | | ✅ |

## 6. Diseño

Traduje los requisitos a **recursos** y a las **operaciones** que expone cada uno:

| Recurso | Representa | Operaciones |
|---|---|---|
| `productos` | Catálogo e inventario | Listar (filtros + paginación), obtener, crear, reemplazar, actualizar parcial, eliminar, crear por lote, eliminar por lote |
| `categorias` | Agrupación derivada de los productos activos | Listar |
| `pedidos` | Compras de los clientes con sus líneas | Listar (filtro por estado/teléfono), obtener, crear, cambiar estado, cancelar (acción del cliente) |

**Reglas de negocio que impone la API**, sin depender de que las aplicaciones las respeten:

1. El **total** y los **subtotales** los calcula el servidor con el precio vigente; el cliente solo envía `productoId` y `cantidad`.
2. Crear un pedido es **atómico**: se verifica el stock de todas las líneas y se descuenta dentro de una transacción. Si una línea falla, no se guarda nada.
3. Si el mismo producto viene en varias líneas, las cantidades se suman antes de validar.
4. Cancelar un pedido **devuelve** las unidades al stock.
5. El cliente (Tienda) solo puede cancelar un pedido **pendiente**; el Inventario puede cancelarlo también mientras se prepara.
6. Un producto con historial de pedidos no se borra; se desactiva (`PATCH { "activo": false }`) y desaparece de la Tienda.

**Prototipo de interfaz.** Antes de cerrar el contrato construí las dos aplicaciones cliente como prototipos funcionales. Probar el diseño "desde el otro lado" llevó a varios ajustes: el endpoint `/categorias` para los filtros de la Tienda, el parámetro `incluirInactivos` para el Inventario, y el detalle `solicitado`/`disponible` en el error de stock para que la Tienda pueda explicárselo al cliente.

## 7. Planificación de endpoints

Base: `http://localhost:3000/api/v1`. Todos (salvo `/salud`) requieren `X-API-Key`.

| Método | Endpoint | Descripción | Permiso | Éxito |
|---|---|---|---|---|
| GET | `/salud` | Estado del servicio | público | 200 |
| GET | `/productos` | Listar (`buscar`, `categoria`, `disponibles`, `incluirInactivos`, `pagina`, `limite`) | productos:leer | 200 |
| POST | `/productos` | Crear producto | productos:escribir | 201 |
| GET | `/productos/{id}` | Obtener producto | productos:leer | 200 |
| PUT | `/productos/{id}` | Reemplazar producto | productos:escribir | 200 |
| PATCH | `/productos/{id}` | Actualizar campos (ej. stock) | productos:escribir | 200 |
| DELETE | `/productos/{id}` | Eliminar producto | productos:escribir | 204 |
| POST | `/productos/lote` | **Lote:** crear hasta 50 productos (todo o nada) | productos:escribir | 201 |
| DELETE | `/productos?ids=1,2,3` | **Lote:** eliminar varios, con resultado por id | productos:escribir | 200 |
| GET | `/categorias` | Categorías con productos activos | productos:leer | 200 |
| GET | `/pedidos` | Listar (`estado`, `telefono`, `pagina`, `limite`) | pedidos:leer | 200 |
| POST | `/pedidos` | Crear pedido (descuenta stock) | pedidos:crear | 201 |
| GET | `/pedidos/{id}` | Obtener pedido | pedidos:leer | 200 |
| PATCH | `/pedidos/{id}` | Cambiar estado | pedidos:gestionar | 200 |
| POST | `/pedidos/{id}/cancelar` | **Sub-recurso de acción:** cancelación por el cliente | pedidos:cancelar | 200 |

**Acciones especiales.** La guía plantea dos opciones para acciones fuera del CRUD:

- Cambiar el estado es una **modificación del recurso**, así que usa `PATCH /pedidos/{id}`.
- "Cancelar" desde la Tienda es una **acción de negocio** con reglas propias (solo pendiente, solo el cliente) y está ligada a un pedido concreto, así que es una **operación de sub-recurso**: `POST /pedidos/{id}/cancelar`.

**Operaciones por lotes y manejo de errores**

- `POST /productos/lote` es **todo o nada**: si cualquier producto es inválido o su SKU ya existe (en la base o dentro del mismo lote), no se guarda ninguno. La respuesta indica el `indice` de cada producto con error.
- `DELETE /productos?ids=` tiene **resultado parcial**: borra los que puede y reporta `eliminados`, `noEncontrados` y `conPedidos`. Borrar es idempotente, así que repetir la solicitud es seguro.

## 8. Documentación de la API (OpenAPI)

El contrato completo está en [`api/openapi.yaml`](../api/openapi.yaml) (OpenAPI 3.0.3). Por cada endpoint describe la URL, el método, los parámetros, los esquemas de entrada y salida, los ejemplos y **todos los códigos de estado**. La API lo publica de dos formas:

- **Swagger UI interactivo:** `http://localhost:3000/api/docs`. Con el botón *Authorize* se ingresa una API key y se prueban los endpoints desde el navegador.
- **JSON para herramientas:** `http://localhost:3000/api/v1/openapi.json` (sirve para importar en Postman o generar clientes).

![Swagger UI: vista general](img/04-swagger-general.png)

Detalle de `POST /pedidos` con su ejemplo de solicitud y las respuestas documentadas (201, 400, 403, 409, 422):

![Swagger UI: POST /pedidos](img/05-swagger-post-pedidos.png)

## 9. Pruebas de integración

Probé la integración de tres formas: (a) con las dos aplicaciones intercambiando datos de verdad, (b) con solicitudes HTTP directas y (c) con una suite automatizada.

### 9.a Recorrido con las dos aplicaciones

**1. Inventario: catálogo inicial.** Muestra métricas, stock con alertas (stock bajo, agotado) y acciones por producto.

![Inventario: productos](img/06-inventario-productos.png)

**2. La API rechaza datos inválidos.** El Inventario envía un producto mal llenado. La API responde `400 VALIDACION` con un detalle por campo, y la app marca en rojo los campos que la API rechazó.

![Inventario: validación](img/07-inventario-validacion.png)

**3. El Inventario crea un producto** (`POST /productos` → `201`).

![Inventario: producto creado](img/08-inventario-producto-creado.png)

**4. La Tienda recibe el catálogo** (`GET /productos`, `GET /categorias`) con precios y stock reales, incluido el aviso "¡Solo quedan 4!".

![Tienda: catálogo](img/09-tienda-catalogo.png)

**5. El producto creado en el Inventario ya aparece en la Tienda**: primer intercambio, Inventario → API → Tienda.

![Tienda: producto nuevo](img/10-tienda-producto-nuevo.png)

**6. El cliente arma el carrito y completa sus datos.**

![Tienda: carrito](img/11-tienda-carrito.png)

**7. La Tienda envía el pedido** (`POST /pedidos` → `201`). El total lo calcula la API y el pedido aparece en "Mis pedidos".

![Tienda: pedido enviado](img/12-tienda-pedido-enviado.png)

**8. El Inventario recibe el pedido**: segundo intercambio, Tienda → API → Inventario. El aviso aparece solo, en la siguiente sincronización.

![Inventario: pedido recibido](img/13-inventario-pedido-recibido.png)

**9. El stock ya se descontó:** el arroz bajó de 40 a 38, el aceite de 25 a 24 y la sal de 40 a 38. La app resalta en amarillo las filas que cambiaron en la última sincronización.

![Inventario: stock descontado](img/14-inventario-stock-descontado.png)

**10. El Inventario avanza el pedido** (`PATCH /pedidos/1 { "estado": "preparando" }`).

![Inventario: cambio de estado](img/15-inventario-cambio-estado.png)

**11. La Tienda ve el nuevo estado**: tercer intercambio, Inventario → API → Tienda.

![Tienda: seguimiento](img/16-tienda-seguimiento.png)

**12. Conflicto entre las dos apps.** El cliente pone 4 habichuelas negras en el carrito. Antes de que confirme, el Inventario baja el stock a 1. La API rechaza el pedido con `409 STOCK_INSUFICIENTE` y no descuenta nada; la Tienda explica el problema con los datos `solicitado`/`disponible` de la respuesta.

![Tienda: stock insuficiente](img/17-tienda-stock-insuficiente.png)

### 9.b Solicitudes HTTP directas

Solicitudes reales y sus respuestas tal como las devolvió la API.

**Intercambio de datos.** La Tienda consulta y pide; el Inventario gestiona.

![HTTP: intercambio](img/18-http-intercambio.png)

**Manejo de errores.** Todos los errores comparten el mismo formato: 401 sin clave, 403 por permisos, 400 por validación, 409 por stock y 409 por transición inválida.

![HTTP: errores](img/19-http-errores.png)

### 9.c Pruebas automatizadas

`npm test` ejecuta **32 pruebas de integración** contra la API. Cada prueba arranca con una base de datos nueva en memoria. Cubren seguridad y permisos, el CRUD con validaciones, las operaciones por lotes, el flujo completo de pedidos entre las dos aplicaciones y los errores generales.

![Pruebas automatizadas](img/20-pruebas-automatizadas.png)

### Matriz de verificación

| Verificación | Resultado |
|---|---|
| Los parámetros que envía cada app coinciden con el contrato OpenAPI | ✅ Validados por Zod; cualquier campo extra o mal tipado → 400 |
| Las respuestas tienen la estructura esperada (`datos`, `paginacion`, `error`) | ✅ Cubierto por las pruebas |
| Inventario → Tienda: producto nuevo y cambios de stock | ✅ Capturas 8–10 |
| Tienda → Inventario: pedido nuevo con descuento de stock | ✅ Capturas 12–14 |
| Inventario → Tienda: estado del pedido | ✅ Capturas 15–16 |
| Integridad ante un conflicto entre las dos apps | ✅ Captura 17 y pruebas de stock |
| Cada app solo puede hacer lo que le corresponde | ✅ Pruebas de 401/403 y captura 19 |

### Mejoras futuras

- Notificaciones en tiempo real (WebSockets o Server-Sent Events) en lugar de *polling*.
- Autenticación de usuarios con OAuth 2.0/JWT. Las API keys de esta versión viajan en el navegador, lo que basta para una demo local pero no para producción.
- Llave de idempotencia (`Idempotency-Key`) en `POST /pedidos` para que un reintento no duplique el pedido.
- PostgreSQL y despliegue en la nube.

## 10. Cómo ejecutar el proyecto

Requisitos: **Node.js 22.13 o superior**. Para regenerar las capturas también hace falta Google Chrome o Microsoft Edge.

```bash
npm install
npm start          # API (3000) + Inventario (5001) + Tienda (5002)
npm test           # 32 pruebas de integración
npm run semilla    # reinicia la base de datos con el catálogo de ejemplo
npm run capturas   # regenera las imágenes de esta documentación
npm run pdf        # genera este documento en PDF
```

| Servicio | URL |
|---|---|
| App Inventario | http://localhost:5001 |
| App Tienda | http://localhost:5002 |
| Swagger UI | http://localhost:3000/api/docs |
| API | http://localhost:3000/api/v1 |
