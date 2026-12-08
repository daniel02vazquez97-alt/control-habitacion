import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { Sch2InventarioService, aFechaUTC } from '../sch2-inventario/sch2-inventario.service';

const DIA_MS = 86400000;
const f10 = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

const TITULO_MENSAJE: Record<string, string> = {
  REC_HOSP_1: 'Check-out recibido de Recepción',
  REC_HOSP_2: 'Check-in recibido de Recepción',
  RES_HOSP_1: 'Reservación recibida',
  HOSP_RES_1: 'Reporte inicial enviado a Reservaciones',
  HOSP_RES_2: 'Cambio de estado enviado a Reservaciones',
};

export const TEXTO_MOTIVO: Record<string, string> = {
  LIBRE: 'Libre para esas fechas',
  LISTA_PARA_ENTREGA: 'Inspeccionada, lista para entregar',
  BLOQUEADA_POR_DANIO: 'Bloqueada por daño',
  RESERVACION: 'Reservación con habitación asignada',
  HUESPED_ALOJADO: 'Huésped alojado',
  RESERVA_EXTERNA: 'Reservada por Gestión de Reservas',
  EN_LIMPIEZA: 'Vacante sucia, en limpieza',
  PENDIENTE_INSPECCION: 'Vacante limpia, falta inspección',
};

@Injectable()
export class Sch10TrazabilidadService {
  constructor(
    private prisma: PrismaService,
    private inventario: Sch2InventarioService,
  ) {}

  /** Todo lo que pasó con una habitación y lo que se informó de ella para una fecha (noche). */
  async habitacion(noHabitacion: string, fecha?: string) {
    const hab = await this.prisma.habitacion.findUnique({ where: { noHabitacion } });
    if (!hab) {
      throw new NotFoundException({ codigo: 'HABITACION_NO_ENCONTRADA', mensaje: `No existe la habitación ${noHabitacion}.` });
    }
    const dia = aFechaUTC(fecha || new Date().toISOString());
    const diaSig = new Date(+dia + DIA_MS);

    const [bitacoras, reservaciones, externas, consultas, mensajes, actual] = await Promise.all([
      this.prisma.bitacoraEstado.findMany({
        where: { habitacionId: hab.id },
        include: { usuario: { select: { nombre: true, rol: true } } },
        orderBy: { fechaHora: 'desc' },
        take: 100,
      }),
      this.prisma.reservacion.findMany({ where: { habitacionId: hab.id }, orderBy: { fechaEntrada: 'desc' }, take: 50 }),
      this.prisma.reservaExterna.findMany({
        where: { habitacionId: hab.id },
        orderBy: { fechaEntrada: 'desc' },
        take: 50,
      }),
      this.prisma.consultaDisponibilidad.findMany({
        where: {
          OR: [
            { fechaEntrada: { lte: dia }, fechaSalida: { gt: dia } },
            { fechaEntrada: null, fechaHora: { gte: dia, lt: diaSig } },
          ],
        },
        orderBy: { fechaHora: 'desc' },
        take: 200,
      }),
      this.prisma.mensajeIntegracion.findMany({
        where: { payload: { path: ['noHabitacion'], equals: noHabitacion } },
        orderBy: { fechaHora: 'desc' },
        take: 50,
      }),
      this.inventario.evaluarDisponibilidad({ fecha: f10(dia)!, noHabitacion }),
    ]);

    const informes = consultas
      .map((c) => {
        const e = ((c.detalle as any[]) || []).find((x) => x.noHabitacion === noHabitacion);
        if (!e) return null;
        return {
          id: c.id,
          fechaHora: c.fechaHora,
          ip: c.ip,
          parametros: c.parametros,
          fechaEntrada: f10(c.fechaEntrada),
          fechaSalida: f10(c.fechaSalida),
          estatus: e.estatus,
          motivo: e.motivo,
          motivoTexto: TEXTO_MOTIVO[e.motivo] || e.motivo,
          folios: e.folios || [],
          mostrada: !!e.mostrada,
        };
      })
      .filter(Boolean) as any[];

    const lineaDeTiempo = [
      ...bitacoras.map((b) => ({
        fechaHora: b.fechaHora,
        tipo: 'ESTADO',
        titulo: `Cambio de estado: ${b.estadoAnterior} → ${b.estadoNuevo}`,
        actor: b.usuario ? `${b.usuario.nombre} (${b.usuario.rol})` : b.origen,
        detalle: b.nota,
      })),
      ...mensajes.map((m) => ({
        fechaHora: m.fechaHora,
        tipo: 'MENSAJE',
        titulo: TITULO_MENSAJE[m.interface] || m.interface,
        actor: m.direccion === 'ENTRANTE' ? 'Sistema externo' : 'Hospedaje',
        detalle: JSON.stringify(m.payload),
      })),
      ...externas.map((r) => ({
        fechaHora: r.primeraSincronizacion,
        tipo: 'RESERVACION',
        titulo: `Reservación ${r.folioReserva} de Gestión de Reservas asignada a esta habitación (${f10(r.fechaEntrada)} → ${f10(r.fechaSalida)})`,
        actor: 'Gestión de Reservas',
        detalle: `Estatus: ${r.estatus}${r.checkInEn ? ' · check-in registrado' : ''}${r.checkOutEn ? ' · check-out registrado' : ''}${r.vigente && r.enFuente && !r.checkOutEn ? '' : ' (ya no ocupa la habitación)'}${r.huesped ? ` · ${r.huesped}` : ''}`,
      })),
      ...reservaciones.map((r) => ({
        fechaHora: r.creadaEn,
        tipo: 'RESERVACION',
        titulo: `Reservación ${r.folioReserva} registrada (${f10(r.fechaEntrada)} → ${f10(r.fechaSalida)})`,
        actor: 'Gestión de Reservas',
        detalle: `Estado actual: ${r.estado}${r.huesped ? ` · ${r.huesped}` : ''}`,
      })),
      ...informes.map((i) => ({
        fechaHora: i.fechaHora,
        tipo: 'CONSULTA',
        titulo: `Informada como ${i.estatus} por la API 15${i.mostrada ? '' : ' (no incluida en la respuesta por los filtros)'}`,
        actor: i.ip ? `Consulta desde ${i.ip}` : 'Consulta a la API 15',
        detalle: `${i.motivoTexto}${i.folios.length ? ` · folios ${i.folios.join(', ')}` : ''} · consulta ${i.fechaEntrada ?? 'sin fecha'}${i.fechaSalida ? ` → ${i.fechaSalida}` : ''}`,
      })),
    ].sort((a, b) => +new Date(b.fechaHora) - +new Date(a.fechaHora));

    const ahora = actual.evaluadas[0];
    return {
      habitacion: { noHabitacion: hab.noHabitacion, tipo: hab.tipo, piso: hab.piso, estado: hab.estado },
      fecha: f10(dia),
      siSeConsultaraAhora: ahora ? { ...ahora, motivoTexto: TEXTO_MOTIVO[ahora.motivo] || ahora.motivo } : null,
      reservacionesQueCubren: reservaciones
        .filter((r) => r.fechaEntrada <= dia && r.fechaSalida > dia)
        .map((r) => ({ folioReserva: r.folioReserva, fechaEntrada: f10(r.fechaEntrada), fechaSalida: f10(r.fechaSalida), estado: r.estado, huesped: r.huesped })),
      reservasExternas: externas.filter((r) => r.fechaEntrada <= dia && r.fechaSalida > dia).map((r) => ({
        folioReserva: r.folioReserva,
        fechaEntrada: f10(r.fechaEntrada),
        fechaSalida: f10(r.fechaSalida),
        estatus: r.checkOutEn ? `${r.estatus} · CHECK-OUT` : r.checkInEn ? `${r.estatus} · CHECK-IN` : r.estatus,
        vigente: r.vigente && r.enFuente && !r.checkOutEn,
      })),
      informes,
      lineaDeTiempo,
    };
  }

  /** Bitácora de consultas a la API 15. */
  async consultas(filtros: { desde?: string; hasta?: string; limite?: number }) {
    const where: any = {};
    if (filtros.desde || filtros.hasta) {
      where.fechaHora = {};
      if (filtros.desde) where.fechaHora.gte = aFechaUTC(filtros.desde);
      if (filtros.hasta) where.fechaHora.lt = new Date(+aFechaUTC(filtros.hasta) + DIA_MS);
    }
    const filas = await this.prisma.consultaDisponibilidad.findMany({
      where,
      orderBy: { fechaHora: 'desc' },
      take: Math.min(Math.max(Number(filtros.limite) || 100, 1), 500),
    });
    return filas.map((c) => ({
      id: c.id,
      fechaHora: c.fechaHora,
      ip: c.ip,
      parametros: c.parametros,
      fechaEntrada: f10(c.fechaEntrada),
      fechaSalida: f10(c.fechaSalida),
      disponibles: c.disponibles,
      ocupadas: c.ocupadas,
      bloqueadas: c.bloqueadas,
      detalle: ((c.detalle as any[]) || []).map((e) => ({ ...e, motivoTexto: TEXTO_MOTIVO[e.motivo] || e.motivo })),
    }));
  }
}
