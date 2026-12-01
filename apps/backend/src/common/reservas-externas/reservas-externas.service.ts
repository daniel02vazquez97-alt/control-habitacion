import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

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
  consultadoEn: string | null;
  error?: string;
  reservaciones: ReservaExterna[];
}

const URL_POR_DEFECTO = 'https://reservas-smr.kodicx.dev/api/reservaciones';
const CACHE_MS = 60_000;
const TIMEOUT_MS = 6_000;
/** Estatus que ya no ocupan habitación. */
const NO_VIGENTES = /CANCEL|NO_SHOW|NOSHOW|RECHAZ|EXPIR/i;

const soloFecha = (v: unknown) => (typeof v === 'string' ? v.slice(0, 10) : '');

@Injectable()
export class ReservasExternasService {
  private readonly logger = new Logger(ReservasExternasService.name);
  private cache: ConsultaReservasExternas | null = null;
  private cacheHasta = 0;

  constructor(private config: ConfigService) {}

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
      this.cache = { fuente: this.url, disponible: true, consultadoEn: new Date().toISOString(), reservaciones };
      this.cacheHasta = Date.now() + CACHE_MS;
      return this.cache;
    } catch (e: any) {
      const error = e?.name === 'AbortError' ? 'Tiempo de espera agotado' : e?.message || 'Error desconocido';
      this.logger.warn(`No se pudo consultar la API de Gestión de Reservas (${this.url}): ${error}`);
      this.cacheHasta = Date.now() + 15_000; // reintentar en 15 s
      const previo = this.cache?.reservaciones ?? [];
      this.cache = { fuente: this.url, disponible: false, consultadoEn: this.cache?.consultadoEn ?? null, error, reservaciones: previo };
      return this.cache;
    } finally {
      clearTimeout(t);
    }
  }

  /**
   * Para cada tipo de habitación, el máximo de reservaciones vigentes que coinciden en una misma noche
   * dentro de [entrada, salida). Ese número de habitaciones del tipo queda apartado.
   */
  async demandaPorTipo(entrada: string, salida: string): Promise<{ consulta: ConsultaReservasExternas; demanda: Record<string, number>; folios: Record<string, string[]> }> {
    const consulta = await this.consultar();
    const vigentes = consulta.reservaciones.filter((r) => r.vigente && r.fechaEntrada < salida && r.fechaSalida > entrada);
    const demanda: Record<string, number> = {};
    const folios: Record<string, string[]> = {};
    const noches: string[] = [];
    for (let d = new Date(`${entrada}T00:00:00Z`); d.toISOString().slice(0, 10) < salida; d.setUTCDate(d.getUTCDate() + 1)) {
      noches.push(d.toISOString().slice(0, 10));
      if (noches.length > 400) break;
    }
    for (const noche of noches) {
      const porTipo: Record<string, number> = {};
      for (const r of vigentes) {
        if (r.fechaEntrada <= noche && noche < r.fechaSalida) porTipo[r.tipoHabitacion] = (porTipo[r.tipoHabitacion] || 0) + 1;
      }
      for (const [tipo, n] of Object.entries(porTipo)) demanda[tipo] = Math.max(demanda[tipo] || 0, n);
    }
    for (const r of vigentes) (folios[r.tipoHabitacion] ||= []).push(r.folioReserva);
    return { consulta, demanda, folios };
  }
}
