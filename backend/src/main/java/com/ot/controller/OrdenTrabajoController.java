package com.ot.controller;

import com.ot.model.*;
import com.ot.repository.*;
import com.ot.service.AlertaService;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashMap;
import java.util.Objects;

@RestController
@RequestMapping("/api/ordenes-trabajo")
public class OrdenTrabajoController {

    private final OrdenTrabajoRepository ordenRepository;
    private final TipoOTRepository tipoRepository;
    private final EstadoOTRepository estadoRepository;
    private final UsuarioRepository usuarioRepository;
    private final HistorialOTRepository historialRepository;
    private final CategoriaOTRepository categoriaRepository;
    private final MaterialRepository materialRepository;
    private final OrdenMaterialRepository ordenMaterialRepository;
    private final EntregaDetalleRepository entregaDetalleRepository;
    private final AlertasOTRepository alertasOTRepository;
    private final AlertasDestinatariosRepository alertasDestinatariosRepository;
    private final ProgramacionDetalleRepository programacionDetalleRepository;
    private final AlertaService alertaService;

    public OrdenTrabajoController(OrdenTrabajoRepository ordenRepository, TipoOTRepository tipoRepository,
                                  EstadoOTRepository estadoRepository, UsuarioRepository usuarioRepository,
                                  HistorialOTRepository historialRepository, CategoriaOTRepository categoriaRepository,
                                  MaterialRepository materialRepository, OrdenMaterialRepository ordenMaterialRepository,
                                  EntregaDetalleRepository entregaDetalleRepository,
                                  AlertasOTRepository alertasOTRepository,
                                  AlertasDestinatariosRepository alertasDestinatariosRepository,
                                  ProgramacionDetalleRepository programacionDetalleRepository,
                                  AlertaService alertaService) {
        this.ordenRepository = ordenRepository;
        this.tipoRepository = tipoRepository;
        this.estadoRepository = estadoRepository;
        this.usuarioRepository = usuarioRepository;
        this.historialRepository = historialRepository;
        this.categoriaRepository = categoriaRepository;
        this.materialRepository = materialRepository;
        this.ordenMaterialRepository = ordenMaterialRepository;
        this.entregaDetalleRepository = entregaDetalleRepository;
        this.alertasOTRepository = alertasOTRepository;
        this.alertasDestinatariosRepository = alertasDestinatariosRepository;
        this.programacionDetalleRepository = programacionDetalleRepository;
        this.alertaService = alertaService;
    }

    @GetMapping
    @Transactional(readOnly = true)
    public ResponseEntity<List<OrdenTrabajo>> getAll() {
        List<OrdenTrabajo> ordenes = ordenRepository.findAll();
        // Inicializa los materiales dentro de la transacción (1 SELECT IN por
        // lote de 50 con @BatchSize) para no depender de Open-Session-In-View
        // ni provocar un N+1 al serializar la lista.
        ordenes.forEach(o -> o.getMateriales().size());
        return ResponseEntity.ok(ordenes);
    }

    @GetMapping("/disponibles")
    public ResponseEntity<List<OrdenTrabajo>> getDisponibles() {
        return ResponseEntity.ok(ordenRepository.findDisponibles());
    }

    @GetMapping("/devueltas")
    @Transactional(readOnly = true)
    public ResponseEntity<List<OrdenTrabajo>> getDevueltas() {
        List<OrdenTrabajo> ordenes = ordenRepository.findDevueltas();
        // Igual que en getAll(): inicializa materiales dentro de la transacción.
        ordenes.forEach(o -> o.getMateriales().size());
        return ResponseEntity.ok(ordenes);
    }

    @GetMapping("/{id}")
    public ResponseEntity<OrdenTrabajo> getById(@PathVariable Long id) {
        return ordenRepository.findById(id)
            .map(ResponseEntity::ok)
            .orElse(ResponseEntity.notFound().build());
    }

    /**
     * Consulta puntual del módulo Seguimiento: busca una OT por tipo + número
     * sin cargar el listado completo. Devuelve la OT (con materiales), el
     * técnico que la tiene en poder (si la tiene), la fecha de su última
     * entrega y la de su última devolución. 404 si no existe la pareja.
     */
    @GetMapping("/buscar")
    @Transactional(readOnly = true)
    public ResponseEntity<?> buscar(@RequestParam("tipoId") Long tipoId,
                                    @RequestParam("numero") Integer numero) {
        OrdenTrabajo orden = ordenRepository.findByTipoOT_IdAndNumeroOT(tipoId, numero)
            .orElse(null);
        if (orden == null) {
            return ResponseEntity.notFound().build();
        }
        // Materiales dentro de la transacción (evita N+1 / OSIV al serializar).
        orden.getMateriales().size();

        // Detalles de la OT del más reciente al más antiguo: con la primera
        // pasada se resuelve entrega actual, última devolución y técnico en poder.
        Usuario tecnicoActual = null;
        LocalDateTime fechaEntrega = null;
        LocalDateTime fechaDevolucion = null;
        for (EntregaDetalle d : entregaDetalleRepository
                .findByOrdenTrabajoIdOrderByFechaCreacionDesc(orden.getId())) {
            if (fechaEntrega == null && d.getEntrega() != null) {
                fechaEntrega = d.getEntrega().getFechaEntrega();
            }
            if (fechaDevolucion == null && d.getFechaDevolucion() != null) {
                fechaDevolucion = d.getFechaDevolucion();
            }
            if (tecnicoActual == null && d.getFechaDevolucion() == null
                    && d.getTecnico() != null) {
                tecnicoActual = d.getTecnico();
            }
        }

        Map<String, Object> respuesta = new HashMap<>();
        respuesta.put("orden", orden);
        respuesta.put("tecnicoActual", tecnicoActual);
        respuesta.put("fechaEntrega", fechaEntrega);
        respuesta.put("fechaDevolucion", fechaDevolucion);
        return ResponseEntity.ok(respuesta);
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('ADMIN','FACTIBILIZADOR')")
    public ResponseEntity<?> create(@RequestBody OrdenTrabajoRequest request, Authentication auth) {
        if (ordenRepository.existsByTipoOT_IdAndNumeroOT(request.getTipoOTId(), request.getNumeroOT())) {
            Map<String, String> error = new HashMap<>();
            error.put("mensaje", "Ya existe una OT con este tipo y número");
            return ResponseEntity.badRequest().body(error);
        }

        String apellidos = request.getApellidosNombre() != null ? request.getApellidosNombre().trim() : "";
        if (apellidos.isEmpty()) {
            return ResponseEntity.badRequest()
                .body(Map.of("mensaje", "Los apellidos y nombres son obligatorios"));
        }
        if (request.getCategoriaId() == null) {
            return ResponseEntity.badRequest().body(Map.of("mensaje", "La categoría es obligatoria"));
        }
        CategoriaOT categoria = categoriaRepository.findById(request.getCategoriaId())
            .orElse(null);
        if (categoria == null) {
            return ResponseEntity.badRequest().body(Map.of("mensaje", "Categoría desconocida"));
        }

        TipoOT tipo = tipoRepository.findById(request.getTipoOTId()).orElseThrow();
        EstadoOT estado = estadoRepository.findByNombre("PROGRAMADO").orElseThrow();
        Usuario usuario = usuarioRepository.findByEmail(auth.getName()).orElseThrow();

        OrdenTrabajo orden = new OrdenTrabajo();
        orden.setTipoOT(tipo);
        orden.setNumeroOT(request.getNumeroOT());
        orden.setEstado(estado);
        orden.setApellidosNombre(apellidos);
        orden.setDescripcion(request.getDescripcion());
        orden.setCategoria(categoria);
        orden.setUbicacion("Por entregar");
        orden.setRegistradoPor(usuario);

        OrdenTrabajo saved = ordenRepository.save(orden);

        HistorialOT historial = new HistorialOT();
        historial.setOrdenTrabajo(saved);
        historial.setUsuario(usuario);
        historial.setEstadoNuevo(estado);
        historial.setAccion("REGISTRO");
        historial.setObservacion("OT registrada");
        historialRepository.save(historial);

        return ResponseEntity.ok(saved);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMIN','FACTIBILIZADOR')")
    public ResponseEntity<?> update(@PathVariable Long id, @RequestBody OrdenTrabajoRequest request,
                                    Authentication auth) {
        return ordenRepository.findById(id).map(orden -> {
            if (request.getTipoOTId() == null || request.getNumeroOT() == null) {
                return ResponseEntity.badRequest()
                    .body(Map.of("mensaje", "El tipo y el número de OT son obligatorios"));
            }

            String apellidos = request.getApellidosNombre() != null ? request.getApellidosNombre().trim() : "";
            if (apellidos.isEmpty()) {
                return ResponseEntity.badRequest()
                    .body(Map.of("mensaje", "Los apellidos y nombres son obligatorios"));
            }
            if (request.getCategoriaId() == null) {
                return ResponseEntity.badRequest().body(Map.of("mensaje", "La categoría es obligatoria"));
            }

            boolean mismoPar = orden.getTipoOT().getId().equals(request.getTipoOTId())
                && orden.getNumeroOT().equals(request.getNumeroOT());
            if (!mismoPar && ordenRepository.existsByTipoOT_IdAndNumeroOT(request.getTipoOTId(), request.getNumeroOT())) {
                Map<String, String> error = new HashMap<>();
                error.put("mensaje", "Ya existe una OT con este tipo y número");
                return ResponseEntity.badRequest().body(error);
            }

            TipoOT tipo = tipoRepository.findById(request.getTipoOTId()).orElse(null);
            if (tipo == null) {
                return ResponseEntity.badRequest().body(Map.of("mensaje", "Tipo de OT desconocido"));
            }

            CategoriaOT categoria = categoriaRepository.findById(request.getCategoriaId()).orElse(null);
            if (categoria == null) {
                return ResponseEntity.badRequest().body(Map.of("mensaje", "Categoría desconocida"));
            }

            List<String> cambios = new ArrayList<>();

            if (!orden.getTipoOT().getId().equals(tipo.getId())) {
                cambios.add("Tipo: " + orden.getTipoOT().getNombre() + " → " + tipo.getNombre());
                orden.setTipoOT(tipo);
            }

            if (!orden.getNumeroOT().equals(request.getNumeroOT())) {
                cambios.add("Número: #" + orden.getNumeroOT() + " → #" + request.getNumeroOT());
                orden.setNumeroOT(request.getNumeroOT());
            }

            String apellidosActual = orden.getApellidosNombre() == null ? "" : orden.getApellidosNombre();
            if (!apellidosActual.equals(apellidos)) {
                cambios.add("Apellidos y nombres actualizados");
                orden.setApellidosNombre(apellidos);
            }

            Long categoriaActualId = orden.getCategoria() != null ? orden.getCategoria().getId() : null;
            if (!Objects.equals(categoriaActualId, categoria.getId())) {
                cambios.add("Categoría: "
                    + (orden.getCategoria() != null ? orden.getCategoria().getNombre() : "sin categoría")
                    + " → " + categoria.getNombre());
                orden.setCategoria(categoria);
            }

            String descActual = orden.getDescripcion() == null ? "" : orden.getDescripcion();
            String descNueva = request.getDescripcion() == null ? "" : request.getDescripcion().trim();
            if (!descActual.equals(descNueva)) {
                cambios.add("Descripción actualizada");
                orden.setDescripcion(descNueva.isEmpty() ? null : descNueva);
            }

            if (cambios.isEmpty()) {
                return ResponseEntity.ok(orden);
            }

            OrdenTrabajo saved = ordenRepository.save(orden);

            Usuario usuario = usuarioRepository.findByEmail(auth.getName()).orElseThrow();
            HistorialOT historial = new HistorialOT();
            historial.setOrdenTrabajo(saved);
            historial.setUsuario(usuario);
            historial.setEstadoNuevo(saved.getEstado());
            historial.setAccion("EDICION");
            historial.setObservacion("Edición: " + String.join(", ", cambios));
            historialRepository.save(historial);

            return ResponseEntity.ok(saved);
        }).orElse(ResponseEntity.notFound().build());
    }

    @GetMapping("/{id}/historial")
    public ResponseEntity<List<HistorialOT>> getHistorial(@PathVariable Long id) {
        return ResponseEntity.ok(historialRepository.findByOrdenTrabajoIdOrderByFechaDesc(id));
    }

    @PutMapping("/{id}/materiales")
    @PreAuthorize("hasAnyRole('ADMIN','FACTIBILIZADOR')")
    public ResponseEntity<?> setMateriales(@PathVariable Long id,
                                           @RequestBody MaterialesRequest request,
                                           Authentication auth) {
        return ordenRepository.findById(id).map(orden -> {
            List<MaterialAsignacion> items = request != null && request.getMateriales() != null
                ? request.getMateriales() : List.of();

            java.util.Set<Long> vistos = new java.util.HashSet<>();
            List<com.ot.model.Material> materialesResueltos = new ArrayList<>();
            List<java.math.BigDecimal> cantidades = new ArrayList<>();

            for (MaterialAsignacion item : items) {
                if (item.getMaterialId() == null) {
                    return ResponseEntity.badRequest()
                        .body(Map.of("mensaje", "Cada material debe indicar su id"));
                }
                if (item.getCantidad() == null || item.getCantidad().signum() <= 0) {
                    return ResponseEntity.badRequest()
                        .body(Map.of("mensaje", "La cantidad debe ser mayor que cero"));
                }
                if (!vistos.add(item.getMaterialId())) {
                    return ResponseEntity.badRequest()
                        .body(Map.of("mensaje", "Material duplicado en la lista"));
                }
                com.ot.model.Material material = materialRepository.findById(item.getMaterialId()).orElse(null);
                if (material == null) {
                    return ResponseEntity.badRequest()
                        .body(Map.of("mensaje", "Material desconocido (id " + item.getMaterialId() + ")"));
                }
                if (!Boolean.TRUE.equals(material.getActivo())) {
                    return ResponseEntity.badRequest()
                        .body(Map.of("mensaje", "El material '" + material.getNombre() + "' está inactivo"));
                }
                materialesResueltos.add(material);
                cantidades.add(item.getCantidad());
            }

            ordenMaterialRepository.deleteByOrdenTrabajoId(orden.getId());
            for (int i = 0; i < materialesResueltos.size(); i++) {
                com.ot.model.OrdenMaterial om = new com.ot.model.OrdenMaterial();
                om.setOrdenTrabajo(orden);
                om.setMaterial(materialesResueltos.get(i));
                om.setCantidad(cantidades.get(i));
                ordenMaterialRepository.save(om);
            }

            HistorialOT historial = new HistorialOT();
            historial.setOrdenTrabajo(orden);
            historial.setUsuario(usuarioRepository.findByEmail(auth.getName()).orElseThrow());
            historial.setEstadoNuevo(orden.getEstado());
            historial.setAccion("MATERIALES");
            historial.setObservacion("Materiales de la OT actualizados (" + items.size() + " ítems)");
            historialRepository.save(historial);

            return ResponseEntity.ok(ordenRepository.findById(id).orElse(orden));
        }).orElse(ResponseEntity.notFound().build());
    }

    /**
     * Paso del INSTALADOR: una OT devuelta por el técnico vuelve a estado
     * PROGRAMADO para que pueda entregarse de nuevo (queda lista para
     * ejecución). No fija fecha: la programación es el estado del flujo.
     */
    @PutMapping("/{id}/programar-ejecucion")
    @PreAuthorize("hasAnyRole('ADMIN','INSTALADOR')")
    @Transactional
    public ResponseEntity<?> programarEjecucion(@PathVariable Long id,
                                                @RequestBody(required = false) ProgramacionEjecucionRequest request,
                                                Authentication auth) {
        OrdenTrabajo orden = ordenRepository.findById(id).orElse(null);
        if (orden == null) {
            return ResponseEntity.notFound().build();
        }

        EstadoOT estadoAnterior = orden.getEstado();
        if (estadoAnterior == null || !"DEVUELTO".equals(estadoAnterior.getNombre())) {
            return ResponseEntity.badRequest()
                .body(Map.of("mensaje", "Solo se pueden programar OT en estado DEVUELTO"));
        }

        EstadoOT estadoProgramado = estadoRepository.findByNombre("PROGRAMADO").orElseThrow();
        orden.setEstado(estadoProgramado);
        orden.setFechaInicioEstado(LocalDateTime.now());
        OrdenTrabajo saved = ordenRepository.save(orden);

        Usuario usuario = usuarioRepository.findByEmail(auth.getName()).orElseThrow();
        String observacion = request != null ? request.getObservacion() : null;
        HistorialOT historial = new HistorialOT();
        historial.setOrdenTrabajo(saved);
        historial.setUsuario(usuario);
        historial.setEstadoAnterior(estadoAnterior);
        historial.setEstadoNuevo(estadoProgramado);
        historial.setAccion("PROGRAMACION_EJECUCION");
        historial.setObservacion(observacion != null && !observacion.isBlank()
            ? observacion.trim() : "OT programada para ejecución");
        historialRepository.save(historial);

        alertaService.resolverAlertasPorCambioEstado(saved.getId(),
            "OT reprogramada para ejecución (DEVUELTO → PROGRAMADO)");

        return ResponseEntity.ok(ordenRepository.findById(id).orElse(saved));
    }

    /**
     * Historial paginado del usuario autenticado: el TÉCNICO_JEFE ve todos los
     * movimientos y el técnico solo los de las OTs donde fue técnico (mismo
     * alcance que findByOrdenesDeTecnico). Filtros (nº OT, acción, fechas) y
     * orden se resuelven en el servidor para no traer el historial completo.
     */
    @GetMapping("/mis-historial")
    public ResponseEntity<?> getMisHistorial(
            Authentication auth,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "15") int size,
            @RequestParam(required = false) String numeroOT,
            @RequestParam(required = false) String accion,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta,
            @RequestParam(defaultValue = "fecha,desc") String sort) {
        Usuario usuario = usuarioRepository.findByEmail(auth.getName()).orElseThrow();
        boolean esJefe = "TECNICO_JEFE".equals(usuario.getRol().getNombre());

        // Nº de OT: se busca parcialmente (mismo "includes" que antes, pero en
        // el servidor). Un valor no numérico simplemente no coincide con nada.
        String numero = (numeroOT == null || numeroOT.isBlank()) ? null : numeroOT.trim();

        Specification<HistorialOT> spec =
            specHistorial(usuario, esJefe, numero, accion, desde, hasta);

        // Orden permitido: fecha (asc/desc) u ordenTrabajo.numeroOT (asc/desc).
        Sort orden = Sort.by(Sort.Direction.DESC, "fecha");
        if (sort != null && !sort.isBlank()) {
            String[] partes = sort.split(",");
            String prop = partes[0].trim();
            boolean asc = partes.length > 1 && "asc".equalsIgnoreCase(partes[1].trim());
            if ("fecha".equals(prop) || "ordenTrabajo.numeroOT".equals(prop)) {
                orden = Sort.by(asc ? Sort.Direction.ASC : Sort.Direction.DESC, prop);
            }
        }

        int pagina = Math.max(0, page);
        int tamano = Math.min(Math.max(1, size), 100);
        var resultado = historialRepository.findAll(spec, PageRequest.of(pagina, tamano, orden));

        long otsDistintas = esJefe
            ? historialRepository.countOtsDistintas()
            : historialRepository.countOtsDistintasDeTecnico(usuario.getId());
        long ultimos7dias = historialRepository.count(spec.and((root, query, cb) ->
            cb.greaterThanOrEqualTo(root.get("fecha"), LocalDateTime.now().minusDays(7))));

        Map<String, Object> resp = new HashMap<>();
        resp.put("contenido", resultado.getContent());
        resp.put("total", resultado.getTotalElements());
        resp.put("totalPaginas", resultado.getTotalPages());
        resp.put("pagina", resultado.getNumber());
        resp.put("otsDistintas", otsDistintas);
        resp.put("ultimos7dias", ultimos7dias);
        return ResponseEntity.ok(resp);
    }

    /** Alcance + filtros de /mis-historial (el Specification se reutiliza para el conteo). */
    private Specification<HistorialOT> specHistorial(
            Usuario usuario, boolean esJefe, String numero, String accion,
            LocalDate desde, LocalDate hasta) {
        return (root, query, cb) -> {
            List<Predicate> ps = new ArrayList<>();
            if (!esJefe) {
                Subquery<Long> sq = query.subquery(Long.class);
                Root<EntregaDetalle> det = sq.from(EntregaDetalle.class);
                sq.select(det.get("ordenTrabajo").get("id"));
                sq.where(cb.equal(det.get("tecnico").get("id"), usuario.getId()));
                ps.add(root.get("ordenTrabajo").get("id").in(sq));
            }
            if (numero != null) {
                ps.add(cb.like(
                    cb.function("str", String.class, root.get("ordenTrabajo").get("numeroOT")),
                    "%" + numero + "%"));
            }
            if (accion != null && !accion.isBlank()) {
                ps.add(cb.equal(root.get("accion"), accion.trim()));
            }
            if (desde != null) {
                ps.add(cb.greaterThanOrEqualTo(root.get("fecha"), desde.atStartOfDay()));
            }
            if (hasta != null) {
                ps.add(cb.lessThan(root.get("fecha"), hasta.plusDays(1).atStartOfDay()));
            }
            return cb.and(ps.toArray(new Predicate[0]));
        };
    }

    /**
     * Elimina una OT y todo lo suyo: alertas (+destinatarios), historial,
     * detalles de entrega, programación y materiales. El orden respeta las FK
     * de db.sql (que NO tienen CASCADE, salvo orden_materiales). Solo ADMIN.
     */
    @DeleteMapping("/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    @Transactional
    public ResponseEntity<?> eliminar(@PathVariable Long id) {
        OrdenTrabajo orden = ordenRepository.findById(id).orElse(null);
        if (orden == null) {
            return ResponseEntity.notFound().build();
        }

        // 1. Alertas de la OT: primero sus destinatarios (fk → alertas_ot).
        List<AlertasOT> alertas = alertasOTRepository.findByOrdenTrabajoId(id);
        if (!alertas.isEmpty()) {
            alertasDestinatariosRepository.deleteByAlertaIdIn(
                alertas.stream().map(AlertasOT::getId).toList());
        }
        alertasOTRepository.deleteByOrdenTrabajoId(id);

        // 2. Historial (referencia programacion_detalle y entrega_detalle).
        historialRepository.deleteByOrdenTrabajoId(id);

        // 3. Detalles de entrega (referencian programacion_detalle).
        entregaDetalleRepository.deleteByOrdenTrabajoId(id);

        // 4. Programación y materiales (orden_materiales: cascade en BD).
        programacionDetalleRepository.deleteByOrdenTrabajoId(id);
        ordenMaterialRepository.deleteByOrdenTrabajoId(id);

        // 5. La OT.
        ordenRepository.delete(orden);

        return ResponseEntity.ok(Map.of(
            "mensaje", "OT #" + orden.getNumeroOT() + " eliminada"));
    }

    public static class OrdenTrabajoRequest {
        private Long tipoOTId;
        private Integer numeroOT;
        private String apellidosNombre;
        private String descripcion;
        private Long categoriaId;

        public Long getTipoOTId() { return tipoOTId; }
        public void setTipoOTId(Long tipoOTId) { this.tipoOTId = tipoOTId; }
        public Integer getNumeroOT() { return numeroOT; }
        public void setNumeroOT(Integer numeroOT) { this.numeroOT = numeroOT; }
        public String getApellidosNombre() { return apellidosNombre; }
        public void setApellidosNombre(String apellidosNombre) { this.apellidosNombre = apellidosNombre; }
        public String getDescripcion() { return descripcion; }
        public void setDescripcion(String descripcion) { this.descripcion = descripcion; }
        public Long getCategoriaId() { return categoriaId; }
        public void setCategoriaId(Long categoriaId) { this.categoriaId = categoriaId; }
    }

    public static class MaterialesRequest {
        private List<MaterialAsignacion> materiales;

        public List<MaterialAsignacion> getMateriales() { return materiales; }
        public void setMateriales(List<MaterialAsignacion> materiales) { this.materiales = materiales; }
    }

    public static class ProgramacionEjecucionRequest {
        private String observacion;

        public String getObservacion() { return observacion; }
        public void setObservacion(String observacion) { this.observacion = observacion; }
    }

    public static class MaterialAsignacion {
        private Long materialId;
        private java.math.BigDecimal cantidad;

        public Long getMaterialId() { return materialId; }
        public void setMaterialId(Long materialId) { this.materialId = materialId; }
        public java.math.BigDecimal getCantidad() { return cantidad; }
        public void setCantidad(java.math.BigDecimal cantidad) { this.cantidad = cantidad; }
    }
}