import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
  Logger,
  Optional,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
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
    // ?fecha=AAAA-MM-DD equivale a la noche de ese día: entrada = fecha, salida = fecha + 1
    if (fecha && !(fechaEntrada && fechaSalida)) {
      const f = aFechaUTC(fecha);
      if (isNaN(+f)) {
        throw new BadRequestException({ codigo: 'FECHAS_INVALIDAS', mensaje: 'Envía fecha como AAAA-MM-DD.' });
      }
      fechaEntrada = f.toISOString().slice(0, 10);
      fechaSalida = new Date(+f + 86400000).toISOString().slice(0, 10);
    }
    const where: any = {};
    if (tipo) where.tipo = tipo.toUpperCase();
    // noHabitacion se filtra al final: con fechas, el apartado por tipo considera todas las habitaciones del tipo.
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
              select: { id: true },
            },
          }
        : undefined,
    });
    const hoy = aFechaUTC(new Date().toISOString());
    const lista = habitaciones.map((h: any) => {
      let est = obtenerEstadoExterno(h.estado as unknown as EstadoHabitacionInterno) as string;
      if (porFechas) {
        if (h.estado === EstadoHabitacion.BLOQUEADA) est = 'BLOQUEADA';
        else if (h.reservaciones.length > 0) est = 'OCUPADA';
        else if (entrada! <= hoy && h.estado === EstadoHabitacion.OCUPADA) est = 'OCUPADA';
        else est = 'DISPONIBLE';
      }
      return {
        noHabitacion: h.noHabitacion,
        tipoHabitacion: h.tipo,
        capacidadPersonas: CAPACIDAD_POR_TIPO[h.tipo] ?? null,
        estatus: est,
      };
    });

    // Reservaciones de Gestión de Reservas (API del Equipo 3): reservan por tipo, no por número.
    // Por cada tipo se apartan tantas habitaciones libres como reservaciones coincidan en la noche más llena.
    let externas: any;
    if (porFechas && this.reservasExternas) {
      const e = entrada!.toISOString().slice(0, 10);
      const s = salida!.toISOString().slice(0, 10);
      const { consulta, demanda } = await this.reservasExternas.demandaPorTipo(e, s);
      for (const [tipoHab, n] of Object.entries(demanda)) {
        lista
          .filter((h) => h.tipoHabitacion === tipoHab && h.estatus === 'DISPONIBLE')
          .slice(0, n)
          .forEach((h) => (h.estatus = 'OCUPADA'));
      }
      externas = {
        fuente: 'Gestión de Reservas',
        disponible: consulta.disponible,
        consultadoEn: consulta.consultadoEn,
        apartadasPorTipo: demanda,
      };
    }

    let resultado = lista;
    if (noHabitacion) resultado = resultado.filter((h) => h.noHabitacion === noHabitacion);
    if (estatus) resultado = resultado.filter((h) => h.estatus === estatus.toUpperCase());
    return {
      fechaHora: new Date().toISOString(),
      ...(porFechas ? { fechaEntrada: fechaEntrada!.slice(0, 10), fechaSalida: fechaSalida!.slice(0, 10) } : {}),
      ...(externas ? { reservasExternas: externas } : {}),
      habitaciones: resultado,
    };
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
    } else {
      await this.finalizarEstanciasEnCurso(habitacion.id, dto.folioReserva);
    }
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
    return r.count;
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
