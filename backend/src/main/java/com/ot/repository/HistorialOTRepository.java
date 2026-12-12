package com.ot.repository;

import com.ot.model.HistorialOT;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface HistorialOTRepository
    extends JpaRepository<HistorialOT, Long>, JpaSpecificationExecutor<HistorialOT> {
    List<HistorialOT> findByOrdenTrabajoIdOrderByFechaDesc(Long ordenTrabajoId);
    List<HistorialOT> findByUsuarioIdOrderByFechaDesc(Long usuarioId);
    List<HistorialOT> findByEntregaDetalleIdIn(List<Long> detalleIds);

    @Query("SELECT h FROM HistorialOT h WHERE h.ordenTrabajo.id IN " +
           "(SELECT d.ordenTrabajo.id FROM EntregaDetalle d WHERE d.tecnico.id = :tecnicoId) " +
           "ORDER BY h.fecha DESC")
    List<HistorialOT> findByOrdenesDeTecnico(@Param("tecnicoId") Long tecnicoId);

    // Indicadores del panel "Mi historial": nº de OTs distintas (global o de un
    // técnico). El total de movimientos y "últimos 7 días" salen del Specification.
    @Query("SELECT COUNT(DISTINCT h.ordenTrabajo.id) FROM HistorialOT h")
    long countOtsDistintas();

    @Query("SELECT COUNT(DISTINCT h.ordenTrabajo.id) FROM HistorialOT h WHERE " +
           "h.ordenTrabajo.id IN (SELECT d.ordenTrabajo.id FROM EntregaDetalle d " +
           "WHERE d.tecnico.id = :tecnicoId)")
    long countOtsDistintasDeTecnico(@Param("tecnicoId") Long tecnicoId);

    // Borrado en cascada al eliminar una OT o una entrega (histórico).
    @Modifying
    @Query("DELETE FROM HistorialOT h WHERE h.ordenTrabajo.id = :ordenId")
    int deleteByOrdenTrabajoId(@Param("ordenId") Long ordenId);

    @Modifying
    @Query("DELETE FROM HistorialOT h WHERE h.entregaDetalle.id IN :detalleIds")
    int deleteByEntregaDetalleIdIn(@Param("detalleIds") List<Long> detalleIds);
}
