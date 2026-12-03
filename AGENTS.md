# AGENTS.md — Proyecto Gestión de Órdenes de Trabajo

## Reglas de diseño (OBLIGATORIO)

- **Siempre usar ventanas flotantes modales** para mostrar detalles, historiales
  y **formularios** (crear/editar OT, programaciones, entregas, usuarios,
  devoluciones, confirmaciones, etc.).
- **Nunca mostrar detalles ni formularios "inline" en la misma vista** (ni
  tarjetas que se abajo de la lista, ni paneles pegados a la tabla).
- El contenido principal de una vista es la lista/tabla + **botones de acción**
  (ej. "Nueva OT", "Nueva entrega", "Nuevo usuario") que **abren el modal**;
  todo lo demás se ve en el modal flotante con overlay, botón de cierre y
  cierre con tecla ESC.
- Componente modal reutilizable: `frontent/src/components/Modal.jsx`.
- Aplica a todas las páginas del frontend (existentes y futuras).

## Estructura

- `SPEC.md` — especificación funcional completa del sistema.
- `db.sql` — esquema de base de datos de referencia.
- `backend/` — API Spring Boot 3.2 + PostgreSQL (Docker: `docker-compose up -d --build`).
- `frontent/` — frontend React + Vite (dev: `npm run dev`, proxy `/api` → `:8080`).

## Comandos

- Backend compilar: `cd backend && .\mvnw.cmd compile`
- Backend Docker: `cd backend && docker-compose up -d --build`
- Frontend lint: `cd frontent && npm run lint`
- Frontend build: `cd frontent && npm run build`
- Frontend typecheck: `cd frontent && npm run typecheck`

## Gotchas

- En `frontent/src/index.css` el reset `* { margin:0; padding:0 }` **debe
  quedar dentro de `@layer base`**: fuera de capa vence a las utilities de
  Tailwind (`@layer utilities`) y anula todo su padding.
- Si un componente nuevo no aplica sus utilities (layout roto), **reiniciar
  `npm run dev`**: el dev server de larga vida no rescaneó las clases de
  archivos creados después de arrancar (se detectó con `sm:grid` ausente en
  `EntregasPanel.tsx`).
- En Tailwind los valores arbitrarios de `grid-cols` van con **guiones
  bajos**, nunca comas: `grid-cols-[80px_1fr]` (con comas genera
  `grid-template-columns: 80px,1fr`, CSS inválido que se descarta y todo se
  apila en 1 columna).
- **Roles de usuarios: enviar siempre el NOMBRE, nunca el id** (el frontend
  manda `rol: "FACTIBILIZADOR"`; el backend resuelve con `findByNombre`).
  Los ids de la tabla `roles` **no son deterministas**: `DataSeeder` los crea
  con `Map.of(...)` cuyo orden de iteración no está garantizado (en la BD viva
  quedó `1=CONSULTOR, 2=TECNICO, 3=FACTIBILIZADOR, 4=ADMIN`, ≠ `db.sql`).
  Hardcodear ids en el frontend asigna roles cruzados en silencio.
- **Primer ingreso forzado** (`debeCambiarCredenciales`): única fuente de
  verdad el flag real `usuarios.debe_cambiar_credenciales` (true al crear el
  usuario o al resetearle la contraseña). `DataSeeder` hace un **backfill
  idempotente** al arrancar: si el hash del admin sigue siendo la semilla
  `Admin123*` y el flag está apagado, lo vuelve a encender. Se limpia en
  `PUT /api/auth/cambio-inicial`. No existe registro público.

## Credenciales de prueba

- Admin (app admin): `admin@ot.local` / `Admin123*`
  - **Primer ingreso obligatorio**: `Admin123*` es la contraseña de semilla
    (hardcodeada en `com.ot.config.CredencialesSemilla`). Al primer login el
    sistema **exige cambiar nombre, email y contraseña**: modal forzado
    (`frontent/src/components/CambioCredencialesModal.jsx`, sin ×/ESC/cierre
    por overlay — prop `forzado` de `Modal.jsx`) y `403` con
    `codigo: CAMBIO_CREDENCIALES_REQUERIDO` en toda la API hasta completar el
    cambio (`PUT /api/auth/cambio-inicial`, interceptor
    `CambioCredencialesInterceptor`). El interceptor solo lee el flag en
    memoria (sin BCrypt por request); la semilla se detecta en el backfill de
    arranque de `DataSeeder`, que enciende el flag si el hash sigue siendo
    `Admin123*`.
  - El E2E prueba el flujo completo en **cada** corrida y **restaura
    `Admin123*` al terminar** (vía `PUT /api/usuarios/{id}`) para que siempre
    arranque en primer ingreso; el password que usa durante la corrida es
    `Admin123*E2E`. Si cambias la contraseña a mano y el E2E no puede
    autenticar al admin, restaura la semilla con:
    `UPDATE usuarios SET password_hash = '$2a$10$cYaQFTa/d2ex1/h.yipICeW.mRfQZmGns7ho0ZMn7eYT//PVdEDnq' WHERE email = 'admin@ot.local';`
    (hash bcrypt de `Admin123*`).
- Técnico (panel): `tecnico@ot.local` / `Tecnico123*`
- Técnico (panel): `maria@ot.local` / `Tecnico123*`
- Factibilidad (panel): `factibilidad@ot.local` / `Factibilidad123*`
- Consultor (panel): `consultor@ot.local` / `Consultor123*`
- Instalador (panel): **no viene sembrado** — crearlo desde Usuarios con rol
  INSTALADOR (el selector de rol ya lo incluye).

## Panel de trabajo (roles no admin)

- El login bifurca por rol: ADMIN → `/` (app existente, intacta);
  TECNICO/CONSULTOR/FACTIBILIZADOR/INSTALADOR → `/panel`.
- Los módulos los sirve el backend (`modulos[]` en `POST /api/auth/login` y
  `GET /api/auth/me`); catálogo en `frontent/src/components/panel/modulos.js`.
- Al presionar un módulo sin vista propia se muestra el anuncio
  "Presionaste este módulo" (`ModuloProximamente.jsx`); los módulos restantes
  se construirán después, uno a uno. Los construidos se mapean en
  `VISTAS_MODULO` (`App.jsx`).
- **Módulo `mis-ordenes` ya está construido** (sigue la regla de modales):
  `frontent/src/pages/CentroTrabajo.tsx` — **Centro de trabajo del Técnico**
  (bandeja + indicadores + categorías + expediente en `Modal`), TSX + Tailwind:
  tira de 3 indicadores (total / en poder / devoluciones por recibir — este
  último es indicador, **no** pestaña); **2 tabs** `En mi poder` → `Historial`
  (historial **completo**: recibidas `recibidoPor` + devoluciones solicitadas
  `fechaDevolucion` aún sin recepción — toda OT fuera del poder del técnico);
  **agrupación por `entrega.id`** (una entrega registrada = un grupo, con
  fecha+hora en el encabezado; NO por fecha, para no mezclar 2 entregas del
  mismo día) con chevron `<`/`>` para plegar cada grupo; por defecto **vista
  fichas y grupos ocultos**; en fila/ficha se muestra el **nombre del cliente**
  y la **ubicación como chip interpretado** (`Por entregar` / `Con <técnico>` /
  texto libre del admin); toolbar (buscador Nº OT, tipo, estado, rango de
  fechas, orden, vista lista/fichas); expediente en `Modal` flotante con banda
  tipo+estado, cliente destacado, bloque "Datos clave" (chip de ubicación,
  técnico, entrega, tiempo), timeline de movimientos y acciones por estado;
  solicitud de
  devolución en `Modal` de formulario (dos modales nunca apilados: el formulario
  reemplaza al expediente). `GET /api/entregas/mis-ot` devuelve además
  `recibidoPor` (Usuario) para clasificar. En `App.jsx` sale de `RUTAS_MODULO`
  y tiene ruta propia `/panel/mis-ordenes`. `MisOrdenes.tsx` fue eliminado
  (`CalendarioMes.tsx` y `estadosOT.ts` hoy los consume el módulo
  `entregas`).
- **Módulos `mis-devoluciones` y `mi-historial` construidos** (solo vista
  lista + detalle en `Modal`, sin formularios): `frontent/src/pages/
  MisDevoluciones.tsx` y `frontent/src/pages/MiHistorial.tsx` (TSX + Tailwind,
  patrón CentroTrabajo). **Mis devoluciones**: filtra `GET /api/entregas/mis-ot`
  por `fechaDevolucion != null`; indicadores total / pendientes (`recibidoPor`
  null) / recibidas; toolbar (buscador Nº OT, estado devolución, orden);
  modal solo lectura con datos de la devolución + timeline de la OT.
  **Mi historial**: `GET /api/ordenes-trabajo/mis-historial` (endpoint nuevo:
  movimientos de las OTs donde fui técnico, todos los actores,
  `ORDER BY fecha DESC` — no confundir con `findByUsuarioIdOrderByFechaDesc`);
  indicadores movimientos / OTs / últimos 7 días; toolbar (buscador Nº OT,
  acción, rango de fechas, orden); modal con datos del movimiento + ficha de
  la OT + timeline. Ambas vistas en `App.jsx` vía `VISTAS_MODULO`.
- **Módulo `entregas` construido** (SOLO entregas — **la programación ya no
  se usa**; CONSULTOR y FACTIBILIZADOR): `frontent/src/pages/EntregasPanel.tsx`
  (TSX + Tailwind, en `VISTAS_MODULO`; `Programaciones.tsx` fue **eliminado**
  y la clave `programaciones` salió de `modulosPorRol` — CONSULTOR queda en
  **6** tarjetas y FACTIBILIZADOR en **8**). Una sola vista **Entregas** con
  subvistas lista/fichas (`data-subvista`), buscador, orden, contador y
  **paginación** 15 por página (también en la vista fichas); el
  listado es lo único que hace scroll (`max-h-[calc(100vh-300px)]`) y las
  acciones son **solo icono** con `title`/`aria-label`. 3 indicadores
  `data-indicador` = ENTREGAS / OT-ENTREGADAS / PENDIENTES ("Sin recepción").
  Tres modales locales con estado único `ModalState` (**nunca apilados**):
  NuevaEntrega (checklist `GET /api/ordenes-trabajo/disponibles`; técnico
  general + individual por fila → `POST /api/entregas` → `{entrega.id}`),
  DetalleEntrega (`GET /api/entregas/{id}` → `{entrega, detalles}`) y
  Recepción (checkbox por OT recibible + ubicación → `POST /{id}/recepcion`).
  CONSULTOR 100% solo lectura (acciones gateadas por `puedeEditable`; el
  badge informativo "sin recepción" sí se muestra; verificado en E2E caso
  [3]). **Backend**:
  `@PreAuthorize("hasAnyRole('ADMIN','FACTIBILIZADOR')")` en `POST
  /api/entregas`, `POST /{id}/recepcion` y
  `POST /detalle/{id}/confirmar-recepcion` (`solicitar-devolucion` sigue sin
  restricción: valida identidad). El flag `entregada` de `detallesDe()` es
  siempre `false` (backend `setProgramacionDetalle(null)`); el frontend
  calcula pendientes por **estado de la OT**. La API `/api/programaciones`
  sigue existiendo en el backend pero **no la consume el frontend**;
  `findDisponibles()` ya no filtra por `ProgramacionDetalle`, solo por estado
  `PROGRAMADO` (estado inicial de toda OT nueva). Paginación compartida del
  panel: `components/panel/PaginacionPanel.tsx`. E2E: casos [3] y [4] cubren
  el módulo; capturas con `fotos-entregas.cjs` (9 PNG).
- **Módulo `ordenes-trabajo` construido** (CONSULTOR + FACTIBILIZADOR,
  "Completo"): `frontent/src/pages/OrdenesTrabajoPanel.tsx` (TSX + Tailwind,
  en `VISTAS_MODULO`; nombre evita el choque con la página admin
  `OrdenesTrabajo.jsx`, intacta). Vista lista + vista fichas (toggle
  `data-vista`, patrón CentroTrabajo), 3 indicadores (total / por entregar /
  entregadas), toolbar (buscador Nº/tipo/descripción, filtros tipo y estado,
  orden reciente/antigua/Nº, contador y **paginación** 15 por página). Dos
  modales locales, **nunca
  apilados**: Detalle (banda tipo+estado, datos incl. **ubicación** SPEC §5.2,
  timeline `GET /{id}/historial`) y **Nueva OT** (`POST`, número manual único
  por tipo) — esta última **solo FACTIBILIZADOR** (`data-nueva-ot`); el
  CONSULTOR es 100% solo lectura (verificado en E2E). **Backend**:
  `@PreAuthorize("hasAnyRole('ADMIN','FACTIBILIZADOR')")` en `POST
  /api/ordenes-trabajo` (antes cualquier rol autenticado podía crear OT).
  E2E: casos [3] y [4] extienden el módulo; el caso [5] (móvil) clickea
  la tarjeta `devoluciones` (nth(2), placeholder) y verifica 8 círculos en
  el radial.
- **Módulo de importación Excel** (CONSULTOR + FACTIBILIZADOR): botón "Importar Excel" al costado de "Nueva OT" en el panel factibilizador (`OrdenesTrabajoPanel.tsx`) y en la vista admin (`OrdenesTrabajo.jsx`). Flujo en 3 pasos dentro de un modal `ImportarOTsModal` (nunca apilado): (1) **Subir** — seleccionar archivo `.xlsx` o `.xls`; (2) **Vista previa** — parseo robusto que ignora títulos, totales y firmas; extrae Nro., Código Orden Trabajo (últimos 6 dígitos → número de OT), Nombre (cliente), Dirección (a descripción), Tipo Orden Trabajo (normalizado contra catálogo: `INSTALACION NUEVA`→Instalación nueva, `REUBICACION MEDIDOR`→Reubicación; los no catalogados como `SERVICIO EXTRAORDINARIO` se omiten), y Ppto. Pre. (para categoría: >600 → Trifásica, si no → Monofásica; reubicaciones: categoría **elegible por fila** en la vista previa, arranca en Monofásica). (3) **Importar** — loop secuencial `POST /api/ordenes-trabajo` (backend sin cambios, reusa validaciones e historial). Resumen final: "X creadas, Y fallidas, Z omitidas".

  El modal integra dependencia `xlsx` (SheetJS) para lectura en cliente. En el panel, solo FACTIBILIZADOR puede importar; en admin, ADMIN y FACTIBILIZADOR. El componente reutiliza el `Modal` base y el estado único evita apilamiento.

  **Corrección (parseo/UX)**: la lógica pura vive en
  `frontent/src/components/importarOTsParse.js` (`buscarHoja`,
  `parsearFilas`, `parsearMonto`) y el modal solo orquesta. Las columnas se
  resuelven **por nombre de encabezado** (no por posición: A–F en otro orden o
  con columnas extra sigue funcionando) y ya no se exige un mínimo de 9
  columnas. Validaciones por fila antes de enviar: código de OT con dígitos
  (últimos 6), cliente obligatorio, `Ppto. Pre.` obligatorio en instalaciones
  (montos `1.234,56` / `1,234.56`), tipo debe existir en el catálogo del
  backend, y **duplicados dentro del archivo** por `tipo + númeroOT`. El
  preview muestra la categoría que se enviará y **cada reubicación tiene su
  propio select de categoría** (no hay selector global); los catálogos se cargan al
  abrir el modal (el input queda deshabilitado hasta que lleguen). Los errores
  se muestran en banner `role="alert"` dentro del modal (sin `alert()`), la
  importación muestra progreso `x/total` con **Cancelar** y el resumen lista
  las filas con problemas (creadas / fallidas / duplicadas / omitidas). Los
  duplicados se detectan por `status 400` + mensaje del backend, no por regex
  laxa.

- **Módulo `ejecucion` construido** (rol nuevo **INSTALADOR**, "siguiente paso
  de factibilizador"): `frontent/src/pages/ProgramacionEjecucionPanel.tsx`
  (TSX + Tailwind, en `VISTAS_MODULO`). Lista las OT en estado `DEVUELTO`
  (`GET /api/ordenes-trabajo/devueltas`, orden por `fechaInicioEstado` ASC) y
  las **programa para ejecución**: la OT vuelve a `PROGRAMADO` (estado
  entregable de `findDisponibles()`), vía
  `PUT /api/ordenes-trabajo/{id}/programar-ejecucion` con
  `@PreAuthorize("hasAnyRole('ADMIN','INSTALADOR')")` y movimiento
  `accion="PROGRAMACION_EJECUCION"` en `HistorialOT`. Vista lista + fichas
  (`data-vista`), 3 indicadores (`data-indicador`: DEVUELTAS /
  CON-MATERIALES / DEMORADAS ≥3 días), toolbar con buscador, orden,
  contador y `PaginacionPanel` (15/pág.); dos modales locales **nunca
  apilados** (`ModalState` = detalle | programar; el detalle abre el
  formulario reemplazándose). Acción de fila solo icono con `title`.
  Módulos del rol en `AuthController.modulosPorRol`:
  `["ejecucion", "ordenes-trabajo"]` (el segundo es solo lectura). El rol se
  crea de forma idempotente en `DataSeeder.crearRolSiFalta`. **No cambia
  estados desde la app admin**: el permiso excluye a FACTIBILIZADOR.
- **Módulo `seguimiento` construido** (CONSULTOR + FACTIBILIZADOR, solo
  lectura): `frontent/src/pages/SeguimientoPanel.tsx` (TSX + Tailwind, en
  `VISTAS_MODULO`). **Pantalla de consulta minimalista** (no es listado): al
  entrar solo carga los tipos (`GET /api/tipos-ot`); formulario mobile-first
  con encabezado SIGOT (banda `#18283E`), select **Tipo de OT** + input
  **Número de OT** + botón **Buscar** (vertical en móvil, fila en desktop).
  El resultado va **siempre en `Modal`** (nunca lista/tarjeta debajo): si
  existe → `ModalResultado` (banda nº+tipo+área+cliente+badge, **3 figuras
  del ciclo de vida** en línea conectada — Inicio/creación, Entrega,
  Devolución, con fecha corta o "Pendiente" y nodo coloreado al
  completarse —, bloque **Ubicación** con chip `Con técnico: X`
  (`tecnicoActual`) o `En oficina`, pie **Imprimir** (`window.print()` con
  CSS `@media print` dentro del modal) + **Cerrar**); si no →
  `ModalNoEncontrado`; spinner en
  el botón mientras consulta; error en banner `role="alert"`. **Backend**:
  `GET /api/ordenes-trabajo/buscar?tipoId=&numero=` (404 si no existe la
  pareja) en `OrdenTrabajoController`: inicializa materiales en
  transacción y resuelve en una pasada por los detalles (ordenados por
  `fechaCreacion` DESC vía `findByOrdenTrabajoIdOrderByFechaCreacionDesc`,
  método nuevo en `EntregaDetalleRepository`): **`tecnicoActual`** (detalle
  sin `fechaDevolucion`), **`fechaEntrega`** (de la entrega del detalle más
  reciente) y **`fechaDevolucion`** (la más reciente con fecha).
  **No carga el listado de OT al entrar**.
  `modulosPorRol` ya asignaba `seguimiento` a CONSULTOR y FACTIBILIZADOR.
- **No son módulos**: notificaciones y perfil. La **campanita** del header
  abre un dropdown con las alertas (detalle en `Modal`); el **avatar** abre
  un menú con "Mi perfil" (Modal con tarjeta de datos) y "Cerrar sesión"
  (Modal de confirmación). Componente compartido: `ControlesPanel.jsx`
  (está también en la barra de los módulos).
- Menú radial del FAB: `RadialMenu.tsx` (TypeScript + Tailwind v4 **sin
  preflight**; utilities en `styles/tailwind.css`).
- Estilos del panel: `frontent/src/styles/panel.css` (paleta y grid auto-fit).
