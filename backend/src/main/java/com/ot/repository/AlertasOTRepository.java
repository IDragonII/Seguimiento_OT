package com.ot.repository;

import com.ot.model.AlertasOT;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface AlertasOTRepository extends JpaRepository<AlertasOT, Long> {
    List<AlertasOT> findByEstadoAlertaOrderByFechaGeneracionDesc(String estadoAlerta);
    List<AlertasOT> findByOrdenTrabajoId(Long ordenTrabajoId);
    List<AlertasOT> findAllByOrderByFechaGeneracionDesc();
    List<AlertasOT> findByOrdenTrabajoIdAndEstadoIdAndEstadoAlerta(Long ordenTrabajoId, Long estadoId, String estadoAlerta);
    List<AlertasOT> findByOrdenTrabajoIdAndEstadoAlerta(Long ordenTrabajoId, String estadoAlerta);
    List<AlertasOT> findByEstadoAlerta(String estadoAlerta);
    List<AlertasOT> findByHistorialIdIn(List<Long> historialIds);

    // Borrado en cascada al eliminar una OT o una entrega (histórico).
    @Modifying
    @Query("DELETE FROM AlertasOT a WHERE a.ordenTrabajo.id = :ordenId")
    int deleteByOrdenTrabajoId(@Param("ordenId") Long ordenId);

    @Modifying
    @Query("DELETE FROM AlertasOT a WHERE a.historial.id IN :historialIds")
    int deleteByHistorialIdIn(@Param("historialIds") List<Long> historialIds);
}