import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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

/** Categorías del reporte de movimientos, en el orden en que se presentan. */
export const CATEGORIAS_MOVIMIENTO: Record<string, string> = {
  ESTADO: 'Cambios de estado',
  LIMPIEZA: 'Limpiezas',
  INSPECCION: 'Inspecciones (IT13-01)',
  REPARACION: 'Reparaciones',
  REPORTE: 'Reportes FR13-01',
  RESERVACION: 'Reservaciones y cancelaciones',
  RECEPCION: 'Check-in y check-out',
  CONSULTA: 'Consultas de disponibilidad (API 15)',
  INTEGRACION: 'Integración con otros equipos',
};

export interface Movimiento {
  fechaHora: Date;
  categoria: keyof typeof CATEGORIAS_MOVIMIENTO;
  habitacion: string | null;
  accion: string;
  detalle: string;
  responsable: string;
}

const ZONA = 'America/Hermosillo'; // UTC-7 todo el año
const LIMITE_POR_FUENTE = 5000;
const ESTADO_TEXTO: Record<string, string> = {
  VACANTE_SUCIA: 'Vacante sucia',
  VACANTE_LIMPIA: 'Vacante limpia',
  VACANTE_INSPECCIONADA: 'Inspeccionada',
  OCUPADA: 'Ocupada',
  BLOQUEADA: 'Bloqueada',
};
const ORIGEN_TEXTO: Record<string, string> = {
  USUARIO: 'Usuario del sistema',
  RECEPCION: 'Recepción (API 14)',
  SISTEMA: 'Sistema',
};
const conteo = (d: number, o: number, b: number) => `${d} disponibles, ${o} ocupadas, ${b} bloqueadas`;
const persona = (e?: { nombre: string; rol?: string } | null) => (e ? (e.rol ? `${e.nombre} (${e.rol})` : e.nombre) : null);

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

  /**
   * Reporte de movimientos: todo lo que se hizo en el sistema en un periodo, en orden cronológico.
   * Fechas y horas en hora de Hermosillo. Sin fechas, el día de hoy; sin horas, el día completo.
   * El periodo va de (desde, horaDesde) a (hasta, horaHasta), incluido el minuto final.
   */
  async movimientos(f: { desde?: string; hasta?: string; horaDesde?: string; horaHasta?: string }) {
    const esFecha = (x?: string) => !!x && /^\d{4}-\d{2}-\d{2}$/.test(x);
    const esHora = (x?: string) => !!x && /^([01]\d|2[0-3]):[0-5]\d$/.test(x);
    if ((f.desde && !esFecha(f.desde)) || (f.hasta && !esFecha(f.hasta))) {
      throw new BadRequestException({ codigo: 'FECHA_INVALIDA', mensaje: 'Las fechas deben tener el formato AAAA-MM-DD.' });
    }
    if ((f.horaDesde && !esHora(f.horaDesde)) || (f.horaHasta && !esHora(f.horaHasta))) {
      throw new BadRequestException({ codigo: 'HORA_INVALIDA', mensaje: 'Las horas deben tener el formato HH:MM (00:00 a 23:59).' });
    }
    const horaDesde = f.horaDesde || '00:00';
    const horaHasta = f.horaHasta || '23:59';
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
    const desde = f.desde || f.hasta || hoy;
    const hasta = f.hasta || desde;
    const rango = {
      gte: new Date(`${desde}T${horaDesde}:00-07:00`),
      lt: new Date(+new Date(`${hasta}T${horaHasta}:00-07:00`) + 60_000),
    };
    if (rango.lt <= rango.gte) {
      throw new BadRequestException({ codigo: 'RANGO_INVALIDO', mensaje: 'El final del periodo no puede ser anterior al inicio.' });
    }
    const take = LIMITE_POR_FUENTE;
    const hab = { select: { noHabitacion: true } };
    const emp = { select: { nombre: true, rol: true } };

    const [
      bitacoras, asignadas, terminadas, inspecciones, repRegistradas, repConfirmadas,
      reportes, registros, consultas, mensajes,
    ] = await Promise.all([
      this.prisma.bitacoraEstado.findMany({ where: { fechaHora: rango }, include: { habitacion: hab, usuario: emp }, take }),
      this.prisma.asignacionLimpieza.findMany({ where: { creadaEn: rango }, include: { habitacion: hab, camarista: emp, auxiliar: emp }, take }),
      this.prisma.asignacionLimpieza.findMany({ where: { terminadaEn: rango }, include: { habitacion: hab, camarista: emp }, take }),
      this.prisma.inspeccion.findMany({ where: { fechaHora: rango }, include: { habitacion: hab, supervisor: emp }, take }),
      this.prisma.reparacion.findMany({ where: { creadaEn: rango }, include: { habitacion: hab }, take }),
      this.prisma.reparacion.findMany({ where: { confirmadaEn: rango }, include: { habitacion: hab, confirmadaPorEmpleado: emp }, take }),
      this.prisma.reporteEstado.findMany({ where: { fechaHora: rango }, include: { habitacion: hab, supervisor: emp }, take }),
      this.prisma.registroDisponibilidad.findMany({ where: { fechaHora: rango }, take }),
      this.prisma.consultaDisponibilidad.findMany({ where: { fechaHora: rango }, take }),
      // Check-in/out y reservaciones ya salen de RegistroDisponibilidad: aquí solo lo que no queda en otra tabla.
      this.prisma.mensajeIntegracion.findMany({
        where: { fechaHora: rango, interface: { in: ['HOSP_RES_1', 'HOSP_RES_2', 'RES_HOSP_1'] } },
        take,
      }),
    ]);

    const m: Movimiento[] = [];

    for (const b of bitacoras) {
      m.push({
        fechaHora: b.fechaHora,
        categoria: 'ESTADO',
        habitacion: b.habitacion.noHabitacion,
        accion: `Cambio de estado: ${ESTADO_TEXTO[b.estadoAnterior]} → ${ESTADO_TEXTO[b.estadoNuevo]}`,
        detalle: b.nota || '',
        responsable: persona(b.usuario) || ORIGEN_TEXTO[b.origen] || b.origen,
      });
    }
    for (const a of asignadas) {
      const correccion = a.tipo === 'CORRECCION';
      m.push({
        fechaHora: a.creadaEn,
        categoria: 'LIMPIEZA',
        habitacion: a.habitacion.noHabitacion,
        accion: correccion ? 'Limpieza de corrección asignada' : 'Limpieza asignada',
        detalle: `Camarista: ${a.camarista.nombre} · Auxiliar: ${a.auxiliar.nombre}${a.detallesCorreccion ? ` · Corregir: ${a.detallesCorreccion}` : ''}`,
        responsable: correccion ? 'Sistema (inspección no conforme)' : 'Supervisor de Housekeeping',
      });
    }
    for (const a of terminadas) {
      m.push({
        fechaHora: a.terminadaEn!,
        categoria: 'LIMPIEZA',
        habitacion: a.habitacion.noHabitacion,
        accion: 'Limpieza terminada; habitación reportada limpia',
        detalle: a.tipo === 'CORRECCION' ? 'Corrección de detalles' : 'Limpieza de salida y reposición de blancos',
        responsable: persona(a.camarista) || '',
      });
    }
    for (const i of inspecciones) {
      const puntos = (Array.isArray(i.puntos) ? i.puntos : []) as any[];
      const fallas = puntos.filter((p) => !p.cumple);
      const resultado = i.resultado === 'APROBADA' ? 'Aprobada' : i.resultado === 'DANIO' ? 'Daño detectado' : 'No cumple';
      m.push({
        fechaHora: i.fechaHora,
        categoria: 'INSPECCION',
        habitacion: i.habitacion.noHabitacion,
        accion: `Inspección IT13-01: ${resultado}`,
        detalle: [
          `${puntos.length - fallas.length} de ${puntos.length} puntos conformes`,
          ...fallas.map((p) => `punto ${p.numero}${p.observacion ? `: ${p.observacion}` : ''}`),
          i.hayDanio ? `daño: ${i.descripcionDanio || 'sin descripción'}` : '',
        ].filter(Boolean).join(' · '),
        responsable: persona(i.supervisor) || '',
      });
    }
    for (const r of repRegistradas) {
      m.push({
        fechaHora: r.creadaEn,
        categoria: 'REPARACION',
        habitacion: r.habitacion.noHabitacion,
        accion: 'Reparación registrada; habitación bloqueada',
        detalle: r.descripcion,
        responsable: 'Sistema (inspección con daño)',
      });
    }
    for (const r of repConfirmadas) {
      m.push({
        fechaHora: r.confirmadaEn!,
        categoria: 'REPARACION',
        habitacion: r.habitacion.noHabitacion,
        accion: 'Reparación confirmada; regresa a vacante sucia',
        detalle: r.descripcion,
        responsable: persona(r.confirmadaPorEmpleado) || 'Supervisor de Housekeeping',
      });
    }
    for (const r of reportes) {
      const inicial = r.tipo === 'INICIAL';
      m.push({
        fechaHora: r.fechaHora,
        categoria: 'REPORTE',
        habitacion: r.habitacion?.noHabitacion ?? (inicial ? 'Todas' : null),
        accion: `Reporte ${r.noReporte} emitido (${inicial ? 'inicial del turno' : 'cambio de estado'})`,
        detalle: `${inicial ? '' : `Estado comunicado: ${r.estadoExterno}. `}${r.observaciones || ''}`.trim(),
        responsable: persona(r.supervisor) || '',
      });
    }
    for (const r of registros) {
      const esRecepcion = r.evento === 'CHECKIN' || r.evento === 'CHECKOUT';
      const accion = {
        RESERVACION: `Reservación ${r.folioReserva ?? ''} registrada`,
        CANCELACION: `Reservación ${r.folioReserva ?? ''} cancelada o retirada`,
        CHECKIN: `Check-in${r.folioReserva ? ` (folio ${r.folioReserva})` : ''}`,
        CHECKOUT: `Check-out${r.folioReserva ? ` (folio ${r.folioReserva})` : ''}`,
      }[r.evento] || r.evento;
      m.push({
        fechaHora: r.fechaHora,
        categoria: esRecepcion ? 'RECEPCION' : 'RESERVACION',
        habitacion: r.noHabitacion,
        accion: accion.replace(/\s+/g, ' ').trim(),
        detalle: `Del ${f10(r.fechaEntrada)} al ${f10(r.fechaSalida)} · habitación ${r.estadoHabitacion.toLowerCase()} · después: ${conteo(r.disponibles, r.ocupadas, r.bloqueadas)} de ${r.total}`,
        responsable: r.origen,
      });
    }
    for (const c of consultas) {
      const p = (c.parametros || {}) as any;
      const filtros = [
        p.estatus && `estatus ${p.estatus}`,
        p.tipo && `tipo ${p.tipo}`,
        p.noHabitacion && `habitación ${p.noHabitacion}`,
      ].filter(Boolean);
      m.push({
        fechaHora: c.fechaHora,
        categoria: 'CONSULTA',
        habitacion: p.noHabitacion || null,
        accion: 'Consulta de disponibilidad (API 15)',
        detalle: `${c.fechaEntrada ? `Fechas ${f10(c.fechaEntrada)} → ${f10(c.fechaSalida)}` : 'Sin fechas (estado actual)'}${filtros.length ? ` · ${filtros.join(', ')}` : ''} · respuesta: ${conteo(c.disponibles, c.ocupadas, c.bloqueadas)}`,
        responsable: c.ip ? `Equipo externo (IP ${c.ip})` : 'Equipo externo',
      });
    }
    for (const x of mensajes) {
      const p = (x.payload || {}) as any;
      if (x.interface === 'RES_HOSP_1') {
        // Las reservaciones del simulador ya aparecen como RESERVACION; aquí solo las sincronizaciones.
        if (p.tipo !== 'SINCRONIZACION_RESERVAS') continue;
        const largo = (v: any) => (Array.isArray(v) ? v.length : 0);
        m.push({
          fechaHora: x.fechaHora,
          categoria: 'INTEGRACION',
          habitacion: null,
          accion: 'Sincronización con Gestión de Reservas',
          detalle: `${largo(p.nuevas)} nuevas, ${largo(p.actualizadas)} actualizadas, ${largo(p.retiradas)} retiradas${largo(p.habitacionesAsignadas) ? ` · asignadas: ${p.habitacionesAsignadas.join(', ')}` : ''}`,
          responsable: 'Sistema',
        });
        continue;
      }
      m.push({
        fechaHora: x.fechaHora,
        categoria: 'INTEGRACION',
        habitacion: p.noHabitacion || (x.interface === 'HOSP_RES_1' ? 'Todas' : null),
        accion: x.interface === 'HOSP_RES_1'
          ? 'Reporte inicial para Reservaciones (HOSP_RES_1)'
          : 'Cambio de estado para Reservaciones (HOSP_RES_2)',
        detalle: `Estado del mensaje: ${x.estado}${p.noReporte ? ` · ${p.noReporte}` : ''}${x.ultimoError ? ` · error: ${x.ultimoError}` : ''}`,
        responsable: 'Sistema',
      });
    }

    m.sort((a, b) => +a.fechaHora - +b.fechaHora);
    const resumen = Object.entries(CATEGORIAS_MOVIMIENTO).map(([categoria, nombre]) => ({
      categoria,
      nombre,
      cantidad: m.filter((x) => x.categoria === categoria).length,
    }));
    const truncado = [bitacoras, asignadas, terminadas, inspecciones, repRegistradas, repConfirmadas, reportes, registros, consultas, mensajes]
      .some((l) => l.length >= LIMITE_POR_FUENTE);

    return { desde, hasta, horaDesde, horaHasta, generadoEn: new Date(), total: m.length, truncado, resumen, movimientos: m };
  }
}
