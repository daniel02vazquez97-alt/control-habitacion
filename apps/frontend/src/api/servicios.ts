import { apiRequest } from './client';
import {
  EstadoHabitacionInterno,
  TipoLimpieza,
  RolEmpleado,
  RecHosp1CheckOutDto,
  RecHosp2CheckInDto,
} from '@control-habitacion/shared';

// ---------------------------------------------
// Autenticación
// ---------------------------------------------
export async function apiLogin(email: string, password: string) {
  return apiRequest('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

// ---------------------------------------------
// SCH-2: Inventario de Habitaciones
// ---------------------------------------------
export async function apiObtenerHabitaciones(piso?: number, estado?: string) {
  const params = new URLSearchParams();
  if (piso !== undefined) params.append('piso', String(piso));
  if (estado) params.append('estado', estado);
  const query = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`/habitaciones${query}`);
}

export async function apiObtenerDetalleHabitacion(id: string) {
  return apiRequest(`/habitaciones/${id}`);
}

export async function apiObtenerContadores() {
  return apiRequest('/habitaciones/contadores');
}

export async function apiCambiarEstado(
  id: string,
  nuevoEstado: EstadoHabitacionInterno,
  nota?: string,
) {
  return apiRequest(`/habitaciones/${id}/estado-interno`, {
    method: 'PATCH',
    body: JSON.stringify({ nuevoEstado, nota }),
  });
}

// ---------------------------------------------
// SCH-4: Gestión de Limpieza
// ---------------------------------------------
export async function apiCrearAsignacionLimpieza(dto: {
  habitacionId: string;
  camaristaId: string;
  auxiliarId: string;
  tipo?: TipoLimpieza;
  detallesCorreccion?: string;
}) {
  return apiRequest('/limpieza/asignaciones', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function apiObtenerMisTareas() {
  return apiRequest('/limpieza/mis-tareas');
}

export async function apiObtenerAsignacionesPendientes() {
  return apiRequest('/limpieza/pendientes');
}

export async function apiActualizarLimpiezaFisica(asignacionId: string, completada: boolean) {
  return apiRequest(`/limpieza/asignaciones/${asignacionId}/limpieza`, {
    method: 'PATCH',
    body: JSON.stringify({ completada }),
  });
}

export async function apiActualizarReposicionBlancos(asignacionId: string, completada: boolean) {
  return apiRequest(`/limpieza/asignaciones/${asignacionId}/reposicion`, {
    method: 'PATCH',
    body: JSON.stringify({ completada }),
  });
}

export async function apiReportarHabitacionLimpia(asignacionId: string) {
  return apiRequest(`/limpieza/asignaciones/${asignacionId}/reportar-limpia`, {
    method: 'POST',
  });
}

// ---------------------------------------------
// SCH-5: Personal de Housekeeping
// ---------------------------------------------
export async function apiObtenerPersonalActivoEnTurno() {
  return apiRequest('/personal/turno-activo');
}

export async function apiObtenerEmpleados(rol?: RolEmpleado) {
  const query = rol ? `?rol=${rol}` : '';
  return apiRequest(`/personal/empleados${query}`);
}

export async function apiCrearEmpleado(dto: any) {
  return apiRequest('/personal/empleados', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function apiObtenerTurnos() {
  return apiRequest('/personal/turnos');
}

export async function apiCrearTurno(dto: any) {
  return apiRequest('/personal/turnos', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

// ---------------------------------------------
// SCH-6: Inspección de Habitación
// ---------------------------------------------
export async function apiObtenerHabitacionesPorInspeccionar() {
  return apiRequest('/inspecciones/pendientes');
}

export async function apiObtenerHabitacionesBloqueadas() {
  return apiRequest('/inspecciones/bloqueadas');
}

export async function apiRegistrarInspeccion(dto: {
  habitacionId: string;
  puntos: Array<{ numero: number; descripcion: string; cumple: boolean; observacion?: string }>;
  hayDanio: boolean;
  descripcionDanio?: string;
}) {
  return apiRequest('/inspecciones', {
    method: 'POST',
    body: JSON.stringify(dto),
  });
}

export async function apiLiberarHabitacion(habitacionId: string, observaciones?: string) {
  return apiRequest(`/inspecciones/habitaciones/${habitacionId}/liberar`, {
    method: 'POST',
    body: JSON.stringify({ observaciones }),
  });
}

export async function apiConfirmarReparacion(reparacionId: string, observaciones?: string) {
  return apiRequest(`/inspecciones/reparaciones/${reparacionId}/confirmar`, {
    method: 'POST',
    body: JSON.stringify({ observaciones }),
  });
}

// ---------------------------------------------
// SCH-7 & SCH-8: Reportes y Documentos
// ---------------------------------------------
export async function apiObtenerOcupacion() {
  return apiRequest('/reportes/ocupacion');
}

export async function apiObtenerHistorialReportes(filtros?: any) {
  const params = new URLSearchParams(filtros || {});
  const query = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`/reportes/historial${query}`);
}

/** Descarga un PDF protegido con la sesión y lo guarda con el nombre indicado. */
async function descargarPdfAutenticado(ruta: string, nombreArchivo: string) {
  const baseUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1';
  const res = await fetch(`${baseUrl}${ruta}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` },
  });
  if (!res.ok) {
    let mensaje = res.status === 401
      ? 'Tu sesión expiró. Vuelve a iniciar sesión.'
      : 'No se pudo descargar el reporte.';
    try {
      mensaje = (await res.json()).mensaje || mensaje;
    } catch {
      /* respuesta sin JSON */
    }
    throw new Error(mensaje);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Descarga el formato FR13-01 de un reporte. */
export async function apiDescargarReportePdf(noReporte: string) {
  return descargarPdfAutenticado(`/reportes/${encodeURIComponent(noReporte)}/pdf`, `${noReporte}.pdf`);
}

// ---------------------------------------------
// SCH-1: Programación de Turno
// ---------------------------------------------
export async function apiDispararReporteInicialManual() {
  return apiRequest('/turno/disparar-reporte-inicial', {
    method: 'POST',
  });
}

/** Descarga el FR13-01 con anexo del reporte inicial indicado (o el más reciente). */
export async function apiDescargarReporteInicialPdf(noReporte?: string) {
  const query = noReporte ? `?noReporte=${encodeURIComponent(noReporte)}` : '';
  return descargarPdfAutenticado(
    `/turno/reporte-inicial/pdf${query}`,
    noReporte ? `${noReporte}.pdf` : 'FR13-01_ReporteInicial.pdf',
  );
}

// ---------------------------------------------
// SCH-3: Integraciones y Simulador Recepción
// ---------------------------------------------
export async function apiSimularCheckOutRecepcion(
  dto: RecHosp1CheckOutDto,
  apiKey: string = 'demo-recepcion-key',
) {
  return apiRequest('/integraciones/recepcion/check-out', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey },
    body: JSON.stringify(dto),
  });
}

export async function apiSimularCheckInRecepcion(
  dto: RecHosp2CheckInDto,
  apiKey: string = 'demo-recepcion-key',
) {
  return apiRequest('/integraciones/recepcion/check-in', {
    method: 'POST',
    headers: { 'X-API-Key': apiKey },
    body: JSON.stringify(dto),
  });
}

export async function apiObtenerMensajesIntegracion(direccion?: string, estado?: string) {
  const params = new URLSearchParams();
  if (direccion) params.append('direccion', direccion);
  if (estado) params.append('estado', estado);
  const query = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`/integraciones/mensajes${query}`);
}

export async function apiReintentarMensajeIntegracion(id: string) {
  return apiRequest(`/integraciones/mensajes/${id}/reintentar`, {
    method: 'POST',
  });
}

// ---------------------------------------------
// Simulación de sistemas externos (modo demo)
// Gestión de Reservas (RES) y Servicio de Recepción (CIO) llaman nuestras APIs con su X-API-Key.
// ---------------------------------------------
const CLAVE_DEMO_EXTERNOS = 'demo-recepcion-key';
const cabeceraExterno = { 'X-API-Key': CLAVE_DEMO_EXTERNOS };

export interface NuevaReservacion {
  folioReserva: string;
  noHabitacion: string;
  fechaEntrada: string;
  fechaSalida: string;
  huesped?: string;
  numeroPersonas?: number;
}

/** Reservas → Hospedaje: registra una reservación. */
export async function apiSimCrearReservacion(dto: NuevaReservacion) {
  return apiRequest('/reservaciones', { method: 'POST', headers: cabeceraExterno, body: JSON.stringify(dto) });
}

/** Reservas → Hospedaje: cancela una reservación confirmada. */
export async function apiSimCancelarReservacion(folio: string) {
  return apiRequest(`/reservaciones/${encodeURIComponent(folio)}/cancelar`, { method: 'PATCH', headers: cabeceraExterno });
}

/** Consulta las reservaciones que se cruzan con un rango de fechas. */
export async function apiSimListarReservaciones(desde?: string, hasta?: string) {
  const p = new URLSearchParams();
  if (desde) p.append('desde', desde);
  if (hasta) p.append('hasta', hasta);
  const q = p.toString() ? `?${p.toString()}` : '';
  return apiRequest(`/reservaciones${q}`, { headers: cabeceraExterno });
}

/** API 15 DispHabitaciones tal como la consulta Reservas o Recepción. */
export async function apiSimDisponibilidad(filtros: {
  fechaEntrada?: string;
  fechaSalida?: string;
  estatus?: string;
  tipo?: string;
}) {
  const p = new URLSearchParams();
  Object.entries(filtros).forEach(([k, v]) => v && p.append(k, v));
  const q = p.toString() ? `?${p.toString()}` : '';
  return apiRequest(`/habitaciones/disponibles${q}`, { headers: cabeceraExterno });
}

/** API 14 EdoHabitacion tal como la llama Recepción en el check-in o check-out. */
export async function apiSimEdoHabitacion(
  noHabitacion: string,
  dto: { tipoMovimiento: 'CHECKIN' | 'CHECKOUT'; folioReserva: string; fechaEntrada: string; fechaSalida: string },
) {
  return apiRequest(`/habitaciones/${encodeURIComponent(noHabitacion)}/estado`, {
    method: 'PATCH',
    headers: cabeceraExterno,
    body: JSON.stringify(dto),
  });
}

/** Reservaciones reales publicadas por la API de Gestión de Reservas (leídas a través de nuestro backend). */
export async function apiReservasExternas() {
  return apiRequest('/reservaciones/externas', { headers: cabeceraExterno });
}

// ---------------------------------------------
// SCH-10: Trazabilidad (gerente y supervisor)
// ---------------------------------------------
export async function apiTrazabilidadHabitacion(noHabitacion: string, fecha?: string) {
  const q = fecha ? `?fecha=${fecha}` : '';
  return apiRequest(`/trazabilidad/habitaciones/${encodeURIComponent(noHabitacion)}${q}`);
}

/** Periodo del reporte de movimientos: fechas AAAA-MM-DD y horas HH:MM (Hermosillo). */
export interface PeriodoMovimientos {
  desde: string;
  hasta: string;
  horaDesde: string;
  horaHasta: string;
}
const queryMovimientos = (p: PeriodoMovimientos) =>
  `desde=${p.desde}&hasta=${p.hasta}&horaDesde=${encodeURIComponent(p.horaDesde)}&horaHasta=${encodeURIComponent(p.horaHasta)}`;

/** Reporte de movimientos del sistema (todo lo que se hizo en un periodo). */
export async function apiTrazabilidadMovimientos(p: PeriodoMovimientos) {
  return apiRequest(`/trazabilidad/movimientos?${queryMovimientos(p)}`);
}

/** Descarga el reporte de movimientos en PDF; con soloResumen, únicamente el resumen escrito. */
export async function apiDescargarMovimientosPdf(p: PeriodoMovimientos, soloResumen = false) {
  const diaCompleto = p.horaDesde === '00:00' && p.horaHasta === '23:59';
  return descargarPdfAutenticado(
    `/trazabilidad/movimientos/pdf?${queryMovimientos(p)}${soloResumen ? '&soloResumen=true' : ''}`,
    `${soloResumen ? 'ResumenMovimientos' : 'Movimientos'}_${p.desde}${p.hasta !== p.desde ? `_a_${p.hasta}` : ''}${
      diaCompleto ? '' : `_${p.horaDesde.replace(':', '')}-${p.horaHasta.replace(':', '')}`
    }.pdf`,
  );
}

export async function apiTrazabilidadConsultas(filtros: { desde?: string; hasta?: string; limite?: number }) {
  const p = new URLSearchParams();
  Object.entries(filtros).forEach(([k, v]) => v !== undefined && v !== '' && p.append(k, String(v)));
  const q = p.toString() ? `?${p.toString()}` : '';
  return apiRequest(`/trazabilidad/consultas${q}`);
}
