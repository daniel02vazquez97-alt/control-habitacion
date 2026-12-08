import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
  EstadoHabitacion,
  OrigenBitacora,
  Habitacion,
  BitacoraEstado,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReservasExternasService } from '../../common/reservas-externas/reservas-externas.service';
import { randomUUID } from 'crypto';
import { DireccionMensaje, EstadoMensajeIntegracion, EstadoReservacion, InterfaceIntegracion } from '@prisma/client';
import { EdoHabitacionDto, TipoMovimiento } from './dto/edo-habitacion.dto';

/** Fecha a medianoche UTC (así se guardan las columnas DATE). */
export function aFechaUTC(valor: string): Date {
  const d = new Date(valor);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Capacidad de personas por tipo de habitación (dato de la interface 15). */
export const CAPACIDAD_POR_TIPO: Record<string, number> = { SENCILLA: 2, DOBLE: 4, SUITE: 4 };
import {
  EstadoHabitacionInterno,
  esTransicionValida,
  obtenerEstadoExterno,
} from '@control-habitacion/shared';

export interface EventoEstadoCambiado {
  habitacionId: string;
  noHabitacion: string;
  tipo: string;
  estadoAnterior: EstadoHabitacion;
  estadoNuevo: EstadoHabitacion;
  origen: OrigenBitacora;
  usuarioId?: string | null;
  nota?: string | null;
  fechaHora: Date;
}

/** Movimiento que cambia la disponibilidad de una habitación (ver registrarMovimiento). */
export interface MovimientoDisponibilidad {
  evento: 'RESERVACION' | 'CANCELACION' | 'CHECKIN' | 'CHECKOUT';
  origen: string;
  folioReserva?: string;
  habitacionId?: string;
  noHabitacion?: string;
  estadoHabitacion: 'OCUPADA' | 'DISPONIBLE';
  fechaEntrada: string;
  fechaSalida?: string;
}

@Injectable()
export class Sch2InventarioService {
  private readonly logger = new Logger(Sch2InventarioService.name);

  constructor(
    private prisma: PrismaService,
    private eventEmitter: EventEmitter2,
    @Optional() private reservasExternas?: ReservasExternasService,
  ) {}

  async consultarTodas(piso?: number, estado?: EstadoHabitacion): Promise<Habitacion[]> {
    const where: any = {};
    // El ValidationPipe convierte un ?piso ausente en NaN: solo se filtra si es un número válido.
    if (piso !== undefined && piso !== null && !Number.isNaN(Number(piso))) where.piso = Number(piso);
    if (estado) where.estado = estado;

    return this.prisma.habitacion.findMany({
      where,
      orderBy: [{ piso: 'asc' }, { noHabitacion: 'asc' }],
    });
  }

  async consultarPorId(id: string) {
    const habitacion = await this.prisma.habitacion.findUnique({
      where: { id },
      include: {
        bitacoras: {
          orderBy: { fechaHora: 'desc' },
          take: 20,
          include: {
            usuario: {
              select: { id: true, nombre: true, rol: true },
            },
          },
        },
        asignaciones: {
          where: { terminadaEn: null },
          orderBy: { creadaEn: 'desc' },
          take: 1,
          include: {
            camarista: { select: { id: true, nombre: true } },
            auxiliar: { select: { id: true, nombre: true } },
          },
        },
        reservaciones: {
          where: {
            estado: { in: [EstadoReservacion.CONFIRMADA, EstadoReservacion.EN_CURSO] },
            fechaSalida: { gte: aFechaUTC(new Date().toISOString()) },
          },
          orderBy: { fechaEntrada: 'asc' },
        },
        inspecciones: {
          orderBy: { fechaHora: 'desc' },
          take: 1,
          include: {
            supervisor: { select: { id: true, nombre: true } },
            reparaciones: true,
          },
        },
      },
    });

    if (!habitacion) {
      throw new NotFoundException({
        codigo: 'HABITACION_NO_ENCONTRADA',
        mensaje: `No se encontró la habitación con ID ${id}.`,
      });
    }

    return habitacion;
  }

  /**
   * Interface 15 DispHabitaciones.
   * Sin fechas: estatus en este momento. Con fechaEntrada y fechaSalida: estatus para esa estancia
   * (BLOQUEADA si está bloqueada; OCUPADA si ya tiene una reservación que se traslapa o si la estancia
   * empieza hoy y la habitación está ocupada; DISPONIBLE en otro caso).
   */
  async consultarDisponibilidad(
    estatus?: string,
    tipo?: string,
    fechaEntrada?: string,
    fechaSalida?: string,
    fecha?: string,
    noHabitacion?: string,
  ) {
    return (await this.evaluarDisponibilidad({ estatus, tipo, fechaEntrada, fechaSalida, fecha, noHabitacion })).respuesta;
  }

  /**
   * Calcula la API 15 y devuelve, además de la respuesta, la evaluación de TODAS las habitaciones
   * (también las que los filtros dejaron fuera) para registrarla en la trazabilidad.
   * motivo: LIBRE | LISTA_PARA_ENTREGA | BLOQUEADA_POR_DANIO | RESERVACION | HUESPED_ALOJADO |
   *         RESERVA_EXTERNA | EN_LIMPIEZA | PENDIENTE_INSPECCION
   */
  async evaluarDisponibilidad(f: {
    estatus?: string;
    tipo?: string;
    fechaEntrada?: string;
    fechaSalida?: string;
    fecha?: string;
    noHabitacion?: string;
  }, opciones: { sincronizar?: boolean } = {}) {
    let { fechaEntrada, fechaSalida } = f;
    const { estatus, tipo, fecha, noHabitacion } = f;
    // ?fecha=AAAA-MM-DD equivale a la noche de ese día: entrada = fecha, salida = fecha + 1
    if (fecha && !(fechaEntrada && fechaSalida)) {
      const d = aFechaUTC(fecha);
      if (isNaN(+d)) {
        throw new BadRequestException({ codigo: 'FECHAS_INVALIDAS', mensaje: 'Envía fecha como AAAA-MM-DD.' });
      }
      fechaEntrada = d.toISOString().slice(0, 10);
      fechaSalida = new Date(+d + 86400000).toISOString().slice(0, 10);
    }
    const where: any = {};
    if (tipo) where.tipo = tipo.toUpperCase();
    // noHabitacion y estatus se filtran al final: el apartado por tipo considera todas las habitaciones del tipo.
    const porFechas = !!(fechaEntrada && fechaSalida);
    let entrada: Date | undefined;
    let salida: Date | undefined;
    if (porFechas) {
      entrada = aFechaUTC(fechaEntrada!);
      salida = aFechaUTC(fechaSalida!);
      if (isNaN(+entrada) || isNaN(+salida) || salida <= entrada) {
        throw new BadRequestException({
          codigo: 'FECHAS_INVALIDAS',
          mensaje: 'Envía fechaEntrada y fechaSalida como AAAA-MM-DD, con la salida posterior a la entrada.',
        });
      }
    }
    // Con fechas: primero se sincronizan las reservaciones de Gestión de Reservas (y se les asigna habitación).
    let externas: any;
    if (porFechas && this.reservasExternas && opciones.sincronizar !== false) {
      const consulta = await this.reservasExternas.consultar();
      externas = { fuente: 'Gestión de Reservas', disponible: consulta.disponible, consultadoEn: consulta.consultadoEn };
    }
    const habitaciones = await this.prisma.habitacion.findMany({
      where,
      orderBy: { noHabitacion: 'asc' },
      include: porFechas
        ? {
            reservaciones: {
              where: {
                estado: { in: [EstadoReservacion.CONFIRMADA, EstadoReservacion.EN_CURSO] },
                fechaEntrada: { lt: salida },
                fechaSalida: { gt: entrada },
              },
              select: { folioReserva: true },
            },
            reservasExternas: {
              where: { vigente: true, enFuente: true, checkOutEn: null, fechaEntrada: { lt: salida }, fechaSalida: { gt: entrada } },
              select: { folioReserva: true },
            },
          }
        : undefined,
    });
    const hoy = aFechaUTC(new Date().toISOString());
    const MOTIVO_SIN_FECHA: Record<string, string> = {
      VACANTE_INSPECCIONADA: 'LISTA_PARA_ENTREGA',
      BLOQUEADA: 'BLOQUEADA_POR_DANIO',
      OCUPADA: 'HUESPED_ALOJADO',
      VACANTE_SUCIA: 'EN_LIMPIEZA',
      VACANTE_LIMPIA: 'PENDIENTE_INSPECCION',
    };
    const lista = habitaciones.map((h: any) => {
      let est = obtenerEstadoExterno(h.estado as unknown as EstadoHabitacionInterno) as string;
      let motivo = MOTIVO_SIN_FECHA[h.estado] ?? 'LIBRE';
      let folios: string[] = [];
      if (porFechas) {
        if (h.estado === EstadoHabitacion.BLOQUEADA) {
          est = 'BLOQUEADA';
          motivo = 'BLOQUEADA_POR_DANIO';
        } else if (h.reservaciones.length > 0) {
          est = 'OCUPADA';
          motivo = 'RESERVACION';
          folios = h.reservaciones.map((r: any) => r.folioReserva);
        } else if (h.reservasExternas.length > 0) {
          est = 'OCUPADA';
          motivo = 'RESERVA_EXTERNA';
          folios = h.reservasExternas.map((r: any) => r.folioReserva);
        } else if (entrada! <= hoy && h.estado === EstadoHabitacion.OCUPADA) {
          est = 'OCUPADA';
          motivo = 'HUESPED_ALOJADO';
        } else {
          est = 'DISPONIBLE';
          motivo = 'LIBRE';
        }
      }
      return {
        noHabitacion: h.noHabitacion as string,
        tipoHabitacion: h.tipo as string,
        capacidadPersonas: (CAPACIDAD_POR_TIPO[h.tipo] ?? null) as number | null,
        estatus: est,
        motivo,
        folios,
      };
    });

    const mostrada = (h: (typeof lista)[number]) =>
      (!noHabitacion || h.noHabitacion === noHabitacion) && (!estatus || h.estatus === estatus.toUpperCase());
    const resultado = lista.filter(mostrada);
    const respuesta = {
      fechaHora: new Date().toISOString(),
      ...(porFechas ? { fechaEntrada: fechaEntrada!.slice(0, 10), fechaSalida: fechaSalida!.slice(0, 10) } : {}),
      ...(externas ? { reservasExternas: externas } : {}),
      habitaciones: resultado,
    };
    return {
      respuesta,
      fechaEntrada: porFechas ? entrada : undefined,
      fechaSalida: porFechas ? salida : undefined,
      evaluadas: lista.map((h) => ({
        noHabitacion: h.noHabitacion,
        tipoHabitacion: h.tipoHabitacion,
        estatus: h.estatus,
        motivo: h.motivo,
        folios: h.folios,
        mostrada: mostrada(h),
      })),
    };
  }

  /**
   * Registra en RegistroDisponibilidad un movimiento (reservación, cancelación, check-in o check-out) con el
   * conteo de habitaciones disponibles, ocupadas y bloqueadas en esas fechas justo después del movimiento.
   * Lo disparan los servicios con el evento 'disponibilidad.movimiento'. Un error aquí no afecta la operación.
   */
  @OnEvent('disponibilidad.movimiento', { async: true })
  async registrarMovimiento(m: MovimientoDisponibilidad) {
    try {
      const entrada = m.fechaEntrada.slice(0, 10);
      let salida = (m.fechaSalida || '').slice(0, 10);
      if (!salida || salida <= entrada) salida = new Date(+aFechaUTC(entrada) + 86400000).toISOString().slice(0, 10);
      const ev = await this.evaluarDisponibilidad({ fechaEntrada: entrada, fechaSalida: salida }, { sincronizar: false });
      const contar = (e: string) => ev.evaluadas.filter((x) => x.estatus === e).length;
      let habitacionId = m.habitacionId ?? null;
      if (!habitacionId && m.noHabitacion) {
        habitacionId = (await this.prisma.habitacion.findUnique({ where: { noHabitacion: m.noHabitacion } }))?.id ?? null;
      }
      await this.prisma.registroDisponibilidad.create({
        data: {
          evento: m.evento,
          origen: m.origen,
          folioReserva: m.folioReserva ?? null,
          habitacionId,
          noHabitacion: m.noHabitacion ?? null,
          estadoHabitacion: m.estadoHabitacion,
          fechaEntrada: aFechaUTC(entrada),
          fechaSalida: aFechaUTC(salida),
          disponibles: contar('DISPONIBLE'),
          ocupadas: contar('OCUPADA'),
          bloqueadas: contar('BLOQUEADA'),
          total: ev.evaluadas.length,
        },
      });
    } catch (e: any) {
      this.logger.error(`No se pudo registrar el movimiento de disponibilidad: ${e?.message}`);
    }
  }

  /** Guarda en ConsultaDisponibilidad quién consultó la API 15, con qué filtros y qué se informó. */
  async registrarConsulta(
    origen: { ip?: string; agente?: string },
    parametros: Record<string, string | undefined>,
    evaluacion: Awaited<ReturnType<Sch2InventarioService['evaluarDisponibilidad']>>,
  ) {
    try {
      const contar = (e: string) => evaluacion.evaluadas.filter((x) => x.estatus === e).length;
      const limpios = Object.fromEntries(Object.entries(parametros).filter(([, v]) => v));
      await this.prisma.consultaDisponibilidad.create({
        data: {
          ip: origen.ip?.slice(0, 60) || null,
          agente: origen.agente?.slice(0, 200) || null,
          parametros: limpios,
          fechaEntrada: evaluacion.fechaEntrada ?? null,
          fechaSalida: evaluacion.fechaSalida ?? null,
          disponibles: contar('DISPONIBLE'),
          ocupadas: contar('OCUPADA'),
          bloqueadas: contar('BLOQUEADA'),
          detalle: evaluacion.evaluadas as any,
        },
      });
    } catch (e: any) {
      this.logger.error(`No se pudo registrar la consulta de disponibilidad: ${e?.message}`);
    }
  }

  /** Interface 14 EdoHabitacion: CHECKIN -> OCUPADA, CHECKOUT -> VACANTE_SUCIA. */
  async procesarEdoHabitacion(noHabitacion: string, dto: EdoHabitacionDto) {
    const idMensaje = dto.idMensaje || randomUUID();
    if (dto.idMensaje) {
      const previo = await this.prisma.mensajeIntegracion.findUnique({ where: { idMensaje } });
      if (previo) {
        const h = await this.consultarPorNumero(noHabitacion);
        return {
          noHabitacion, tipoMovimiento: dto.tipoMovimiento, estadoNuevo: h.estado,
          estatus: obtenerEstadoExterno(h.estado as unknown as EstadoHabitacionInterno),
          duplicado: true,
          aviso: `Este idMensaje ya se había procesado el ${previo.fechaHora.toISOString()}; no se volvió a aplicar. Para un movimiento nuevo envía otro idMensaje o no lo envíes.`,
          acuse: { idMensaje, recibido: previo.fechaHora.toISOString() },
        };
      }
    }
    const habitacion = await this.consultarPorNumero(noHabitacion);
    const checkIn = dto.tipoMovimiento === TipoMovimiento.CHECKIN;

    // Check-out de una habitación que ya no está ocupada (por ejemplo, la salida se registró por otra vía):
    // si la estancia sigue abierta en reservaciones solo se cierra, sin volver a ensuciar la habitación.
    if (!checkIn && habitacion.estado !== EstadoHabitacion.OCUPADA) {
      const cerradas = await this.finalizarEstanciasEnCurso(habitacion.id, dto.folioReserva);
      if (cerradas > 0) {
        return {
          noHabitacion,
          tipoMovimiento: dto.tipoMovimiento,
          estadoAnterior: habitacion.estado,
          estadoNuevo: habitacion.estado,
          estatus: obtenerEstadoExterno(habitacion.estado as unknown as EstadoHabitacionInterno),
          aviso: 'La habitación ya estaba desocupada; solo se cerró la reservación en curso.',
          acuse: { idMensaje, recibido: new Date().toISOString() },
        };
      }
    }

    const nuevo = checkIn ? EstadoHabitacion.OCUPADA : EstadoHabitacion.VACANTE_SUCIA;
    const { habitacion: h } = await this.cambiarEstado(
      habitacion.id, nuevo, OrigenBitacora.RECEPCION, null,
      `EdoHabitacion ${dto.tipoMovimiento} recibido de Recepción. Folio ${dto.folioReserva} (${dto.fechaEntrada} a ${dto.fechaSalida}).`,
    );
    // Reservaciones: el check-in con su folio la pone EN_CURSO; el check-out cierra la estancia de la habitación.
    if (checkIn) {
      await this.prisma.reservacion.updateMany({
        where: { folioReserva: dto.folioReserva, habitacionId: habitacion.id, estado: EstadoReservacion.CONFIRMADA },
        data: { estado: EstadoReservacion.EN_CURSO },
      });
      // Si el folio es de Gestión de Reservas, la reservación queda en la habitación real del check-in.
      await this.prisma.reservaExterna.updateMany({
        where: { folioReserva: dto.folioReserva },
        data: { habitacionId: habitacion.id, checkInEn: new Date(), checkOutEn: null },
      });
    } else {
      await this.finalizarEstanciasEnCurso(habitacion.id, dto.folioReserva);
    }
    const hoyTxt = aFechaUTC(new Date().toISOString()).toISOString().slice(0, 10);
    this.eventEmitter.emit('disponibilidad.movimiento', {
      evento: checkIn ? 'CHECKIN' : 'CHECKOUT',
      origen: 'Recepción (API 14)',
      folioReserva: dto.folioReserva,
      habitacionId: habitacion.id,
      noHabitacion,
      estadoHabitacion: checkIn ? 'OCUPADA' : 'DISPONIBLE',
      // Check-in: la estancia completa. Check-out: la habitación vuelve a venderse desde hoy.
      fechaEntrada: checkIn ? dto.fechaEntrada : hoyTxt,
      fechaSalida: checkIn ? dto.fechaSalida : undefined,
    } as MovimientoDisponibilidad);
    const msg = await this.prisma.mensajeIntegracion.create({
      data: {
        idMensaje,
        direccion: DireccionMensaje.ENTRANTE,
        interface: checkIn ? InterfaceIntegracion.REC_HOSP_2 : InterfaceIntegracion.REC_HOSP_1,
        payload: { noHabitacion, ...dto } as any,
        estado: EstadoMensajeIntegracion.PROCESADO,
        intentos: 1,
      },
    });
    return {
      noHabitacion,
      tipoMovimiento: dto.tipoMovimiento,
      estadoAnterior: habitacion.estado,
      estadoNuevo: h.estado,
      estatus: obtenerEstadoExterno(h.estado as unknown as EstadoHabitacionInterno),
      acuse: { idMensaje, recibido: msg.fechaHora.toISOString() },
    };
  }

  /**
   * Cierra (FINALIZADA) las estancias abiertas de una habitación: cualquier reservación EN_CURSO
   * (una habitación solo aloja una estancia a la vez) y la del folio indicado si seguía CONFIRMADA.
   * Devuelve cuántas reservaciones se cerraron.
   */
  async finalizarEstanciasEnCurso(habitacionId: string, folioReserva?: string): Promise<number> {
    const r = await this.prisma.reservacion.updateMany({
      where: {
        habitacionId,
        OR: [
          { estado: EstadoReservacion.EN_CURSO },
          ...(folioReserva ? [{ folioReserva, estado: EstadoReservacion.CONFIRMADA }] : []),
        ],
      },
      data: { estado: EstadoReservacion.FINALIZADA },
    });
    // Reservaciones de Gestión de Reservas alojadas en esta habitación (o con ese folio): se cierra la estancia
    // para que la habitación vuelva a estar disponible aunque Reservas la siga publicando como GARANTIZADA.
    const e = await this.prisma.reservaExterna.updateMany({
      where: {
        checkOutEn: null,
        OR: [
          { habitacionId, checkInEn: { not: null } },
          ...(folioReserva ? [{ folioReserva }] : []),
        ],
      },
      data: { checkOutEn: new Date() },
    });
    return r.count + e.count;
  }

  async consultarPorNumero(noHabitacion: string): Promise<Habitacion> {
    const habitacion = await this.prisma.habitacion.findUnique({
      where: { noHabitacion },
    });

    if (!habitacion) {
      throw new NotFoundException({
        codigo: 'HABITACION_NO_ENCONTRADA',
        mensaje: `No se encontró la habitación número ${noHabitacion}.`,
      });
    }

    return habitacion;
  }

  async cambiarEstado(
    habitacionId: string,
    nuevoEstado: EstadoHabitacion,
    origen: OrigenBitacora,
    usuarioId?: string | null,
    nota?: string | null,
  ): Promise<{ habitacion: Habitacion; bitacora: BitacoraEstado }> {
    const habitacion = await this.consultarPorId(habitacionId);
    const estadoActual = habitacion.estado;

    // Validación formal de máquina de estados
    const esValida = esTransicionValida(
      estadoActual as unknown as EstadoHabitacionInterno,
      nuevoEstado as unknown as EstadoHabitacionInterno,
    );

    if (!esValida) {
      const msg = `Transición de estado no permitida: de '${estadoActual}' hacia '${nuevoEstado}'.`;
      this.logger.warn(`Intento de transición inválida: Habitación ${habitacion.noHabitacion} ${msg}`);
      throw new ConflictException({
        codigo: 'TRANSICION_ESTADO_INVALIDA',
        mensaje: msg,
        detalles: {
          habitacion: habitacion.noHabitacion,
          estadoActual,
          estadoSolicitado: nuevoEstado,
        },
      });
    }

    // Ejecución transaccional atómica
    const resultado = await this.prisma.$transaction(async (tx) => {
      const habitacionActualizada = await tx.habitacion.update({
        where: { id: habitacionId },
        data: { estado: nuevoEstado },
      });

      const bitacora = await tx.bitacoraEstado.create({
        data: {
          habitacionId,
          estadoAnterior: estadoActual,
          estadoNuevo: nuevoEstado,
          origen,
          usuarioId: usuarioId || null,
          nota: nota || null,
        },
      });

      return { habitacion: habitacionActualizada, bitacora };
    });

    this.logger.log(
      `Estado actualizado: Habitación ${habitacion.noHabitacion} pasó de ${estadoActual} a ${nuevoEstado} [Origen: ${origen}]`,
    );

    // Emitir evento en el bus interno
    const evento: EventoEstadoCambiado = {
      habitacionId,
      noHabitacion: habitacion.noHabitacion,
      tipo: habitacion.tipo,
      estadoAnterior: estadoActual,
      estadoNuevo: nuevoEstado,
      origen,
      usuarioId,
      nota,
      fechaHora: resultado.bitacora.fechaHora,
    };

    this.eventEmitter.emit('habitacion.estadoCambiado', evento);

    return resultado;
  }

  async obtenerContadoresPorEstado() {
    const habitaciones = await this.prisma.habitacion.findMany({
      select: { estado: true },
    });

    const contadores: Record<string, number> = {
      [EstadoHabitacion.VACANTE_SUCIA]: 0,
      [EstadoHabitacion.VACANTE_LIMPIA]: 0,
      [EstadoHabitacion.VACANTE_INSPECCIONADA]: 0,
      [EstadoHabitacion.BLOQUEADA]: 0,
      [EstadoHabitacion.OCUPADA]: 0,
    };

    habitaciones.forEach((h) => {
      contadores[h.estado] = (contadores[h.estado] || 0) + 1;
    });

    return {
      total: habitaciones.length,
      porEstado: contadores,
    };
  }
}
