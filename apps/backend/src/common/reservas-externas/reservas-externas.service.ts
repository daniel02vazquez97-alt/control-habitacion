import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DireccionMensaje, EstadoMensajeIntegracion, InterfaceIntegracion } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EventEmitter2 } from '@nestjs/event-emitter';

/** Reservación tal como la publica Gestión de Reservas (Equipo 3). Se reserva por tipo de habitación, no por número. */
export interface ReservaExterna {
  folioReserva: string;
  huesped: string | null;
  fechaEntrada: string; // AAAA-MM-DD
  fechaSalida: string; // AAAA-MM-DD
  tipoHabitacion: string; // SENCILLA | DOBLE | SUITE
  numeroPersonas: number | null;
  estatus: string; // GARANTIZADA, CANCELADA, ...
  vigente: boolean;
}

export interface ConsultaReservasExternas {
  fuente: string;
  disponible: boolean;
  /** api: recién leídas de Gestión de Reservas; base_de_datos: última copia guardada (la API no respondió). */
  origen?: 'api' | 'base_de_datos' | 'memoria';
  consultadoEn: string | null;
  error?: string;
  reservaciones: ReservaExterna[];
}

const URL_POR_DEFECTO = 'https://reservas-smr.kodicx.dev/api/reservaciones';
const CACHE_MS = 60_000;
const TIMEOUT_MS = 6_000;
/** Estatus que ya no ocupan habitación. */
// PENDIENTE (de pago) tampoco ocupa: la habitación se resta hasta que la reservación queda GARANTIZADA.
const NO_VIGENTES = /CANCEL|NO_SHOW|NOSHOW|RECHAZ|EXPIR|PENDIENTE/i;

const soloFecha = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '');

@Injectable()
export class ReservasExternasService {
  private readonly logger = new Logger(ReservasExternasService.name);
  private cache: ConsultaReservasExternas | null = null;
  private cacheHasta = 0;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private eventEmitter: EventEmitter2,
  ) {}

  /** Avisa un movimiento de disponibilidad (lo registra Sch2InventarioService en RegistroDisponibilidad). */
  private movimiento(
    r: { folioReserva: string; fechaEntrada: Date; fechaSalida: Date },
    hab: { id: string; noHabitacion: string },
    evento: 'RESERVACION' | 'CANCELACION',
  ) {
    const f = (d: Date) => d.toISOString().slice(0, 10);
    this.eventEmitter.emit('disponibilidad.movimiento', {
      evento,
      origen: 'Gestión de Reservas (API Equipo 3)',
      folioReserva: r.folioReserva,
      habitacionId: hab.id,
      noHabitacion: hab.noHabitacion,
      estadoHabitacion: evento === 'RESERVACION' ? 'OCUPADA' : 'DISPONIBLE',
      fechaEntrada: f(r.fechaEntrada),
      fechaSalida: f(r.fechaSalida),
    });
  }

  private get url() {
    return this.config.get<string>('RESERVAS_API_URL') || URL_POR_DEFECTO;
  }

  /**
   * Reservaciones de la API de Gestión de Reservas. Se guardan 60 s en memoria; si la API no responde
   * se usan las últimas obtenidas y se marca disponible=false. No se guardan teléfono ni correo.
   */
  async consultar(): Promise<ConsultaReservasExternas> {
    if (this.config.get<string>('RESERVAS_API_URL') === 'off') {
      return { fuente: 'desactivada', disponible: false, consultadoEn: null, reservaciones: [] };
    }
    if (this.cache && Date.now() < this.cacheHasta) return this.cache;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(this.url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const datos: any = await r.json();
      const lista: any[] = Array.isArray(datos) ? datos : Array.isArray(datos?.data) ? datos.data : [];
      const reservaciones = lista
        .map((x) => {
          const estatus = String(x.estatus_reserva ?? x.estatus ?? '').toUpperCase();
          return {
            folioReserva: String(x.folio_reserva ?? x.folio ?? ''),
            huesped: x.nombre_huesped ?? null,
            fechaEntrada: soloFecha(x.fecha_entrada),
            fechaSalida: soloFecha(x.fecha_salida),
            tipoHabitacion: String(x.tipo_habitacion ?? '').toUpperCase(),
            numeroPersonas: x.numero_huespedes != null ? Number(x.numero_huespedes) : null,
            estatus,
            vigente: !NO_VIGENTES.test(estatus),
          } as ReservaExterna;
        })
        .filter((x) => x.folioReserva && x.fechaEntrada && x.fechaSalida && x.fechaSalida > x.fechaEntrada);
      this.cache = { fuente: this.url, disponible: true, origen: 'api', consultadoEn: new Date().toISOString(), reservaciones };
      this.cacheHasta = Date.now() + CACHE_MS;
      await this.guardarCopia(reservaciones);
      return this.cache;
    } catch (e: any) {
      const error = e?.name === 'AbortError' ? 'Tiempo de espera agotado' : e?.message || 'Error desconocido';
      this.logger.warn(`No se pudo consultar la API de Gestión de Reservas (${this.url}): ${error}`);
      this.cacheHasta = Date.now() + 15_000; // reintentar en 15 s
      // Respaldo: lo último en memoria o, si el backend se reinició, la copia guardada en la base de datos.
      let previo = this.cache?.reservaciones ?? [];
      let origen: 'memoria' | 'base_de_datos' = 'memoria';
      let consultadoEn = this.cache?.consultadoEn ?? null;
      if (previo.length === 0) {
        const copia = await this.leerCopia();
        previo = copia.reservaciones;
        consultadoEn = copia.ultima;
        origen = 'base_de_datos';
      }
      this.cache = { fuente: this.url, disponible: false, origen, consultadoEn, error, reservaciones: previo };
      return this.cache;
    } finally {
      clearTimeout(t);
    }
  }

  /**
   * Guarda en la tabla ReservaExterna la copia de lo que publicó Gestión de Reservas: crea las nuevas,
   * actualiza las que cambiaron (por ejemplo, a CANCELADA) y marca enFuente=false las que ya no aparecen.
   * Si hubo cambios deja un registro en MensajeIntegracion. Un error aquí no afecta la consulta.
   */
  private async guardarCopia(reservaciones: ReservaExterna[]) {
    try {
      const ahora = new Date();
      const fecha = (f: string) => new Date(`${f}T00:00:00.000Z`);
      const folios = reservaciones.map((r) => r.folioReserva);
      const existentes = await this.prisma.reservaExterna.findMany({ where: { folioReserva: { in: folios } } });
      const porFolio = new Map(existentes.map((e) => [e.folioReserva, e]));
      const nuevas: string[] = [];
      const actualizadas: string[] = [];
      const sinCambios: string[] = [];
      for (const r of reservaciones) {
        const datos = {
          huesped: r.huesped,
          fechaEntrada: fecha(r.fechaEntrada),
          fechaSalida: fecha(r.fechaSalida),
          tipoHabitacion: r.tipoHabitacion,
          numeroPersonas: r.numeroPersonas,
          estatus: r.estatus,
          vigente: r.vigente,
          enFuente: true,
        };
        const e = porFolio.get(r.folioReserva);
        if (!e) {
          await this.prisma.reservaExterna.create({ data: { folioReserva: r.folioReserva, ...datos, ultimaSincronizacion: ahora } });
          nuevas.push(r.folioReserva);
        } else if (
          e.huesped !== datos.huesped ||
          +e.fechaEntrada !== +datos.fechaEntrada ||
          +e.fechaSalida !== +datos.fechaSalida ||
          e.tipoHabitacion !== datos.tipoHabitacion ||
          e.numeroPersonas !== datos.numeroPersonas ||
          e.estatus !== datos.estatus ||
          e.vigente !== datos.vigente ||
          !e.enFuente
        ) {
          // Si cambiaron fechas o tipo, se libera la habitación asignada para volver a asignarla.
          const reasignar =
            +e.fechaEntrada !== +datos.fechaEntrada || +e.fechaSalida !== +datos.fechaSalida || e.tipoHabitacion !== datos.tipoHabitacion;
          await this.prisma.reservaExterna.update({
            where: { id: e.id },
            data: { ...datos, ultimaSincronizacion: ahora, ...(reasignar ? { habitacionId: null } : {}) },
          });
          // Se canceló (o cambió de fechas) una reservación que ocupaba una habitación: queda libre.
          if (e.habitacionId && e.vigente && e.enFuente && !e.checkOutEn && (!datos.vigente || reasignar)) {
            const hab = await this.prisma.habitacion.findUnique({ where: { id: e.habitacionId } });
            if (hab) this.movimiento(e, hab, 'CANCELACION');
          }
          actualizadas.push(r.folioReserva);
        } else {
          sinCambios.push(r.folioReserva);
        }
      }
      if (sinCambios.length) {
        await this.prisma.reservaExterna.updateMany({ where: { folioReserva: { in: sinCambios } }, data: { ultimaSincronizacion: ahora } });
      }
      const retiradas = await this.prisma.reservaExterna.findMany({
        where: { enFuente: true, folioReserva: { notIn: folios } },
        select: { folioReserva: true },
      });
      if (retiradas.length) {
        await this.prisma.reservaExterna.updateMany({
          where: { folioReserva: { in: retiradas.map((x) => x.folioReserva) } },
          data: { enFuente: false, ultimaSincronizacion: ahora },
        });
      }
      const asignadas = await this.asignarHabitaciones();
      if (nuevas.length || actualizadas.length || retiradas.length || asignadas.length) {
        await this.prisma.mensajeIntegracion.create({
          data: {
            idMensaje: randomUUID(),
            direccion: DireccionMensaje.ENTRANTE,
            interface: InterfaceIntegracion.RES_HOSP_1,
            payload: {
              tipo: 'SINCRONIZACION_RESERVAS',
              fuente: this.url,
              nuevas,
              actualizadas,
              retiradas: retiradas.map((x) => x.folioReserva),
              habitacionesAsignadas: asignadas,
              totalEnFuente: reservaciones.length,
            } as any,
            estado: EstadoMensajeIntegracion.PROCESADO,
            intentos: 1,
          },
        });
        this.logger.log(`Reservas sincronizadas: ${nuevas.length} nuevas, ${actualizadas.length} actualizadas, ${retiradas.length} retiradas.`);
      }
    } catch (e: any) {
      this.logger.error(`No se pudo guardar la copia de las reservaciones de Gestión de Reservas: ${e?.message}`);
    }
  }

  /** Última copia guardada (solo las que seguían publicadas en la API de Reservas). */
  private async leerCopia(): Promise<{ reservaciones: ReservaExterna[]; ultima: string | null }> {
    try {
      const filas = await this.prisma.reservaExterna.findMany({ where: { enFuente: true }, orderBy: { fechaEntrada: 'asc' } });
      const f = (d: Date) => d.toISOString().slice(0, 10);
      const ultima = filas.reduce<Date | null>((m, x) => (!m || x.ultimaSincronizacion > m ? x.ultimaSincronizacion : m), null);
      return {
        ultima: ultima ? ultima.toISOString() : null,
        reservaciones: filas.map((x) => ({
          folioReserva: x.folioReserva,
          huesped: x.huesped,
          fechaEntrada: f(x.fechaEntrada),
          fechaSalida: f(x.fechaSalida),
          tipoHabitacion: x.tipoHabitacion,
          numeroPersonas: x.numeroPersonas,
          estatus: x.estatus,
          vigente: x.vigente,
        })),
      };
    } catch {
      return { reservaciones: [], ultima: null };
    }
  }

  /**
   * Gestión de Reservas solo indica el tipo de habitación. A cada reservación vigente sin habitación se le asigna
   * la primera habitación de ese tipo (por número) que no esté bloqueada ni tenga otra reservación en esas fechas.
   * Devuelve los folios asignados como "FOLIO→NÚMERO". Si no hay habitación libre, queda sin asignar (sobreventa).
   */
  async asignarHabitaciones(): Promise<string[]> {
    const vigentes = ['CONFIRMADA', 'EN_CURSO'] as any;
    const pendientes = await this.prisma.reservaExterna.findMany({
      where: { vigente: true, enFuente: true, checkOutEn: null, habitacionId: null },
      orderBy: [{ fechaEntrada: 'asc' }, { folioReserva: 'asc' }],
    });
    const asignadas: string[] = [];
    for (const p of pendientes) {
      const candidatas = await this.prisma.habitacion.findMany({
        where: { tipo: p.tipoHabitacion as any, estado: { not: 'BLOQUEADA' } },
        orderBy: { noHabitacion: 'asc' },
      });
      for (const h of candidatas) {
        const cruce = { fechaEntrada: { lt: p.fechaSalida }, fechaSalida: { gt: p.fechaEntrada } };
        const [propias, externas] = await Promise.all([
          this.prisma.reservacion.count({ where: { habitacionId: h.id, estado: { in: vigentes }, ...cruce } }),
          this.prisma.reservaExterna.count({ where: { habitacionId: h.id, vigente: true, enFuente: true, checkOutEn: null, id: { not: p.id }, ...cruce } }),
        ]);
        if (propias === 0 && externas === 0) {
          await this.prisma.reservaExterna.update({ where: { id: p.id }, data: { habitacionId: h.id } });
          asignadas.push(`${p.folioReserva}→${h.noHabitacion}`);
          this.movimiento(p, h, 'RESERVACION');
          break;
        }
      }
    }
    return asignadas;
  }

  /** Reservaciones de Gestión de Reservas ya guardadas, con la habitación asignada (para pantallas). */
  async listarConHabitacion() {
    const consulta = await this.consultar();
    const filas = await this.prisma.reservaExterna.findMany({
      where: { enFuente: true },
      include: { habitacion: { select: { noHabitacion: true } } },
      orderBy: { fechaEntrada: 'asc' },
    });
    const f = (d: Date) => d.toISOString().slice(0, 10);
    return {
      fuente: consulta.fuente,
      disponible: consulta.disponible,
      origen: consulta.origen,
      consultadoEn: consulta.consultadoEn,
      error: consulta.error,
      reservaciones: filas.map((x) => ({
        folioReserva: x.folioReserva,
        huesped: x.huesped,
        fechaEntrada: f(x.fechaEntrada),
        fechaSalida: f(x.fechaSalida),
        tipoHabitacion: x.tipoHabitacion,
        noHabitacion: x.habitacion?.noHabitacion ?? null,
        numeroPersonas: x.numeroPersonas,
        estatus: x.checkOutEn ? `${x.estatus} · CHECK-OUT` : x.checkInEn ? `${x.estatus} · CHECK-IN` : x.estatus,
        // Ocupa habitación solo mientras está vigente y no se ha hecho el check-out
        vigente: x.vigente && !x.checkOutEn,
      })),
    };
  }
}
