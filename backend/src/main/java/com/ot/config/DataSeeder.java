package com.ot.config;

import com.ot.model.*;
import com.ot.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

@Component
public class DataSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DataSeeder.class);

    private final RolRepository rolRepository;
    private final UsuarioRepository usuarioRepository;
    private final EstadoOTRepository estadoOTRepository;
    private final TipoOTRepository tipoOTRepository;
    private final CategoriaOTRepository categoriaOTRepository;
    private final ConfiguracionTiemposOTRepository configuracionTiemposOTRepository;
    private final PasswordEncoder passwordEncoder;

    public DataSeeder(RolRepository rolRepository,
                      UsuarioRepository usuarioRepository,
                      EstadoOTRepository estadoOTRepository,
                      TipoOTRepository tipoOTRepository,
                      CategoriaOTRepository categoriaOTRepository,
                      ConfiguracionTiemposOTRepository configuracionTiemposOTRepository,
                      PasswordEncoder passwordEncoder) {
        this.rolRepository = rolRepository;
        this.usuarioRepository = usuarioRepository;
        this.estadoOTRepository = estadoOTRepository;
        this.tipoOTRepository = tipoOTRepository;
        this.categoriaOTRepository = categoriaOTRepository;
        this.configuracionTiemposOTRepository = configuracionTiemposOTRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (rolRepository.count() == 0) {
            Map.of(
                "ADMIN", "Administrador del sistema",
                "FACTIBILIZADOR", "Registra y programa órdenes de trabajo",
                "INSTALADOR", "Programa para ejecución las OT devueltas",
                "TECNICO", "Recibe y devuelve órdenes de trabajo",
                "CONSULTOR", "Consulta órdenes de trabajo"
            ).forEach((nombre, descripcion) -> {
                Rol rol = new Rol();
                rol.setNombre(nombre);
                rol.setDescripcion(descripcion);
                rolRepository.save(rol);
            });
            log.info("Roles iniciales creados");
        }

        // Roles nuevos sobre una BD ya sembrada (idempotente).
        crearRolSiFalta("INSTALADOR", "Programa para ejecución las OT devueltas");
        crearRolSiFalta("TECNICO_JEFE", "Supervisa todas las entregas y técnicos");

        if (estadoOTRepository.count() == 0) {
            List.of(
                Map.entry("PROGRAMADO", "OT programada pendiente de entrega"),
                Map.entry("ENTREGADO", "OT entregada a un técnico"),
                Map.entry("DEVUELTO", "OT devuelta pendiente de revisión"),
                Map.entry("CERRADO", "OT cerrada definitivamente")
            ).forEach(e -> {
                EstadoOT estado = new EstadoOT();
                estado.setNombre(e.getKey());
                estado.setDescripcion(e.getValue());
                estadoOTRepository.save(estado);
            });
            log.info("Estados OT iniciales creados");
        }

        renombrarTipoSiFalta("INSTALACION", "Instalación nueva", "Instalación de un servicio nuevo");
        renombrarTipoSiFalta("REPARACION", "Reubicación", "Cambio de ubicación de un servicio");
        renombrarTipoSiFalta("Reconexiones", "Reubicación", "Cambio de ubicación de un servicio");
        crearTipoSiFalta("Instalación nueva", "Instalación de un servicio nuevo");
        crearTipoSiFalta("Reubicación", "Cambio de ubicación de un servicio");
        crearTipoSiFalta("Otros", "Otros trabajos no clasificados");
        log.info("Tipos OT asegurados");

        crearCategoriaSiFalta("Monofásica");
        crearCategoriaSiFalta("Trifásica");
        log.info("Categorías OT aseguradas");

        if (configuracionTiemposOTRepository.count() == 0) {
            estadoOTRepository.findByNombre("ENTREGADO").ifPresent(estado -> {
                ConfiguracionTiemposOT config = new ConfiguracionTiemposOT();
                config.setEstado(estado);
                config.setDiasHabilesMaximos(3);
                configuracionTiemposOTRepository.save(config);
            });
            log.info("Configuración de tiempos OT inicial creada");
        }

        if (usuarioRepository.findByEmail(CredencialesSemilla.EMAIL_ADMIN).isEmpty()) {
            Rol adminRol = rolRepository.findByNombre("ADMIN").orElseThrow();

            Usuario admin = new Usuario();
            admin.setRol(adminRol);
            admin.setNombres("Administrador");
            admin.setApellidos("Sistema");
            admin.setEmail(CredencialesSemilla.EMAIL_ADMIN);
            admin.setPasswordHash(passwordEncoder.encode(CredencialesSemilla.PASSWORD_ADMIN));
            admin.setActivo(true);
            admin.setDebeCambiarCredenciales(true);
            usuarioRepository.save(admin);
            log.info("Usuario administrador inicial creado ({})", CredencialesSemilla.EMAIL_ADMIN);
        }

        // Backfill idempotente: si el admin conserva el hash de la semilla pero
        // el flag está apagado, se vuelve a exigir el cambio de credenciales.
        usuarioRepository.findByEmail(CredencialesSemilla.EMAIL_ADMIN).ifPresent(admin -> {
            boolean conservaSemilla = passwordEncoder.matches(
                CredencialesSemilla.PASSWORD_ADMIN, admin.getPasswordHash());
            if (conservaSemilla && !Boolean.TRUE.equals(admin.getDebeCambiarCredenciales())) {
                admin.setDebeCambiarCredenciales(true);
                usuarioRepository.save(admin);
                log.info("Backfill: admin con contraseña semilla; se exige cambio de credenciales");
            }
        });
    }

    private void renombrarTipoSiFalta(String nombreViejo, String nombreNuevo, String descripcion) {
        if (tipoOTRepository.findByNombre(nombreNuevo).isEmpty()) {
            tipoOTRepository.findByNombre(nombreViejo).ifPresent(tipo -> {
                tipo.setNombre(nombreNuevo);
                tipo.setDescripcion(descripcion);
                tipoOTRepository.save(tipo);
                log.info("Tipo OT '{}' renombrado a '{}'", nombreViejo, nombreNuevo);
            });
        }
    }

    private void crearTipoSiFalta(String nombre, String descripcion) {
        if (tipoOTRepository.findByNombre(nombre).isEmpty()) {
            TipoOT tipo = new TipoOT();
            tipo.setNombre(nombre);
            tipo.setDescripcion(descripcion);
            tipoOTRepository.save(tipo);
            log.info("Tipo OT '{}' creado", nombre);
        }
    }

    private void crearRolSiFalta(String nombre, String descripcion) {
        if (rolRepository.findByNombre(nombre).isEmpty()) {
            Rol rol = new Rol();
            rol.setNombre(nombre);
            rol.setDescripcion(descripcion);
            rolRepository.save(rol);
            log.info("Rol '{}' creado", nombre);
        }
    }

    private void crearCategoriaSiFalta(String nombre) {
        if (categoriaOTRepository.findByNombre(nombre).isEmpty()) {
            CategoriaOT categoria = new CategoriaOT();
            categoria.setNombre(nombre);
            categoriaOTRepository.save(categoria);
            log.info("Categoría '{}' creada", nombre);
        }
    }
}
