import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Download, FileText, Search } from 'lucide-react';
import { apiDescargarMovimientosPdf, apiTrazabilidadMovimientos, PeriodoMovimientos } from '../../api/servicios';

const hoy = () => new Date().toLocaleDateString('en-CA');
const fechaHora = (f: string) =>
  new Date(f).toLocaleString('es-MX', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  });

const COLOR: Record<string, string> = {
  ESTADO: 'bg-blue-100 text-blue-800',
  LIMPIEZA: 'bg-teal-100 text-teal-800',
  INSPECCION: 'bg-amber-100 text-amber-800',
  REPARACION: 'bg-red-100 text-red-800',
  REPORTE: 'bg-emerald-100 text-emerald-800',
  RESERVACION: 'bg-violet-100 text-violet-800',
  RECEPCION: 'bg-sky-100 text-sky-800',
  CONSULTA: 'bg-slate-100 text-slate-700',
  INTEGRACION: 'bg-orange-100 text-orange-800',
};

/** Reporte de todo lo que se hizo en el sistema en un periodo, en pantalla y en PDF. */
export const ReporteMovimientos: React.FC = () => {
  const [desde, setDesde] = useState(hoy());
  const [hasta, setHasta] = useState(hoy());
  const [horaDesde, setHoraDesde] = useState('00:00');
  const [horaHasta, setHoraHasta] = useState('23:59');
  const [periodo, setPeriodo] = useState<PeriodoMovimientos | null>(null);

  const formulario: PeriodoMovimientos = { desde, hasta, horaDesde, horaHasta };
  // Mismo día: la hora final no puede ser anterior a la inicial.
  const invalido = hasta < desde || (hasta === desde && horaHasta < horaDesde) || !horaDesde || !horaHasta;
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [descargando, setDescargando] = useState<'completo' | 'resumen' | null>(null);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);

  const { data, isFetching, error } = useQuery({
    queryKey: ['movimientos', periodo],
    queryFn: () => apiTrazabilidadMovimientos(periodo!),
    enabled: !!periodo,
  });

  const visibles = useMemo(
    () => ((data?.movimientos ?? []) as any[]).filter((m) => !ocultas.includes(m.categoria)),
    [data, ocultas],
  );
  const nombre: Record<string, string> = Object.fromEntries(
    ((data?.resumen ?? []) as any[]).map((r) => [r.categoria, r.nombre]),
  );

  const descargar = async (tipo: 'completo' | 'resumen') => {
    setErrorPdf(null);
    setDescargando(tipo);
    try {
      await apiDescargarMovimientosPdf(formulario, tipo === 'resumen');
    } catch (e: any) {
      setErrorPdf(e?.message || 'No se pudo descargar el reporte.');
    } finally {
      setDescargando(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <p className="text-sm text-slate-600">
          Todo lo que se hizo en el sistema en el periodo elegido: cambios de estado, limpiezas, inspecciones,
          reparaciones, reportes FR13-01, reservaciones, check-in y check-out, consultas a la API 15 e integración con
          otros equipos.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setOcultas([]);
            setPeriodo(formulario);
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="text-xs font-semibold text-slate-600">
            Desde
            <input type="date" required value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Hasta
            <input type="date" required value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Hora desde
            <input type="time" required value={horaDesde} onChange={(e) => setHoraDesde(e.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
          </label>
          <label className="text-xs font-semibold text-slate-600">
            Hora hasta
            <input type="time" required value={horaHasta} onChange={(e) => setHoraHasta(e.target.value)}
              className="mt-1 block rounded-lg border border-slate-300 p-2 text-sm" />
          </label>
          <button type="button" onClick={() => { setHoraDesde('00:00'); setHoraHasta('23:59'); }}
            className="px-3 py-2.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
            Día completo
          </button>
          <button type="submit" disabled={invalido}
            className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-lg flex items-center gap-2 disabled:opacity-50">
            <Search className="w-4 h-4" /> Generar reporte
          </button>
          <button type="button" onClick={() => descargar('completo')} disabled={!!descargando || invalido}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-bold rounded-lg flex items-center gap-2 disabled:opacity-50">
            <Download className="w-4 h-4" /> {descargando === 'completo' ? 'Descargando…' : 'Descargar PDF'}
          </button>
          <button type="button" onClick={() => descargar('resumen')} disabled={!!descargando || invalido}
            title="PDF solo con el resumen escrito, sin tablas"
            className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-bold rounded-lg flex items-center gap-2 disabled:opacity-50">
            <FileText className="w-4 h-4" /> {descargando === 'resumen' ? 'Descargando…' : 'PDF resumen escrito'}
          </button>
        </form>
        <p className="text-[11px] text-slate-400">
          Horas de Hermosillo. El periodo va de la fecha y hora inicial a la fecha y hora final; para una franja de un solo
          día, usa la misma fecha en Desde y Hasta.
        </p>
        {hasta === desde && horaHasta < horaDesde && (
          <p className="text-xs font-semibold text-red-600">La hora final no puede ser anterior a la inicial.</p>
        )}
        {errorPdf && <p className="text-xs font-semibold text-red-600">{errorPdf}</p>}
      </div>

      {!periodo ? null : isFetching ? (
        <p className="text-sm text-slate-500">Generando reporte…</p>
      ) : error ? (
        <p className="text-sm text-red-600">Error: {(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <ClipboardList className="w-5 h-5 text-blue-600" />
              <h3 className="font-bold text-slate-900">
                {data.total} movimientos del {data.desde.split('-').reverse().join('/')}
                {data.hasta !== data.desde
                  ? ` ${data.horaDesde} al ${data.hasta.split('-').reverse().join('/')} ${data.horaHasta}`
                  : ` de ${data.horaDesde} a ${data.horaHasta}`}
              </h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {(data.resumen as any[]).map((r) => {
                const activa = !ocultas.includes(r.categoria);
                return (
                  <button key={r.categoria} type="button"
                    onClick={() => setOcultas((o) => (activa ? [...o, r.categoria] : o.filter((x) => x !== r.categoria)))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                      activa ? `${COLOR[r.categoria]} border-transparent` : 'bg-white text-slate-400 border-slate-200 line-through'
                    }`}>
                    {r.nombre}: {r.cantidad}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">Pulsa una categoría para ocultarla o mostrarla en la tabla.</p>
            {data.truncado && (
              <p className="text-xs font-semibold text-red-600">
                El periodo tiene demasiados registros; se muestran los primeros 5000 de cada tipo. Elige un periodo más corto.
              </p>
            )}
          </div>

          {visibles.length === 0 ? (
            <p className="text-sm text-slate-500">No hay movimientos para mostrar en este periodo.</p>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 text-left">
                  <tr>
                    <th className="px-3 py-2">No.</th>
                    <th className="px-3 py-2">Fecha y hora</th>
                    <th className="px-3 py-2">Categoría</th>
                    <th className="px-3 py-2">Hab.</th>
                    <th className="px-3 py-2">Movimiento</th>
                    <th className="px-3 py-2">Detalle</th>
                    <th className="px-3 py-2">Responsable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibles.map((m: any, k: number) => (
                    <tr key={k} className="align-top">
                      <td className="px-3 py-2 text-slate-400">{k + 1}</td>
                      <td className="px-3 py-2 whitespace-nowrap font-mono text-slate-600">{fechaHora(m.fechaHora)}</td>
                      <td className="px-3 py-2">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${COLOR[m.categoria] || ''}`}>
                          {nombre[m.categoria] || m.categoria}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-bold text-slate-900">{m.habitacion ?? '—'}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{m.accion}</td>
                      <td className="px-3 py-2 text-slate-600">{m.detalle}</td>
                      <td className="px-3 py-2 text-slate-600">{m.responsable}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
};
