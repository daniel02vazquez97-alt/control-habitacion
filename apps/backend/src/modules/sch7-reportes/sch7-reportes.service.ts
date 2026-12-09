import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  EstadoExterno,
  TipoReporte,
  ReporteEstado,
  EstadoHabitacion,
  InterfaceIntegracion,
} from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { Sch8DocumentosService } from '../sch8-documentos/sch8-documentos.service';
import { EventoEstadoCambiado } from '../sch2-inventario/sch2-inventario.service';
import {
  EstadoHabitacionInterno,
  obtenerEstadoExterno,
} from '@control-habitacion/shared';

@Injectable()
export class Sch7ReportesService {
  private readonly logger = new Logger(Sch7ReportesService.name);

  constructor(
    private prisma: PrismaService,
    private documentosService: Sch8DocumentosService,
  ) {}

  async generarConsecutivoReporte(anio: number): Promise<{ noReporte: string; consecutivo: number }> {
    const ultimoReporte = await this.prisma.reporteEstado.findFirst({
      where: { anio },
      orderBy: { consecutivo: 'desc' },
    });

    const siguiente = (ultimoReporte?.consecutivo || 0) + 1;
    const padding = String(siguiente).padStart(5, '0');
    return {
      noReporte: `FR13-01-${anio}-${padding}`,
      consecutivo: siguiente,
    };
  }

  async registrarReporte(params: {
    habitacionId?: string | null;
    noHabitacion?: string | null;
    tipoHabitacion?: string | null;
    tipo: TipoReporte;
    estadoExterno: EstadoExterno;
    observaciones?: string | null;
    supervisorId: string;
  }): Promise<ReporteEstado> {
    const ahora = new Date();
    const anio = ahora.getFullYear();

    const { noReporte, consecutivo } = await this.generarConsecutivoReporte(anio);

    // El PDF del FR13-01 se arma al descargarlo (GET /reportes/:noReporte/pdf),
    // así no depende del disco del contenedor.
    const reporte = await this.prisma.reporteEstado.create({
      data: {
        noReporte,
        anio,
        consecutivo,
        habitacionId: params.habitacionId || null,
        tipo: params.tipo,
        estadoExterno: params.estadoExterno,
        observaciones: params.observaciones || null,
        supervisorId: params.supervisorId,
        fechaHora: ahora,
        pdfPath: null,
      },
      include: {
        habitacion: true,
        supervisor: { select: { id: true, nombre: true } },
      },
    });

    this.logger.log(`Reporte FR13-01 creado: ${noReporte} [Estado: ${params.estadoExterno}]`);
    return reporte;
  }

  @OnEvent('habitacion.estadoCambiado')
  async handleEstadoCambiado(evento: EventoEstadoCambiado) {
    const estadoExterno = obtenerEstadoExterno(
      evento.estadoNuevo as unknown as EstadoHabitacionInterno,
    ) as unknown as EstadoExterno;

    // Solo cambios que impactan a Reservaciones: DISPONIBLE, BLOQUEADA u OCUPADA
    const estadosNotificables: EstadoHabitacion[] = [
      EstadoHabitacion.VACANTE_INSPECCIONADA, // Pasa a DISPONIBLE
      EstadoHabitacion.BLOQUEADA,             // Pasa a BLOQUEADA
      EstadoHabitacion.OCUPADA,               // Pasa a OCUPADA
    ];

    if (!estadosNotificables.includes(evento.estadoNuevo)) {
      return;
    }

    let supervisorId = evento.usuarioId;
    if (!supervisorId) {
      const sup = await this.prisma.empleado.findFirst({
        where: { rol: 'SUPERVISOR', activo: true },
      });
      supervisorId = sup?.id || (await this.prisma.empleado.findFirst())?.id || '';
    }

    await this.registrarReporte({
      habitacionId: evento.habitacionId,
      noHabitacion: evento.noHabitacion,
      tipoHabitacion: evento.tipo,
      tipo: TipoReporte.CAMBIO,
      estadoExterno,
      observaciones: evento.nota || `Cambio de estado operativo a ${evento.estadoNuevo}`,
      supervisorId: supervisorId!,
    });
  }

  async consultarHistorialReportes(filtros?: {
    fechaInicio?: string;
    fechaFin?: string;
    estadoExterno?: EstadoExterno;
    tipo?: TipoReporte;
  }) {
    const where: any = {};

    if (filtros?.fechaInicio || filtros?.fechaFin) {
      where.fechaHora = {};
      if (filtros.fechaInicio) where.fechaHora.gte = new Date(filtros.fechaInicio);
      if (filtros.fechaFin) where.fechaHora.lte = new Date(filtros.fechaFin);
    }

    if (filtros?.estadoExterno) where.estadoExterno = filtros.estadoExterno;
    if (filtros?.tipo) where.tipo = filtros.tipo;

    return this.prisma.reporteEstado.findMany({
      where,
      orderBy: { fechaHora: 'desc' },
      include: {
        habitacion: true,
        supervisor: { select: { id: true, nombre: true } },
      },
    });
  }

  async obtenerResumenOcupacion() {
    const habitaciones = await this.prisma.habitacion.findMany();
    const total = habitaciones.length;

    let ocupadas = 0;
    let disponibles = 0;
    let bloqueadas = 0;
    const conteoInterno: Record<string, number> = {};

    habitaciones.forEach((h) => {
      conteoInterno[h.estado] = (conteoInterno[h.estado] || 0) + 1;
      const ext = obtenerEstadoExterno(h.estado as unknown as EstadoHabitacionInterno);
      if (ext === 'DISPONIBLE') disponibles++;
      else if (ext === 'BLOQUEADA') bloqueadas++;
      else ocupadas++;
    });

    const porcentajeOcupacion = total > 0 ? Number(((ocupadas / total) * 100).toFixed(1)) : 0;

    return {
      totalHabitaciones: total,
      ocupadas,
      disponibles,
      bloqueadas,
      porcentajeOcupacion,
      conteoPorEstadoInterno: conteoInterno,
    };
  }

  /** Arma el PDF del formato FR13-01 de un reporte ya registrado. */
  async obtenerPdf(noReporte: string): Promise<{ buffer: Buffer; nombreArchivo: string }> {
    const reporte = await this.prisma.reporteEstado.findUnique({
      where: { noReporte },
      include: { habitacion: true, supervisor: { select: { nombre: true } } },
    });
    if (!reporte) {
      throw new NotFoundException({
        codigo: 'REPORTE_NO_ENCONTRADO',
        mensaje: `No existe el reporte ${noReporte}.`,
      });
    }

    const zona = 'America/Hermosillo';
    const fecha = reporte.fechaHora.toLocaleDateString('es-MX', {
      timeZone: zona, day: '2-digit', month: '2-digit', year: 'numeric',
    });
    const hora = reporte.fechaHora.toLocaleTimeString('es-MX', {
      timeZone: zona, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });

    // Reporte inicial: la relación del anexo sale del mensaje HOSP_RES_1 guardado
    // al emitirlo, para mostrar el estado de ese momento y no el actual.
    let anexo: Array<{ noHabitacion: string; piso?: number | null; tipo: string; estado: string }> | undefined;
    if (reporte.tipo === TipoReporte.INICIAL) {
      const mensaje = await this.prisma.mensajeIntegracion.findFirst({
        where: {
          interface: InterfaceIntegracion.HOSP_RES_1,
          payload: { path: ['noReporte'], equals: reporte.noReporte },
        },
      });
      const lista = ((mensaje?.payload as any)?.habitaciones ?? []) as Array<{
        noHabitacion: string; tipo: string; estado: string;
      }>;
      const pisos = new Map(
        (await this.prisma.habitacion.findMany({ select: { noHabitacion: true, piso: true } }))
          .map((h) => [h.noHabitacion, h.piso]),
      );
      anexo = lista.map((h) => ({ ...h, piso: pisos.get(h.noHabitacion) ?? null }));
    }

    const buffer = await this.documentosService.generarPdfFR1301({
      noFolio: reporte.noReporte,
      fecha,
      hora,
      responsable: reporte.supervisor?.nombre || 'Supervisor de guardia',
      tipoReporte: reporte.tipo === TipoReporte.INICIAL ? 'INICIAL' : 'CAMBIO',
      noHabitacion: reporte.habitacion?.noHabitacion,
      piso: reporte.habitacion?.piso,
      tipoHabitacion: reporte.habitacion?.tipo,
      estado: reporte.estadoExterno,
      observaciones: reporte.observaciones,
      anexo,
    });
    return { buffer, nombreArchivo: `${reporte.noReporte}.pdf` };
  }
}
