import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Check, Copy, ExternalLink, Hotel, KeyRound } from 'lucide-react';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api/v1').replace(/\/$/, '');
const SWAGGER = API.replace(/\/api\/v1$/, '/api/docs');

const Codigo: React.FC<{ children: string }> = ({ children }) => {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="relative group">
      <pre className="bg-slate-900 text-slate-100 text-xs font-mono rounded-lg p-4 overflow-x-auto leading-relaxed">{children}</pre>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(children).then(() => {
            setCopiado(true);
            setTimeout(() => setCopiado(false), 1500);
          });
        }}
        className="absolute top-2 right-2 p-1.5 rounded-md bg-white/10 text-slate-300 hover:text-white hover:bg-white/20 transition"
        title="Copiar"
      >
        {copiado ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};

const Metodo: React.FC<{ m: string }> = ({ m }) => {
  const c: Record<string, string> = {
    GET: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    POST: 'bg-sky-50 text-sky-800 border-sky-200',
    PATCH: 'bg-amber-50 text-amber-800 border-amber-200',
  };
  return <span className={`px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${c[m] || ''}`}>{m}</span>;
};

const Tabla: React.FC<{ cab: string[]; filas: (string | React.ReactNode)[][] }> = ({ cab, filas }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-xs border border-slate-200 rounded-lg overflow-hidden">
      <thead className="bg-slate-50 text-slate-600">
        <tr>{cab.map((c) => <th key={c} className="text-left font-semibold px-3 py-2 border-b border-slate-200">{c}</th>)}</tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {filas.map((f, i) => (
          <tr key={i}>{f.map((v, j) => <td key={j} className={`px-3 py-2 align-top ${j === 0 ? 'font-mono text-slate-900' : 'text-slate-700'}`}>{v}</td>)}</tr>
        ))}
      </tbody>
    </table>
  </div>
);

interface Endpoint {
  id: string;
  metodo: string;
  ruta: string;
  titulo: string;
  quien: string;
  descripcion: string;
  parametros?: string[][];
  cuerpo?: string[][];
  ejemploPeticion: string;
  ejemploRespuesta: string;
  errores?: string;
}

const ENDPOINTS: Endpoint[] = [
  {
    id: 'api15',
    metodo: 'GET',
    ruta: '/habitaciones/disponibles',
    titulo: 'Interfaz 15 · DispHabitaciones',
    quien: 'Gestión de Reservas y Servicio de Recepción',
    descripcion:
      'Devuelve cada habitación con su tipo, capacidad y estatus. Sin fechas responde el estatus de este momento (¿la puedo entregar ya?). Con fecha o rango de fechas responde si se puede vender esa estancia: OCUPADA si ya tiene una reservación que se cruza, BLOQUEADA si está dañada y DISPONIBLE en otro caso. Hospedaje toma en cuenta las reservaciones publicadas por la API de Gestión de Reservas: como se reservan por tipo, por cada noche aparta tantas habitaciones libres del tipo como reservaciones garantizadas haya (las canceladas no cuentan).',
    parametros: [
      ['fecha', 'AAAA-MM-DD', 'Estatus para la noche de ese día (entra ese día y sale al siguiente).'],
      ['fechaEntrada y fechaSalida', 'AAAA-MM-DD', 'Estatus para una estancia de varias noches. La salida debe ser posterior a la entrada.'],
      ['estatus', 'DISPONIBLE · OCUPADA · BLOQUEADA', 'Devuelve solo las habitaciones con ese estatus.'],
      ['tipo', 'SENCILLA · DOBLE · SUITE', 'Filtra por tipo de habitación.'],
      ['noHabitacion', 'texto', 'Consulta una sola habitación.'],
      ['X-Equipo (encabezado)', 'RES · CIO · …', 'Recomendado: identifica a su equipo en la trazabilidad de Hospedaje.'],
    ],
    ejemploPeticion: `curl "${API}/habitaciones/disponibles?fechaEntrada=2026-12-20&fechaSalida=2026-12-23&estatus=DISPONIBLE" \\\n  -H "X-API-Key: <clave>" -H "X-Equipo: RES"`,
    ejemploRespuesta: `{
  "fechaHora": "2026-12-01T18:30:00.000Z",
  "fechaEntrada": "2026-12-20",
  "fechaSalida": "2026-12-23",
  "habitaciones": [
    { "noHabitacion": "101", "tipoHabitacion": "SENCILLA", "capacidadPersonas": 2, "estatus": "DISPONIBLE", "motivo": "LIBRE", "folios": [] },
    { "noHabitacion": "205", "tipoHabitacion": "DOBLE", "capacidadPersonas": 4, "estatus": "DISPONIBLE", "motivo": "LIBRE", "folios": [] }
  ]
}`,
    errores: '400 fechas inválidas · 401 sin clave o clave incorrecta. Cada habitación trae motivo (LIBRE, RESERVACION, RESERVA_EXTERNA, HUESPED_ALOJADO, BLOQUEADA_POR_DANIO; sin fecha: LISTA_PARA_ENTREGA, EN_LIMPIEZA, PENDIENTE_INSPECCION) y folios de las reservaciones que la ocupan. Cada consulta queda registrada para la trazabilidad.',
  },
  {
    id: 'api14',
    metodo: 'PATCH',
    ruta: '/habitaciones/{noHabitacion}/estado',
    titulo: 'Interfaz 14 · EdoHabitacion',
    quien: 'Servicio de Recepción',
    descripcion:
      'Avisa el check-in o el check-out de un huésped. CHECKIN requiere que la habitación esté disponible (inspeccionada) y la deja ocupada; CHECKOUT la deja vacante sucia para que Hospedaje la limpie. Si se envía el folio de la reservación, ésta pasa a EN_CURSO con el check-in y a FINALIZADA con el check-out.',
    cuerpo: [
      ['tipoMovimiento', 'CHECKIN · CHECKOUT', 'Sí', 'Movimiento que registra Recepción.'],
      ['folioReserva', 'texto', 'Sí', 'Folio de la reservación.'],
      ['fechaEntrada', 'AAAA-MM-DD', 'Sí', 'Fecha de entrada de la estancia.'],
      ['fechaSalida', 'AAAA-MM-DD', 'Sí', 'Fecha de salida de la estancia.'],
      ['idMensaje', 'UUID v4', 'No', 'Si se repite, la llamada no se procesa otra vez (idempotencia).'],
    ],
    ejemploPeticion: `curl -X PATCH "${API}/habitaciones/101/estado" \\\n  -H "X-API-Key: <clave>" -H "Content-Type: application/json" \\\n  -d '{"tipoMovimiento":"CHECKIN","folioReserva":"RES-2026-000123","fechaEntrada":"2026-12-20","fechaSalida":"2026-12-23"}'`,
    ejemploRespuesta: `{
  "noHabitacion": "101",
  "tipoMovimiento": "CHECKIN",
  "estadoAnterior": "VACANTE_INSPECCIONADA",
  "estadoNuevo": "OCUPADA",
  "estatus": "OCUPADA",
  "acuse": { "idMensaje": "e4a29c31-7b3f-4882-9f12-087c53d10212", "recibido": "2026-12-20T21:05:11.402Z" }
}`,
    errores: '400 datos inválidos · 401 · 404 la habitación no existe · 409 el estado actual no permite el movimiento',
  },
  {
    id: 'res-crear',
    metodo: 'POST',
    ruta: '/reservaciones',
    titulo: 'Registrar reservación',
    quien: 'Gestión de Reservas',
    descripcion:
      'Registra una habitación rentada en un rango de fechas. Se rechaza si la habitación ya tiene otra reservación que se cruce. El día de salida de un huésped puede ser el día de entrada del siguiente. Enviar dos veces el mismo folio con los mismos datos no la duplica.',
    cuerpo: [
      ['folioReserva', 'texto', 'Sí', 'Folio único que genera Reservas.'],
      ['noHabitacion', 'texto', 'Sí', 'Habitación reservada.'],
      ['fechaEntrada', 'AAAA-MM-DD', 'Sí', 'Fecha de entrada.'],
      ['fechaSalida', 'AAAA-MM-DD', 'Sí', 'Fecha de salida (posterior a la entrada).'],
      ['huesped', 'texto', 'No', 'Nombre del huésped titular.'],
      ['numeroPersonas', 'número', 'No', 'De 1 a 20.'],
    ],
    ejemploPeticion: `curl -X POST "${API}/reservaciones" \\\n  -H "X-API-Key: <clave>" -H "Content-Type: application/json" \\\n  -d '{"folioReserva":"RES-2026-000123","noHabitacion":"101","fechaEntrada":"2026-12-20","fechaSalida":"2026-12-23","huesped":"Alejandro Valenzuela","numeroPersonas":2}'`,
    ejemploRespuesta: `{
  "folioReserva": "RES-2026-000123",
  "noHabitacion": "101",
  "fechaEntrada": "2026-12-20",
  "fechaSalida": "2026-12-23",
  "huesped": "Alejandro Valenzuela",
  "numeroPersonas": 2,
  "estado": "CONFIRMADA"
}`,
    errores: '400 fechas inválidas · 401 · 404 la habitación no existe · 409 HABITACION_YA_RESERVADA o FOLIO_DUPLICADO',
  },
  {
    id: 'res-consultar',
    metodo: 'GET',
    ruta: '/reservaciones  ·  /reservaciones/{folio}',
    titulo: 'Consultar reservaciones',
    quien: 'Gestión de Reservas',
    descripcion: 'Lista las reservaciones o consulta una por folio. Con desde y hasta devuelve las que se cruzan con ese rango.',
    parametros: [
      ['noHabitacion', 'texto', 'Reservaciones de una habitación.'],
      ['desde y hasta', 'AAAA-MM-DD', 'Reservaciones que se cruzan con ese rango.'],
      ['estado', 'CONFIRMADA · EN_CURSO · FINALIZADA · CANCELADA', 'Filtra por estado de la reservación.'],
    ],
    ejemploPeticion: `curl "${API}/reservaciones?noHabitacion=101&desde=2026-12-01&hasta=2026-12-31" -H "X-API-Key: <clave>"`,
    ejemploRespuesta: `[
  { "folioReserva": "RES-2026-000123", "noHabitacion": "101", "fechaEntrada": "2026-12-20",
    "fechaSalida": "2026-12-23", "huesped": "Alejandro Valenzuela", "numeroPersonas": 2, "estado": "CONFIRMADA" }
]`,
    errores: '401 · 404 el folio no existe',
  },
  {
    id: 'res-cancelar',
    metodo: 'PATCH',
    ruta: '/reservaciones/{folio}/cancelar',
    titulo: 'Cancelar reservación',
    quien: 'Gestión de Reservas',
    descripcion: 'Cancela una reservación CONFIRMADA; la habitación queda libre en esas fechas. Una reservación en curso no se cancela: se cierra con el check-out.',
    ejemploPeticion: `curl -X PATCH "${API}/reservaciones/RES-2026-000123/cancelar" -H "X-API-Key: <clave>"`,
    ejemploRespuesta: `{ "folioReserva": "RES-2026-000123", "noHabitacion": "101", "estado": "CANCELADA", ... }`,
    errores: '401 · 404 el folio no existe · 409 RESERVACION_NO_CANCELABLE',
  },
];

const JS = `const API = "${API}";
const CLAVE = process.env.HAB_API_KEY; // la clave que les entregó Hospedaje

// ¿Qué habitaciones puedo vender del 20 al 23 de diciembre?
const r = await fetch(\`\${API}/habitaciones/disponibles?fechaEntrada=2026-12-20&fechaSalida=2026-12-23&estatus=DISPONIBLE\`, {
  headers: { "X-API-Key": CLAVE },
});
if (!r.ok) throw new Error((await r.json()).mensaje);
const { habitaciones } = await r.json();`;

const PS = `$api = "${API}"
$h = @{ "X-API-Key" = "<clave>" }

# Disponibilidad para una fecha
Invoke-RestMethod "$api/habitaciones/disponibles?fecha=2026-12-21" -Headers $h

# Check-in (Recepción)
Invoke-RestMethod -Method Patch "$api/habitaciones/101/estado" -Headers $h -ContentType "application/json" \`
  -Body '{"tipoMovimiento":"CHECKIN","folioReserva":"RES-2026-000123","fechaEntrada":"2026-12-20","fechaSalida":"2026-12-23"}'`;

export const GuiaApis: React.FC = () => (
  <div className="min-h-screen bg-slate-50">
    <header className="bg-slate-900 text-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-1.5 rounded-lg bg-white/5 ring-1 ring-blue-400/40 text-blue-400">
            <Hotel className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[10px] uppercase font-semibold tracking-wider text-blue-300">Resort · Hospedaje</span>
            <h1 className="text-base font-semibold leading-none">Control de Habitaciones · Guía de APIs</h1>
          </div>
        </div>
        <Link to="/tablero" className="text-xs text-slate-300 hover:text-white flex items-center gap-1">
          <ArrowLeft className="w-4 h-4" /> Ir al sistema
        </Link>
      </div>
    </header>

    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <section className="space-y-3">
        <h2 className="text-2xl font-semibold text-slate-900 tracking-tight flex items-center gap-2">
          <BookOpen className="w-6 h-6 text-blue-600" /> Cómo conectarse con Control de Habitaciones
        </h2>
        <p className="text-sm text-slate-600 max-w-3xl">
          Hospedaje (Equipo 13) expone estas APIs REST para los procesos del hotel que necesitan saber el estado de las
          habitaciones o avisar movimientos de huéspedes. Todas responden JSON por HTTPS y son las interfaces 14 y 15 de la
          matriz de conectividad, más el registro de reservaciones.
        </p>
        <Tabla
          cab={['Dato', 'Valor']}
          filas={[
            ['URL base', API],
            ['Documentación interactiva (Swagger)', <a key="s" href={SWAGGER} target="_blank" rel="noreferrer" className="text-blue-700 underline inline-flex items-center gap-1">{SWAGGER}<ExternalLink className="w-3 h-3" /></a>],
            ['Formato de fechas', 'AAAA-MM-DD (por ejemplo 2026-12-20)'],
            ['Formato de errores', '{ "codigo": "...", "mensaje": "...", "detalles": ... }'],
          ]}
        />
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-blue-600" /> Autenticación
        </h3>
        <p className="text-sm text-slate-600">
          Cada petición lleva el encabezado <code className="font-mono bg-slate-100 px-1 rounded">X-API-Key</code> con la clave que
          Hospedaje entrega a cada equipo por un canal privado. Guárdenla en una variable de entorno, nunca en el código ni en el
          repositorio. Sin clave o con una incorrecta, la API responde 401.
        </p>
        <Tabla
          cab={['Equipo', 'APIs que usa']}
          filas={[
            ['Servicio de Recepción (CIO, E12)', 'Interfaz 14 en cada check-in y check-out · Interfaz 15 antes de asignar habitación'],
            ['Gestión de Reservas (RES, E3)', 'Interfaz 15 para saber qué vender · Reservaciones para registrar, consultar y cancelar'],
          ]}
        />
      </section>

      <section className="space-y-2">
        <h3 className="text-lg font-semibold text-slate-900">Flujo de una estancia</h3>
        <ol className="grid sm:grid-cols-5 gap-2 text-xs">
          {[
            ['Reservas', 'Consulta la interfaz 15 con las fechas.'],
            ['Reservas', 'Registra la reservación (POST /reservaciones).'],
            ['Recepción', 'Check-in con la interfaz 14 y el folio.'],
            ['Recepción', 'Check-out con la interfaz 14 y el folio.'],
            ['Hospedaje', 'Limpia e inspecciona; vuelve a estar disponible.'],
          ].map(([q, t], i) => (
            <li key={i} className="bg-white border border-slate-200 rounded-lg p-3">
              <span className="inline-flex w-5 h-5 items-center justify-center rounded-full bg-slate-900 text-white text-[10px] font-semibold mr-1.5">{i + 1}</span>
              <strong className="text-slate-900">{q}</strong>
              <p className="text-slate-600 mt-1">{t}</p>
            </li>
          ))}
        </ol>
      </section>

      {ENDPOINTS.map((e) => (
        <section key={e.id} id={e.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="space-y-1">
            <span className="text-[11px] uppercase font-semibold tracking-wider text-blue-700">{e.titulo}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Metodo m={e.metodo} />
              <code className="font-mono text-sm text-slate-900 break-all">{e.ruta}</code>
            </div>
            <p className="text-xs text-slate-500">La usa: {e.quien}</p>
          </div>
          <p className="text-sm text-slate-700">{e.descripcion}</p>
          {e.parametros && <Tabla cab={['Parámetro', 'Valor', 'Uso']} filas={e.parametros} />}
          {e.cuerpo && <Tabla cab={['Campo del cuerpo (JSON)', 'Tipo', 'Obligatorio', 'Descripción']} filas={e.cuerpo} />}
          <div className="grid lg:grid-cols-2 gap-3">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-600">Petición</span>
              <Codigo>{e.ejemploPeticion}</Codigo>
            </div>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-slate-600">Respuesta</span>
              <Codigo>{e.ejemploRespuesta}</Codigo>
            </div>
          </div>
          {e.errores && <p className="text-xs text-slate-500"><strong className="text-slate-700">Errores:</strong> {e.errores}</p>}
        </section>
      ))}

      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-semibold text-slate-900">Códigos de respuesta</h3>
        <Tabla
          cab={['Código', 'Significado']}
          filas={[
            ['200 / 201', 'Correcto. 201 cuando se crea una reservación.'],
            ['400', 'Faltan datos o tienen formato inválido (por ejemplo, fechas).'],
            ['401', 'Falta el encabezado X-API-Key o la clave es incorrecta.'],
            ['404', 'La habitación o la reservación no existe.'],
            ['409', 'El movimiento no es posible: habitación ya reservada, folio repetido o estado que no permite el check-in/check-out.'],
          ]}
        />
      </section>

      <section className="space-y-3">
        <h3 className="text-lg font-semibold text-slate-900">Ejemplos completos</h3>
        <div className="grid lg:grid-cols-2 gap-3">
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-600">JavaScript (Node 18+ o navegador)</span>
            <Codigo>{JS}</Codigo>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-semibold text-slate-600">PowerShell</span>
            <Codigo>{PS}</Codigo>
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Si llaman la API directamente desde el navegador (JavaScript de su frontend), avisen a Hospedaje la URL de su sitio
          para permitirla; desde su backend no hace falta.
        </p>
      </section>
    </main>
  </div>
);
