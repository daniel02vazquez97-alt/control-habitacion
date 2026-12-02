import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, ChevronDown, ChevronRight, FileSearch, History, Inbox, ListChecks } from 'lucide-react';
import { apiObtenerHabitaciones, apiTrazabilidadConsultas, apiTrazabilidadHabitacion } from '../api/servicios';
import { BadgeEstado } from '../components/common/BadgeEstado';

const hoy = () => new Date().toLocaleDateString('en-CA');
const hora = (f: string) =>
  new Date(f).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

const ESTILO_ESTATUS: Record<string, string> = {
  DISPONIBLE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  OCUPADA: 'bg-slate-100 text-slate-700 border-slate-300',
  BLOQUEADA: 'bg-red-50 text-red-800 border-red-200',
};
const Estatus: React.FC<{ e: string }> = ({ e }) => (
  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${ESTILO_ESTATUS[e] || ''}`}>{e}</span>
);

const ICONO: Record<string, React.ReactNode> = {
  ESTADO: <Activity className="w-4 h-4" />,
  MENSAJE: <Inbox className="w-4 h-4" />,
  RESERVACION: <ListChecks className="w-4 h-4" />,
  CONSULTA: <FileSearch className="w-4 h-4" />,
};
const COLOR: Record<string, string> = {
  ESTADO: 'bg-blue-100 text-blue-800',
  MENSAJE: 'bg-sky-100 text-sky-800',
  RESERVACION: 'bg-violet-100 text-violet-800',
  CONSULTA: 'bg-slate-100 text-slate-700',
};
const NOMBRE: Record<string, string> = {
  ESTADO: 'Cambios de estado',
  MENSAJE: 'Mensajes de otros equipos',
  RESERVACION: 'Reservaciones',
  CONSULTA: 'Informes de disponibilidad',
};

const PorHabitacion: React.FC = () => {
  const { data: habitaciones = [] } = useQuery({ queryKey: ['habitaciones'], queryFn: () => apiObtenerHabitaciones() });
  const [no, setNo] = useState('');
  const [fecha, setFecha] = useState(hoy());
  const [tipos, setTipos] = useState<string[]>(['ESTADO', 'MENSAJE', 'RESERVACION', 'CONSULTA']);
  const { data, isFetching, error } = useQuery({
    queryKey: ['trazaHab', no, fecha],
    queryFn: () => apiTrazabilidadHabitacion(no, fecha),
    enabled: !!no,
  });

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-slate-600">
          Habitación
          <select value={no} onChange={(e) => setNo(e.target.value)}
            className="mt-1 block w-40 rounded-lg border border-slate-300 p-2 text-sm">
            <option value="">-- Elegir --</option>
            {(habitaciones as any[]).map((h) => (
              <option key={h.id} value={h.noHabitacion}>{h.noHabitacion} ({h.tipo})</option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Noche a revisar
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
        </label>
        <p className="text-xs text-slate-500 max-w-md">
          Muestra todo lo que pasó con la habitación y cada vez que la API 15 la informó a otro equipo para esa noche, con el motivo.
        </p>
      </div>

      {!no ? (
        <p className="text-sm text-slate-500">Elige una habitación para ver su trazabilidad.</p>
      ) : error ? (
        <p className="text-sm text-red-700">No se pudo cargar: {(error as Error).message}</p>
      ) : isFetching && !data ? (
        <p className="text-sm text-slate-500">Cargando…</p>
      ) : data ? (
        <>
          <div className="grid md:grid-cols-3 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <span className="text-[11px] uppercase font-semibold text-slate-500">Habitación {data.habitacion.noHabitacion}</span>
              <p className="text-sm text-slate-700">{data.habitacion.tipo} · Piso {data.habitacion.piso}</p>
              <BadgeEstado estado={data.habitacion.estado} size="sm" />
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <span className="text-[11px] uppercase font-semibold text-slate-500">Si se consultara ahora para el {data.fecha}</span>
              {data.siSeConsultaraAhora && (
                <>
                  <div><Estatus e={data.siSeConsultaraAhora.estatus} /></div>
                  <p className="text-xs text-slate-600">
                    {data.siSeConsultaraAhora.motivoTexto}
                    {data.siSeConsultaraAhora.folios?.length ? ` · ${data.siSeConsultaraAhora.folios.join(', ')}` : ''}
                  </p>
                </>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1 text-xs text-slate-600">
              <span className="text-[11px] uppercase font-semibold text-slate-500">Reservaciones esa noche</span>
              {data.reservacionesQueCubren.length === 0 && data.reservasExternasDelTipo.length === 0 && <p>Ninguna.</p>}
              {data.reservacionesQueCubren.map((r: any) => (
                <p key={r.folioReserva}><strong>{r.folioReserva}</strong> · esta habitación · {r.estado}</p>
              ))}
              {data.reservasExternasDelTipo.map((r: any) => (
                <p key={r.folioReserva} className={r.vigente ? '' : 'line-through opacity-60'}>
                  <strong>{r.folioReserva}</strong> · Gestión de Reservas ({data.habitacion.tipo}) · {r.estatus}
                </p>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">
                Informes de disponibilidad a otros equipos ({data.informes.length})
              </h3>
              <span className="text-xs text-slate-500">Cada consulta a la API 15 que evaluó esta habitación para esa noche</span>
            </div>
            {data.informes.length === 0 ? (
              <p className="text-xs text-slate-500">Ningún equipo ha consultado esa noche todavía.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-3">Cuándo</th>
                      <th className="py-2 pr-3">Equipo</th>
                      <th className="py-2 pr-3">Se informó</th>
                      <th className="py-2 pr-3">Motivo</th>
                      <th className="py-2 pr-3">¿Iba en la respuesta?</th>
                      <th className="py-2">Consulta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.informes.map((i: any) => (
                      <tr key={i.id}>
                        <td className="py-2 pr-3 whitespace-nowrap font-mono">{hora(i.fechaHora)}</td>
                        <td className="py-2 pr-3 font-semibold">{i.equipo}</td>
                        <td className="py-2 pr-3"><Estatus e={i.estatus} /></td>
                        <td className="py-2 pr-3">{i.motivoTexto}{i.folios.length ? ` · ${i.folios.join(', ')}` : ''}</td>
                        <td className="py-2 pr-3">{i.mostrada ? 'Sí' : 'No (filtrada)'}</td>
                        <td className="py-2 font-mono text-[10px] text-slate-500 break-all">{new URLSearchParams(i.parametros).toString() || 'sin filtros'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-slate-900">Línea de tiempo</h3>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(NOMBRE).map((t) => (
                  <button key={t} type="button"
                    onClick={() => setTipos((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]))}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${tipos.includes(t) ? `${COLOR[t]} border-transparent` : 'border-slate-200 text-slate-400'}`}>
                    {NOMBRE[t]}
                  </button>
                ))}
              </div>
            </div>
            <ol className="relative border-l border-slate-200 ml-2 space-y-3">
              {data.lineaDeTiempo.filter((e: any) => tipos.includes(e.tipo)).map((e: any, i: number) => (
                <li key={i} className="ml-4">
                  <span className={`absolute -left-3 flex items-center justify-center w-6 h-6 rounded-full ${COLOR[e.tipo]}`}>{ICONO[e.tipo]}</span>
                  <p className="text-[11px] font-mono text-slate-500">{hora(e.fechaHora)} · {e.actor}</p>
                  <p className="text-sm font-semibold text-slate-900">{e.titulo}</p>
                  {e.detalle && <p className="text-xs text-slate-600 break-all">{e.detalle}</p>}
                </li>
              ))}
            </ol>
          </div>
        </>
      ) : null}
    </div>
  );
};

const Consultas: React.FC = () => {
  const [equipo, setEquipo] = useState('');
  const [desde, setDesde] = useState(hoy());
  const [abierta, setAbierta] = useState<string | null>(null);
  const { data = [], isFetching, error } = useQuery({
    queryKey: ['trazaConsultas', equipo, desde],
    queryFn: () => apiTrazabilidadConsultas({ equipo: equipo || undefined, desde, limite: 200 }),
    refetchInterval: 15000,
  });

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-semibold text-slate-600">
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)}
            className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
        </label>
        <label className="text-xs font-semibold text-slate-600">
          Equipo
          <input value={equipo} onChange={(e) => setEquipo(e.target.value)} placeholder="RES, CIO, SIMULADOR…"
            className="mt-1 block w-48 rounded-lg border border-slate-300 p-2 text-sm" />
        </label>
        <p className="text-xs text-slate-500 max-w-md">
          Cada consulta a la API 15: quién preguntó, con qué filtros y qué se respondió de cada habitación. Abre una fila para ver el detalle.
        </p>
      </div>
      {error ? (
        <p className="text-sm text-red-700">No se pudo cargar: {(error as Error).message}</p>
      ) : (data as any[]).length === 0 ? (
        <p className="text-sm text-slate-500">{isFetching ? 'Cargando…' : 'No hay consultas en este periodo.'}</p>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-2 px-3" />
                <th className="py-2 pr-3">Cuándo</th>
                <th className="py-2 pr-3">Equipo</th>
                <th className="py-2 pr-3">Noches consultadas</th>
                <th className="py-2 pr-3">Filtros</th>
                <th className="py-2 pr-3">Disp.</th>
                <th className="py-2 pr-3">Ocup.</th>
                <th className="py-2 pr-3">Bloq.</th>
                <th className="py-2 pr-3">Mostradas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data as any[]).map((c) => (
                <React.Fragment key={c.id}>
                  <tr className="cursor-pointer hover:bg-slate-50" onClick={() => setAbierta(abierta === c.id ? null : c.id)}>
                    <td className="py-2 px-3">{abierta === c.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
                    <td className="py-2 pr-3 whitespace-nowrap font-mono">{hora(c.fechaHora)}</td>
                    <td className="py-2 pr-3 font-semibold">{c.equipo}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{c.fechaEntrada ? `${c.fechaEntrada} → ${c.fechaSalida}` : 'Ahora (sin fecha)'}</td>
                    <td className="py-2 pr-3 font-mono text-[10px] text-slate-500">
                      {Object.entries(c.parametros || {}).filter(([k]) => !['fechaEntrada', 'fechaSalida', 'fecha'].includes(k)).map(([k, v]) => `${k}=${v}`).join(' · ') || '—'}
                    </td>
                    <td className="py-2 pr-3">{c.disponibles}</td>
                    <td className="py-2 pr-3">{c.ocupadas}</td>
                    <td className="py-2 pr-3">{c.bloqueadas}</td>
                    <td className="py-2 pr-3">{c.detalle.filter((d: any) => d.mostrada).length} de {c.detalle.length}</td>
                  </tr>
                  {abierta === c.id && (
                    <tr>
                      <td colSpan={9} className="bg-slate-50 px-3 py-3">
                        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">
                          {c.detalle.map((d: any) => (
                            <div key={d.noHabitacion}
                              className={`bg-white border rounded-lg p-2 ${d.mostrada ? 'border-slate-300' : 'border-dashed border-slate-200 opacity-70'}`}>
                              <div className="flex items-center justify-between">
                                <strong className="text-slate-900">{d.noHabitacion}</strong>
                                <Estatus e={d.estatus} />
                              </div>
                              <p className="text-[11px] text-slate-600 mt-1">{d.motivoTexto}</p>
                              {d.folios?.length > 0 && <p className="text-[10px] font-mono text-slate-500 break-all">{d.folios.join(', ')}</p>}
                              <p className="text-[10px] text-slate-400 mt-0.5">{d.mostrada ? 'Incluida en la respuesta' : 'Fuera de la respuesta (filtros)'}</p>
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const Trazabilidad: React.FC = () => {
  const [tab, setTab] = useState<'habitacion' | 'consultas'>('habitacion');
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
          <History className="w-6 h-6 text-blue-600" /> Trazabilidad
        </h2>
        <p className="text-sm text-slate-500">
          Qué pasó con cada habitación, qué se informó de ella a los otros equipos, cuándo y por qué.
        </p>
      </div>
      <div className="flex gap-2 border-b border-slate-200">
        {[
          ['habitacion', 'Por habitación'],
          ['consultas', 'Consultas de disponibilidad (API 15)'],
        ].map(([k, t]) => (
          <button key={k} onClick={() => setTab(k as any)}
            className={`pb-3 px-4 text-sm font-bold border-b-2 transition ${tab === k ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'habitacion' ? <PorHabitacion /> : <Consultas />}
    </div>
  );
};
