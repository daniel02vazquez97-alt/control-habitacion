-- AlterTable
ALTER TABLE "ReservaExterna" ADD COLUMN "checkInEn" TIMESTAMP(3),
ADD COLUMN "checkOutEn" TIMESTAMP(3);

-- La reservación de Gestión de Reservas deja de ocupar la habitación después del check-out.
CREATE OR REPLACE FUNCTION disponibilidad_por_fecha(p_fecha DATE)
RETURNS TABLE (
    no_habitacion TEXT,
    tipo TEXT,
    estado_fisico TEXT,
    estatus TEXT,
    motivo TEXT,
    folio_reserva TEXT,
    huesped TEXT,
    fecha_entrada DATE,
    fecha_salida DATE,
    origen TEXT
)
LANGUAGE sql STABLE AS $$
    SELECT h."noHabitacion",
           h.tipo::TEXT,
           h.estado::TEXT,
           CASE
             WHEN h.estado = 'BLOQUEADA' THEN 'BLOQUEADA'
             WHEN r.folio IS NOT NULL THEN 'OCUPADA'
             WHEN p_fecha <= CURRENT_DATE AND h.estado = 'OCUPADA' THEN 'OCUPADA'
             ELSE 'DISPONIBLE'
           END,
           CASE
             WHEN h.estado = 'BLOQUEADA' THEN 'Bloqueada por daño'
             WHEN r.folio IS NOT NULL THEN 'Reservada para esa fecha'
             WHEN p_fecha <= CURRENT_DATE AND h.estado = 'OCUPADA' THEN 'Huésped alojado'
             ELSE 'Libre'
           END,
           r.folio, r.huesped, r.entrada, r.salida, r.origen
    FROM "Habitacion" h
    LEFT JOIN LATERAL (
        SELECT x."folioReserva" AS folio, x.huesped, x."fechaEntrada" AS entrada, x."fechaSalida" AS salida,
               'Reservación con habitación asignada' AS origen
        FROM "Reservacion" x
        WHERE x."habitacionId" = h.id AND x.estado IN ('CONFIRMADA', 'EN_CURSO')
          AND x."fechaEntrada" <= p_fecha AND x."fechaSalida" > p_fecha
        UNION ALL
        SELECT e."folioReserva", e.huesped, e."fechaEntrada", e."fechaSalida",
               'Gestión de Reservas (API Equipo 3)'
        FROM "ReservaExterna" e
        WHERE e."habitacionId" = h.id AND e.vigente AND e."enFuente" AND e."checkOutEn" IS NULL
          AND e."fechaEntrada" <= p_fecha AND e."fechaSalida" > p_fecha
        LIMIT 1
    ) r ON TRUE
    ORDER BY h."noHabitacion";
$$;
