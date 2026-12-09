import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  Play,
  Search,
  XCircle,
} from 'lucide-react';
import {
  apiObtenerHabitaciones,
  apiSimCancelarReservacion,
  apiSimCrearReservacion,
  apiSimDisponibilidad,
  apiSimEdoHabitacion,
  apiSimListarReservaciones,
  apiReservasExternas,
} from '../api/servicios';
import { BadgeEstado } from '../components/common/BadgeEstado';

/** Fecha local AAAA-MM-DD desplazada n días. */
const dia = (n = 0, base?: string) => {
  const d = base ? new Date(`${base}T12:00:00`) : new Date();
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const DIAS_CALENDARIO = 14;
const corto = (f: string) => {
  const d = new Date(`${f}T12:00:00`);
  return { dia: d.getDate(), sem: d.toLocaleDateString('es-MX', { weekday: 'short' }).slice(0, 2) };
};

const PASOS = [
  { n: 1, quien: 'Reservas', texto: 'Consulta disponibilidad por fechas (API 15)' },
  { n: 2, quien: 'Reservas', texto: 'Registra la reservación con habitación y fechas' },
  { n: 3, quien: 'Recepción', texto: 'Check-in con el folio (API 14): habitación ocupada' },
  { n: 4, quien: 'Recepción', texto: 'Check-out con el folio (API 14): vacante sucia' },
  { n: 5, quien: 'Hospedaje', texto: 'Limpieza e inspección: vuelve a estar disponible' },
];

const ETIQUETA_ESTATUS: Record<string, string> = {
  DISPONIBLE: 'disponibles',
  OCUPADA: 'ocupadas',
  BLOQUEADA: 'bloqueadas',
};

export const ReservacionesPanel: React.FC = () => {
  const qc = useQueryClient();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const avisar = (ok: boolean, texto: string) => {
    setAviso({ ok, texto });
    setTimeout(() => setAviso(null), 8000);
  };
  const refrescar = () => {
    ['reservacionesSim', 'disponibilidadSim', 'habitaciones', 'contadores', 'habitacionesSucias'].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }),
    );
  };

  // ---------------- 1 y 2. Simulador de Gestión de Reservas
  const [entrada, setEntrada] = useState(dia(1));
  const [salida, setSalida] = useState(dia(3));
  const [tipo, setTipo] = useState('');
  const [estatus, setEstatus] = useState('DISPONIBLE');
  const [busqueda, setBusqueda] = useState<{ fechaEntrada: string; fechaSalida: string; tipo: string; estatus: string } | null>(null);
  const [habitacionElegida, setHabitacionElegida] = useState('');
  const [huesped, setHuesped] = useState('Huésped de prueba');
  const [personas, setPersonas] = useState(2);

  const { data: disponibilidad, isFetching: buscando, error: errorBusqueda } = useQuery({
    queryKey: ['disponibilidadSim', busqueda],
    queryFn: () => apiSimDisponibilidad(busqueda!),
    enabled: !!busqueda,
  });

  const crear = useMutation({
    mutationFn: () =>
      apiSimCrearReservacion({
        folioReserva: `RES-SIM-${Date.now().toString().slice(-8)}`,
        noHabitacion: habitacionElegida,
        fechaEntrada: busqueda!.fechaEntrada,
        fechaSalida: busqueda!.fechaSalida,
        huesped: huesped || undefined,
        numeroPersonas: personas || undefined,
      }),
    onSuccess: (r: any) => {
      avisar(true, `Reservación ${r.folioReserva} registrada: habitación ${r.noHabitacion} del ${r.fechaEntrada} al ${r.fechaSalida}.`);
      setHabitacionElegida('');
      refrescar();
    },
    onError: (e: any) => avisar(false, `Reservas no pudo registrar la reservación: ${e.message}`),
  });

  // ---------------- Calendario
  const [inicio, setInicio] = useState(dia(0));
  const fin = dia(DIAS_CALENDARIO, inicio);
  const dias = useMemo(() => Array.from({ length: DIAS_CALENDARIO }, (_, i) => dia(i, inicio)), [inicio]);
  const { data: habitaciones = [] } = useQuery({ queryKey: ['habitaciones'], queryFn: () => apiObtenerHabitaciones() });
  const { data: reservaciones = [], isLoading: cargandoRes, error: errorRes } = useQuery({
    queryKey: ['reservacionesSim', inicio],
    queryFn: () => apiSimListarReservaciones(dia(-30, inicio), fin),
    refetchInterval: 10000,
  });
  const vigentes = (reservaciones as any[]).filter((r) => r.estado === 'CONFIRMADA' || r.estado === 'EN_CURSO');

  // Reservaciones reales de Gestión de Reservas, con la habitación que Hospedaje les asignó
  const { data: externas, isLoading: cargandoExt } = useQuery({
    queryKey: ['reservasExternas'],
    queryFn: apiReservasExternas,
    refetchInterval: 60000,
  });
  const externasLista: any[] = (externas as any)?.reservaciones ?? [];
  const externasVigentes = externasLista.filter((r) => r.vigente);
  const reservaDelDia = (no: string, d: string) =>
    vigentes.find((r) => r.noHabitacion === no && r.fechaEntrada <= d && d < r.fechaSalida) ||
    externasVigentes.find((r) => r.noHabitacion === no && r.fechaEntrada <= d && d < r.fechaSalida);

  // ---------------- 3 y 4. Simulador de Recepción y cancelación
  const recepcion = useMutation({
    mutationFn: ({ r, mov }: { r: any; mov: 'CHECKIN' | 'CHECKOUT' }) =>
      apiSimEdoHabitacion(r.noHabitacion, {
        tipoMovimiento: mov,
        folioReserva: r.folioReserva,
        fechaEntrada: r.fechaEntrada,
        fechaSalida: r.fechaSalida,
      }),
    onSuccess: (x: any) => {
      avisar(
        true,
        x.aviso
          ? `Recepción envió ${x.tipoMovimiento} de la habitación ${x.noHabitacion}. ${x.aviso}`
          : `Recepción envió ${x.tipoMovimiento} de la habitación ${x.noHabitacion}: ${x.estadoAnterior} → ${x.estadoNuevo}.`,
      );
      refrescar();
    },
    onError: (e: any, v) =>
      avisar(
        false,
        v.mov === 'CHECKIN'
          ? `Check-in rechazado: ${e.message} La habitación debe estar inspeccionada (disponible); termina su limpieza e inspección en el panel de Supervisor.`
          : `Check-out rechazado: ${e.message}`,
      ),
  });
  const cancelar = useMutation({
    mutationFn: (folio: string) => apiSimCancelarReservacion(folio),
    onSuccess: (r: any) => {
      avisar(true, `Reservación ${r.folioReserva} cancelada; la habitación ${r.noHabitacion} queda libre en esas fechas.`);
      refrescar();
    },
    onError: (e: any) => avisar(false, `No se pudo cancelar: ${e.message}`),
  });

  const [soloVigentes, setSoloVigentes] = useState(true);
  const listado = (soloVigentes ? vigentes : (reservaciones as any[])).slice().sort((a, b) => (a.fechaEntrada < b.fechaEntrada ? -1 : 1));
  const estadoHab = (no: string) => (habitaciones as any[]).find((h) => h.noHabitacion === no)?.estado;

  const etiquetaEstado: Record<string, string> = {
    CONFIRMADA: 'bg-violet-100 text-violet-800 border-violet-200',
    EN_CURSO: 'bg-purple-600 text-white border-purple-700',
    FINALIZADA: 'bg-slate-100 text-slate-600 border-slate-200',
    CANCELADA: 'bg-red-50 text-red-700 border-red-200',
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight">Reservaciones</h2>
        <p className="text-sm text-slate-500">
          Simulación de Gestión de Reservas y Servicio de Recepción para ver el flujo completo de una habitación rentada.
          Las llamadas usan las mismas APIs y la misma X-API-Key que usarán esos equipos.
        </p>
      </div>

      {/* Flujo */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
        {PASOS.map((p) => (
          <div key={p.n} className="bg-white border border-slate-200 rounded-xl p-3 text-xs">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-blue-700 text-white font-bold text-[10px] mr-1.5">
              {p.n}
            </span>
            <span className="font-bold text-slate-800">{p.quien}</span>
            <p className="text-slate-500 mt-1">{p.texto}</p>
          </div>
        ))}
      </div>

      {aviso && (
        <div
          className={`p-4 rounded-xl border text-sm font-semibold flex items-start gap-2 ${
            aviso.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {aviso.ok ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          {aviso.texto}
        </div>
      )}

      {/* Simulador de Reservas */}
      <div className="bg-gradient-to-br from-slate-900 to-violet-950 text-white rounded-2xl p-6 shadow-xl space-y-5">
        <div className="flex items-center gap-2.5 border-b border-violet-900/60 pb-3">
          <Play className="w-6 h-6 text-violet-300" />
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-violet-300">Herramienta de demostración</span>
            <h3 className="text-lg font-bold">Simulador del sistema de Gestión de Reservas</h3>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setHabitacionElegida('');
            setBusqueda({ fechaEntrada: entrada, fechaSalida: salida, tipo, estatus });
          }}
          className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end"
        >
          <label className="text-[11px] font-semibold text-slate-300">
            Entrada
            <input type="date" required value={entrada} onChange={(e) => setEntrada(e.target.value)}
              className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs" />
          </label>
          <label className="text-[11px] font-semibold text-slate-300">
            Salida
            <input type="date" required min={dia(1, entrada)} value={salida} onChange={(e) => setSalida(e.target.value)}
              className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs" />
          </label>
          <label className="text-[11px] font-semibold text-slate-300">
            Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value)}
              className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs">
              <option value="">Todos</option>
              <option value="SENCILLA">Sencilla</option>
              <option value="DOBLE">Doble</option>
              <option value="SUITE">Suite</option>
            </select>
          </label>
          <label className="text-[11px] font-semibold text-slate-300">
            Estatus
            <select value={estatus} onChange={(e) => setEstatus(e.target.value)}
              className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs">
              <option value="DISPONIBLE">Disponibles</option>
              <option value="OCUPADA">Ocupadas</option>
              <option value="BLOQUEADA">Bloqueadas</option>
              <option value="">Todas</option>
            </select>
          </label>
          <button type="submit" disabled={salida <= entrada}
            className="py-2.5 bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold rounded-lg transition flex items-center justify-center gap-1.5 disabled:opacity-50">
            <Search className="w-4 h-4" />
            1. Consultar habitaciones (API 15)
          </button>
        </form>

        {busqueda && (
          <div className="bg-white/5 p-4 rounded-xl border border-white/10 space-y-3">
            <p className="text-[11px] font-mono text-violet-200 break-all">
              GET /habitaciones/disponibles?fechaEntrada={busqueda.fechaEntrada}&fechaSalida={busqueda.fechaSalida}
              {busqueda.tipo && `&tipo=${busqueda.tipo}`}
              {busqueda.estatus && `&estatus=${busqueda.estatus}`}
            </p>
            {buscando ? (
              <p className="text-xs text-slate-300">Consultando…</p>
            ) : errorBusqueda ? (
              <p className="text-xs text-red-300">Error: {(errorBusqueda as Error).message}</p>
            ) : (disponibilidad?.habitaciones ?? []).length === 0 ? (
              <p className="text-xs text-amber-300">
                No hay habitaciones {ETIQUETA_ESTATUS[busqueda.estatus] ?? ''} para esas fechas.
              </p>
            ) : (
              <>
                <p className="text-xs text-slate-300">
                  {disponibilidad.habitaciones.length} habitaciones {ETIQUETA_ESTATUS[busqueda.estatus] ?? 'en total'}
                  {!busqueda.estatus &&
                    ` (${(['DISPONIBLE', 'OCUPADA', 'BLOQUEADA'] as const)
                      .map((e) => `${disponibilidad.habitaciones.filter((h: any) => h.estatus === e).length} ${ETIQUETA_ESTATUS[e]}`)
                      .join(', ')})`}
                  . Solo las disponibles se pueden reservar.
                </p>
                <div className="flex flex-wrap gap-2">
                  {disponibilidad.habitaciones.map((h: any) =>
                    h.estatus === 'DISPONIBLE' ? (
                      <button key={h.noHabitacion} type="button" onClick={() => setHabitacionElegida(h.noHabitacion)}
                        className={`px-3 py-2 rounded-lg border text-xs font-bold transition ${
                          habitacionElegida === h.noHabitacion
                            ? 'bg-violet-500 border-violet-300 text-white'
                            : 'bg-slate-800 border-emerald-700 text-slate-200 hover:border-violet-400'
                        }`}>
                        {h.noHabitacion}
                        <span className="block text-[10px] font-normal text-slate-300">
                          {h.tipoHabitacion} · {h.capacidadPersonas} pers.
                        </span>
                        <span className="block text-[10px] font-semibold text-emerald-300">Disponible</span>
                      </button>
                    ) : (
                      <div key={h.noHabitacion}
                        title={[h.motivo, ...(h.folios ?? [])].filter(Boolean).join(' · ')}
                        className={`px-3 py-2 rounded-lg border text-xs font-bold cursor-not-allowed bg-slate-900 ${
                          h.estatus === 'BLOQUEADA' ? 'border-red-700 text-red-200' : 'border-amber-700 text-amber-200'
                        }`}>
                        {h.noHabitacion}
                        <span className="block text-[10px] font-normal text-slate-300">
                          {h.tipoHabitacion} · {h.capacidadPersonas} pers.
                        </span>
                        <span className="block text-[10px] font-semibold">
                          {h.estatus === 'BLOQUEADA' ? 'Bloqueada' : 'Ocupada'}
                          {h.folios?.length ? ` · ${h.folios.join(', ')}` : ''}
                        </span>
                      </div>
                    ),
                  )}
                </div>
                {habitacionElegida && (
                  <form onSubmit={(e) => { e.preventDefault(); crear.mutate(); }}
                    className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end pt-2 border-t border-white/10">
                    <label className="text-[11px] font-semibold text-slate-300 md:col-span-2">
                      Huésped
                      <input value={huesped} onChange={(e) => setHuesped(e.target.value)}
                        className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs" />
                    </label>
                    <label className="text-[11px] font-semibold text-slate-300">
                      Personas
                      <input type="number" min={1} max={20} value={personas} onChange={(e) => setPersonas(Number(e.target.value))}
                        className="mt-1 w-full p-2 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs" />
                    </label>
                    <button type="submit" disabled={crear.isPending}
                      className="py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition disabled:opacity-50">
                      {crear.isPending ? 'Enviando…' : `2. Reservar habitación ${habitacionElegida}`}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Reservaciones y simulador de Recepción */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Reservaciones registradas</h3>
            <p className="text-xs text-slate-500">
              Los botones de check-in y check-out simulan al Servicio de Recepción llamando la API 14 con el folio de la reservación.
            </p>
          </div>
          <label className="text-xs font-semibold text-slate-600 flex items-center gap-2">
            <input type="checkbox" checked={soloVigentes} onChange={(e) => setSoloVigentes(e.target.checked)} />
            Solo vigentes
          </label>
        </div>
        {errorRes ? (
          <p className="text-sm text-red-700">No se pudieron cargar las reservaciones: {(errorRes as Error).message}</p>
        ) : cargandoRes ? (
          <p className="text-sm text-slate-500">Cargando…</p>
        ) : listado.length === 0 ? (
          <p className="text-sm text-slate-500">No hay reservaciones en este periodo. Crea una con el simulador de Reservas.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">Folio</th>
                  <th className="py-2 pr-3">Habitación</th>
                  <th className="py-2 pr-3">Entrada → Salida</th>
                  <th className="py-2 pr-3">Huésped</th>
                  <th className="py-2 pr-3">Reservación</th>
                  <th className="py-2 pr-3">Estado actual</th>
                  <th className="py-2">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listado.map((r: any) => (
                  <tr key={r.folioReserva}>
                    <td className="py-2 pr-3 font-mono font-semibold">{r.folioReserva}</td>
                    <td className="py-2 pr-3 font-bold">{r.noHabitacion}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{r.fechaEntrada} → {r.fechaSalida}</td>
                    <td className="py-2 pr-3">{r.huesped || '—'}{r.numeroPersonas ? ` (${r.numeroPersonas})` : ''}</td>
                    <td className="py-2 pr-3">
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${etiquetaEstado[r.estado] || ''}`}>
                        {r.estado.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{estadoHab(r.noHabitacion) && <BadgeEstado estado={estadoHab(r.noHabitacion)} size="sm" />}</td>
                    <td className="py-2">
                      <div className="flex flex-wrap gap-1.5">
                        {r.estado === 'CONFIRMADA' && (
                          <>
                            <button onClick={() => recepcion.mutate({ r, mov: 'CHECKIN' })} disabled={recepcion.isPending}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-bold flex items-center gap-1 disabled:opacity-50">
                              <LogIn className="w-3.5 h-3.5" /> Check-in
                            </button>
                            <button onClick={() => cancelar.mutate(r.folioReserva)} disabled={cancelar.isPending}
                              className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-bold flex items-center gap-1 disabled:opacity-50">
                              <XCircle className="w-3.5 h-3.5" /> Cancelar
                            </button>
                          </>
                        )}
                        {r.estado === 'EN_CURSO' && (
                          <button onClick={() => recepcion.mutate({ r, mov: 'CHECKOUT' })} disabled={recepcion.isPending}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center gap-1 disabled:opacity-50">
                            <LogOut className="w-3.5 h-3.5" /> Check-out
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Reservaciones reales de Gestión de Reservas */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Reservaciones de Gestión de Reservas (API del Equipo 3)</h3>
            <p className="text-xs text-slate-500">
              Leídas de la API de Reservas cada minuto y guardadas en la base de datos. Reservas indica solo el tipo; Hospedaje
              asigna la primera habitación libre de ese tipo en esas fechas, y en esas noches la API 15 la informa como OCUPADA.
            </p>
          </div>
          {externas && (
            <span className={`text-[11px] px-2.5 py-1 rounded-full border font-semibold ${(externas as any).disponible ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
              {(externas as any).disponible
                ? 'API de Reservas conectada · copia guardada en la base de datos'
                : `Sin conexión (${(externas as any).error || 'no responde'}): se usa la última copia guardada`}
            </span>
          )}
        </div>
        {cargandoExt ? (
          <p className="text-sm text-slate-500">Consultando la API de Reservas…</p>
        ) : externasLista.length === 0 ? (
          <p className="text-sm text-slate-500">La API de Reservas no tiene reservaciones.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-2 pr-3">Folio</th>
                  <th className="py-2 pr-3">Tipo</th>
                  <th className="py-2 pr-3">Habitación asignada</th>
                  <th className="py-2 pr-3">Entrada → Salida</th>
                  <th className="py-2 pr-3">Huésped</th>
                  <th className="py-2 pr-3">Personas</th>
                  <th className="py-2">Estatus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {externasLista
                  .slice()
                  .sort((a, b) => (a.fechaEntrada < b.fechaEntrada ? -1 : 1))
                  .map((r) => (
                    <tr key={r.folioReserva} className={r.vigente ? '' : 'opacity-50'}>
                      <td className="py-2 pr-3 font-mono font-semibold">{r.folioReserva}</td>
                      <td className="py-2 pr-3">{r.tipoHabitacion}</td>
                      <td className="py-2 pr-3 font-bold">{r.vigente ? r.noHabitacion || 'Sin habitación libre' : '—'}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{r.fechaEntrada} → {r.fechaSalida}</td>
                      <td className="py-2 pr-3">{r.huesped || '—'}</td>
                      <td className="py-2 pr-3">{r.numeroPersonas ?? '—'}</td>
                      <td className="py-2">
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${r.vigente ? 'bg-violet-100 text-violet-800 border-violet-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
                          {r.estatus}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Calendario de ocupación */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-violet-600" />
            <h3 className="text-lg font-bold text-slate-900">Calendario de ocupación</h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button onClick={() => setInicio(dia(-7, inicio))} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={() => setInicio(dia(0))} className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold">Hoy</button>
            <button onClick={() => setInicio(dia(7, inicio))} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-emerald-100 border border-emerald-200" />Libre</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-violet-300" />Reservada</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-purple-600" />Huésped alojado</span>
          <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-red-400" />Bloqueada por daño</span>
        </div>
        <div className="overflow-x-auto">
          <table className="text-[11px] border-separate" style={{ borderSpacing: 2 }}>
            <thead>
              <tr>
                <th className="text-left pr-2 text-slate-500 font-semibold">Hab.</th>
                {dias.map((d) => {
                  const c = corto(d);
                  return (
                    <th key={d} className={`w-9 text-center font-semibold ${d === dia(0) ? 'text-blue-700' : 'text-slate-500'}`}>
                      <span className="block text-[9px] uppercase">{c.sem}</span>
                      {c.dia}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {(habitaciones as any[]).map((h) => (
                <tr key={h.id}>
                  <td className="pr-2 font-bold text-slate-700 whitespace-nowrap">{h.noHabitacion}</td>
                  {dias.map((d) => {
                    const r = reservaDelDia(h.noHabitacion, d);
                    const bloqueada = h.estado === 'BLOQUEADA';
                    const clase = r
                      ? r.estado === 'EN_CURSO' ? 'bg-purple-600' : r.estatus ? 'bg-violet-400' : 'bg-violet-300'
                      : bloqueada ? 'bg-red-400' : 'bg-emerald-100 border border-emerald-200';
                    const titulo = r
                      ? `${r.folioReserva} · ${r.huesped || ''} (${r.fechaEntrada} → ${r.fechaSalida})`
                      : bloqueada ? 'Bloqueada por daño' : 'Libre';
                    return <td key={d} title={`Hab. ${h.noHabitacion} · ${d}: ${titulo}`} className={`w-9 h-6 rounded ${clase}`} />;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-500">
          Cada columna es una noche e incluye las reservaciones propias y las de Gestión de Reservas en la habitación que se
          les asignó. El día de salida no se pinta porque ese día puede llegar otro huésped. Pasa el cursor sobre una celda para ver el folio.
        </p>
      </div>
    </div>
  );
};
