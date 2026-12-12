import { Injectable, Logger } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';

/** Datos para llenar el formato FR13-01 Reporte de estado de habitación. */
export interface DatosFR1301 {
  noFolio: string;
  /** DD/MM/AAAA */
  fecha: string;
  /** HH:MM:SS */
  hora: string;
  responsable: string;
  tipoReporte: 'INICIAL' | 'CAMBIO';
  /** Solo en CAMBIO. En INICIAL se imprime “TODAS” y “N/A”. */
  noHabitacion?: string | null;
  piso?: number | null;
  tipoHabitacion?: string | null;
  /** DISPONIBLE | OCUPADA | BLOQUEADA (solo en CAMBIO) */
  estado?: string | null;
  observaciones?: string | null;
  /** Relación de habitaciones del anexo (solo en INICIAL). */
  anexo?: Array<{ noHabitacion: string; piso?: number | null; tipo: string; estado: string }>;
}

export interface DatosInspeccionFR0802 {
  noHabitacion: string;
  fecha: string;
  hora: string;
  supervisorNombre: string;
  resultado: string;
  puntos: Array<{
    numero: number;
    descripcion: string;
    cumple: boolean;
    observacion?: string;
  }>;
  hayDanio: boolean;
  descripcionDanio?: string | null;
}

/** Datos para el PDF del reporte de movimientos del sistema. */
export interface DatosReporteMovimientos {
  desde: string;
  hasta: string;
  horaDesde?: string;
  horaHasta?: string;
  generadoEn: Date;
  generadoPor: string;
  total: number;
  truncado: boolean;
  resumen: Array<{ categoria: string; nombre: string; cantidad: number }>;
  /** Resumen redactado en prosa, que va al final del PDF. */
  resumenEscrito?: Array<{ titulo: string; texto: string }>;
  /** true: el PDF lleva solo el encabezado y el resumen escrito, sin tablas. */
  soloResumen?: boolean;
  movimientos: Array<{
    fechaHora: Date;
    categoria: string;
    habitacion: string | null;
    accion: string;
    detalle: string;
    responsable: string;
  }>;
}

@Injectable()
export class Sch8DocumentosService {
  private readonly logger = new Logger(Sch8DocumentosService.name);
  private readonly storageDir = path.resolve(process.cwd(), 'generated-pdfs');

  constructor() {
    if (!fs.existsSync(this.storageDir)) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  async generarPdfFR0802(datos: DatosInspeccionFR0802): Promise<{ buffer: Buffer; filePath: string }> {
    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 40, size: 'A4' });
        const buffers: Buffer[] = [];

        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => {
          const pdfBuffer = Buffer.concat(buffers);
          const fileName = `FR08-02-HAB-${datos.noHabitacion}-${Date.now()}.pdf`;
          const filePath = path.join(this.storageDir, fileName);
          fs.writeFileSync(filePath, pdfBuffer);
          resolve({ buffer: pdfBuffer, filePath });
        });

        // Encabezado
        doc.rect(40, 40, 515, 60).fillAndStroke('#065F46', '#065F46');
        doc.fontSize(16).fillColor('#FFFFFF').text('RESORT & SPA - CONTROL DE HABITACIÓN', 50, 50, { align: 'center' });
        doc.fontSize(12).text('FORMATO FR08-02: LISTA DE CHEQUEO DE INSPECCIÓN', 50, 72, { align: 'center' });

        doc.moveDown(3);
        doc.fillColor('#000000');

        doc.fontSize(10);
        doc.font('Helvetica-Bold').text(`Habitación: `, 50, 115, { continued: true });
        doc.font('Helvetica').text(datos.noHabitacion);

        doc.font('Helvetica-Bold').text(`Fecha / Hora: `, 50, 130, { continued: true });
        doc.font('Helvetica').text(`${datos.fecha} ${datos.hora}`);

        doc.font('Helvetica-Bold').text(`Supervisor: `, 50, 145, { continued: true });
        doc.font('Helvetica').text(datos.supervisorNombre);

        doc.font('Helvetica-Bold').text(`Resultado: `, 50, 160, { continued: true });
        doc.font('Helvetica').text(datos.resultado);

        // Tabla de los 8 puntos
        let y = 190;
        doc.rect(50, y, 495, 20).fill('#F1F5F9');
        doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(9);
        doc.text('#', 55, y + 5);
        doc.text('Punto de Control', 80, y + 5);
        doc.text('Conforme', 320, y + 5);
        doc.text('Observación', 400, y + 5);

        y += 22;
        doc.font('Helvetica').fontSize(9).fillColor('#000000');

        datos.puntos.forEach((p) => {
          doc.rect(50, y, 495, 20).stroke('#E2E8F0');
          doc.text(`${p.numero}`, 55, y + 5);
          doc.text(p.descripcion, 80, y + 5, { width: 230 });
          doc.fillColor(p.cumple ? '#16A34A' : '#DC2626').text(p.cumple ? 'SÍ' : 'NO', 325, y + 5);
          doc.fillColor('#000000').text(p.observacion || '-', 400, y + 5, { width: 140 });
          y += 22;
        });

        if (datos.hayDanio) {
          y += 15;
          doc.fillColor('#DC2626').font('Helvetica-Bold').fontSize(10);
          doc.text(`ATENCIÓN: Daños registrados: ${datos.descripcionDanio || 'Avería física'}`, 50, y);
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Formato FR13-01 Reporte de estado de habitación (PROT-13).
   * Página 1: el formato lleno. En el reporte inicial del turno se agregan
   * las páginas del Anexo con la relación de habitaciones y su estado.
   * Se arma en memoria cada vez que se descarga.
   */
  async generarPdfFR1301(datos: DatosFR1301): Promise<Buffer> {
    const VERDE = '#1F3D33';
    const CHAMPAN = '#8A6A3F';
    const BORDE = '#E3CFAE';
    const CREMA = '#FAF5EE';
    const SECCION = '#F1E5D3';
    const TEXTO = '#1F2933';
    const NOMBRE = 'FR13-01 - Reporte de estado de habitación';
    const X = 43;
    const W = 526;
    const inicial = datos.tipoReporte === 'INICIAL';

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: 'LETTER', margin: 0, bufferPages: true });
        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const encabezado = (anexo: boolean) => {
          doc.font('Helvetica-Bold').fontSize(9).fillColor(CHAMPAN)
            .text(`${NOMBRE}${anexo ? ' · Anexo' : ''}`, X, 34, { lineBreak: false });
        };

        const casilla = (x: number, y: number, etiqueta: string, marcada: boolean) => {
          doc.lineWidth(0.7).rect(x, y + 1, 7.5, 7.5).stroke('#333333');
          if (marcada) {
            doc.lineWidth(1.3)
              .moveTo(x + 1.5, y + 2.5).lineTo(x + 6, y + 7.5).stroke(VERDE)
              .moveTo(x + 6, y + 2.5).lineTo(x + 1.5, y + 7.5).stroke(VERDE);
          }
          doc.font(marcada ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(TEXTO)
            .text(etiqueta, x + 11, y, { lineBreak: false });
          return x + 11 + doc.widthOfString(etiqueta) + 14;
        };

        // ---------------- Página 1: formato ----------------
        encabezado(false);
        let y = 72;
        const H = 22;

        // Encabezado del formato
        doc.rect(X, y, W, 68).fill(CREMA);
        doc.font('Helvetica-Bold').fontSize(15).fillColor(VERDE)
          .text('SIERRA MADRE HOTEL RESORT - HOSPEDAJE', X, y + 12, { width: W, align: 'center' });
        doc.font('Helvetica').fontSize(10).fillColor('#333333')
          .text('REPORTE DE ESTADO DE HABITACIÓN', X, y + 31, { width: W, align: 'center' });
        const cod = 'CÓDIGO: ';
        doc.font('Helvetica-Bold').fontSize(9.5);
        const anchoCod = doc.widthOfString(cod) + doc.widthOfString('FR13-01');
        const xCod = X + (W - anchoCod) / 2;
        doc.fillColor(TEXTO).text(cod, xCod, y + 49, { lineBreak: false });
        doc.fillColor(CHAMPAN).text('FR13-01', xCod + doc.widthOfString(cod), y + 49, { lineBreak: false });
        const yInicioCaja = y;
        y += 68;

        const seccion = (titulo: string) => {
          doc.rect(X, y, W, H).fill(SECCION);
          doc.lineWidth(0.8).moveTo(X, y).lineTo(X + W, y).stroke(BORDE);
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor(VERDE).text(titulo, X + 8, y + 7, { lineBreak: false });
          y += H;
        };
        const linea = () => {
          doc.lineWidth(0.8).moveTo(X, y).lineTo(X + W, y).stroke(BORDE);
        };
        const campo = (x: number, etiqueta: string, valor: string) => {
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor(TEXTO).text(etiqueta, x + 8, y + 7, { lineBreak: false });
          doc.font('Helvetica').text(valor, x + 8 + doc.widthOfString(etiqueta) + 5, y + 7, { lineBreak: false });
        };
        const filaDoble = (e1: string, v1: string, e2: string, v2: string) => {
          linea();
          campo(X, e1, v1);
          campo(X + W / 2, e2, v2);
          doc.lineWidth(0.8).moveTo(X + W / 2, y).lineTo(X + W / 2, y + H).stroke(BORDE);
          y += H;
        };
        const filaOpciones = (etiqueta: string, xOpciones: number, opciones: Array<[string, boolean]>) => {
          linea();
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor(TEXTO).text(etiqueta, X + 8, y + 7, { lineBreak: false });
          let x = X + xOpciones;
          for (const [t, m] of opciones) x = casilla(x, y + 7, t, m);
          y += H;
        };

        const tipoHab = (datos.tipoHabitacion || '').toUpperCase();
        const estado = (datos.estado || '').toUpperCase();

        seccion('DATOS DE CONTROL');
        filaDoble('No. FOLIO:', datos.noFolio, 'FECHA:', datos.fecha);
        filaDoble('RESPONSABLE:', datos.responsable, 'HORA:', datos.hora);
        seccion('DATOS DE LA HABITACIÓN');
        filaDoble(
          'No. HABITACIÓN:', inicial ? 'TODAS' : datos.noHabitacion || '',
          'PISO:', inicial ? 'N/A' : datos.piso != null ? String(datos.piso) : '',
        );
        filaOpciones('TIPO DE HABITACIÓN:', 132, [
          ['Sencilla', !inicial && tipoHab === 'SENCILLA'],
          ['Doble', !inicial && tipoHab === 'DOBLE'],
          ['Suite', !inicial && tipoHab === 'SUITE'],
        ]);
        seccion('ESTADO REPORTADO');
        filaOpciones('TIPO DE REPORTE:', 118, [
          ['Reporte inicial del turno', inicial],
          ['Cambio de estado', !inicial],
        ]);
        filaOpciones('ESTADO DE LA HABITACIÓN:', 160, [
          ['Disponible', !inicial && estado === 'DISPONIBLE'],
          ['Ocupada', !inicial && estado === 'OCUPADA'],
          ['Bloqueada', !inicial && estado === 'BLOQUEADA'],
        ]);
        filaOpciones('MOTIVO DEL CAMBIO:', 132, [
          ['Inspección aprobada', !inicial && estado === 'DISPONIBLE'],
          ['Daño detectado', !inicial && estado === 'BLOQUEADA'],
          ['Check-in realizado', !inicial && estado === 'OCUPADA'],
          ['N/A', inicial],
        ]);
        seccion('OBSERVACIONES');
        linea();
        doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO)
          .text(datos.observaciones?.trim() || 'Sin observaciones', X + 8, y + 8, { width: W - 16, height: 76 });
        y += 90;
        doc.lineWidth(1).rect(X, yInicioCaja, W, y - yInicioCaja).stroke(BORDE);

        // Firmas
        const yFirma = y + 78;
        const firmas: Array<[number, string, string]> = [
          [X + 10, 'FIRMA DEL SUPERVISOR DE HOUSEKEEPING', datos.responsable],
          [X + W / 2 + 10, 'FIRMA Y SELLO DEL GERENTE DE HOSPEDAJE', ''],
        ];
        for (const [fx, etq, nombre] of firmas) {
          if (nombre) {
            doc.font('Helvetica').fontSize(9).fillColor(TEXTO).text(nombre, fx, yFirma - 14, { width: 220, align: 'center' });
          }
          doc.lineWidth(0.8).moveTo(fx, yFirma).lineTo(fx + 220, yFirma).stroke('#333333');
          doc.font('Helvetica').fontSize(8.5).fillColor(TEXTO).text(etq, fx, yFirma + 7, { width: 220, align: 'center' });
        }

        // ---------------- Anexo (solo reporte inicial) ----------------
        if (inicial) {
          const filas = [...(datos.anexo ?? [])].sort((a, b) =>
            a.noHabitacion.localeCompare(b.noHabitacion, 'es', { numeric: true }),
          );
          const cols: Array<[string, number]> = [
            ['No.', 42], ['No. habitación', 108], ['Piso', 65], ['Tipo', 106], ['Estado (Disponible / Ocupada / Bloqueada)', 205],
          ];
          const FILA = 17.5;
          const POR_PAGINA = 30;
          const paginas = Math.max(1, Math.ceil(filas.length / POR_PAGINA));

          for (let p = 0; p < paginas; p++) {
            doc.addPage({ size: 'LETTER', margin: 0 });
            encabezado(true);
            y = 62;
            if (p === 0) {
              doc.font('Helvetica-Bold').fontSize(13).fillColor(VERDE)
                .text('Anexo · Relación de habitaciones del reporte inicial del turno', X, y);
              y += 22;
              doc.font('Helvetica').fontSize(8.8).fillColor(TEXTO).text(
                'Se adjunta al FR13-01 cuando el tipo de reporte (8) es “Reporte inicial del turno”. Lleva el mismo folio (1) y registra el estado de cada habitación al abrir el turno.',
                X, y, { width: W },
              );
              y += 30;
              doc.font('Helvetica-Bold').fontSize(10).text('No. FOLIO: ', X, y, { continued: true })
                .font('Helvetica').text(datos.noFolio, { continued: true })
                .font('Helvetica-Bold').text('        FECHA: ', { continued: true })
                .font('Helvetica').text(datos.fecha);
              y += 26;
            }

            // Encabezado de la tabla
            doc.rect(X, y, W, 22).fill(VERDE);
            let cx = X;
            doc.font('Helvetica-Bold').fontSize(9).fillColor('#FFFFFF');
            for (const [t, w] of cols) {
              doc.text(t, cx + 7, y + 7, { width: w - 10, lineBreak: false });
              cx += w;
            }
            y += 22;

            const bloque = filas.slice(p * POR_PAGINA, (p + 1) * POR_PAGINA);
            const yTabla = y;
            bloque.forEach((h, k) => {
              const n = p * POR_PAGINA + k + 1;
              const est = (h.estado || '').toUpperCase();
              const color = est === 'DISPONIBLE' ? '#15803D' : est === 'BLOQUEADA' ? '#B91C1C' : est === 'OCUPADA' ? '#B45309' : TEXTO;
              const valores = [
                String(n),
                h.noHabitacion,
                h.piso != null ? String(h.piso) : '',
                h.tipo.charAt(0) + h.tipo.slice(1).toLowerCase(),
                est.charAt(0) + est.slice(1).toLowerCase(),
              ];
              cx = X;
              valores.forEach((v, c) => {
                doc.font(c === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
                  .fillColor(c === 4 ? color : TEXTO)
                  .text(v, cx + 7, y + 5, { width: cols[c][1] - 10, lineBreak: false });
                cx += cols[c][1];
              });
              y += FILA;
            });
            if (bloque.length === 0) {
              doc.font('Helvetica').fontSize(9).fillColor('#52525B')
                .text('Sin habitaciones registradas.', X + 7, y + 5);
              y += FILA;
            }
            // Cuadrícula
            doc.lineWidth(0.7).strokeColor(BORDE);
            for (let yy = yTabla; yy <= y + 0.1; yy += FILA) doc.moveTo(X, yy).lineTo(X + W, yy).stroke();
            cx = X;
            for (const [, w] of cols) {
              doc.moveTo(cx, yTabla).lineTo(cx, y).stroke();
              cx += w;
            }
            doc.moveTo(X + W, yTabla).lineTo(X + W, y).stroke();

            if (p === paginas - 1) {
              const cuenta = (e: string) => filas.filter((h) => (h.estado || '').toUpperCase() === e).length;
              doc.font('Helvetica').fontSize(8.8).fillColor(TEXTO).text(
                `Total de habitaciones: ${filas.length}     Disponibles: ${cuenta('DISPONIBLE')}     Ocupadas: ${cuenta('OCUPADA')}     Bloqueadas: ${cuenta('BLOQUEADA')}`,
                X, y + 9,
              );
            }
          }
        }

        // Pie con numeración en todas las páginas
        const rango = doc.bufferedPageRange();
        for (let i = 0; i < rango.count; i++) {
          doc.switchToPage(rango.start + i);
          doc.lineWidth(0.6).moveTo(X, 742).lineTo(X + W, 742).stroke('#C9C9C9');
          doc.font('Helvetica').fontSize(7.5).fillColor(CHAMPAN).text(NOMBRE, X, 748, { lineBreak: false });
          const pag = `Página ${i + 1} de ${rango.count}`;
          doc.text(pag, X + W - doc.widthOfString(pag), 748, { lineBreak: false });
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  /** PDF horizontal con el resumen y el detalle cronológico de los movimientos del sistema. */
  async generarPdfMovimientos(datos: DatosReporteMovimientos): Promise<Buffer> {
    const VERDE = '#1F3D33';
    const CHAMPAN = '#8A6A3F';
    const BORDE = '#E3CFAE';
    const CREMA = '#FAF5EE';
    const SECCION = '#F1E5D3';
    const TEXTO = '#1F2933';
    const NOMBRE = 'Reporte de movimientos del sistema · Control de habitaciones';
    // La versión completa va en horizontal por la tabla; la de solo resumen, en vertical como un documento.
    const vertical = !!datos.soloResumen;
    const LAYOUT = vertical ? 'portrait' : 'landscape';
    const X = vertical ? 54 : 33;
    const W = vertical ? 504 : 726;
    const ALTO = vertical ? 792 : 612;
    const LIMITE_Y = vertical ? 735 : 560;
    const ZONA = 'America/Hermosillo';
    const fmtFecha = (f: string) => f.split('-').reverse().join('/');
    const fmtFechaHora = (d: Date) =>
      new Date(d).toLocaleString('es-MX', {
        timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
      });
    // Nombres cortos para la columna Categoría; Helvetica no tiene la flecha →.
    const CORTO: Record<string, string> = {
      ESTADO: 'Estado', LIMPIEZA: 'Limpieza', INSPECCION: 'Inspección', REPARACION: 'Reparación',
      REPORTE: 'Reporte FR13-01', RESERVACION: 'Reservación', RECEPCION: 'Recepción',
      CONSULTA: 'Consulta API 15', INTEGRACION: 'Integración',
    };
    const limpio = (t: string) => (t || '').replace(/→/g, '->');

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ size: 'LETTER', layout: LAYOUT, margin: 0, bufferPages: true });
        const buffers: Buffer[] = [];
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));

        const encabezadoPagina = () => {
          doc.font('Helvetica-Bold').fontSize(9).fillColor(CHAMPAN).text(NOMBRE, X, 26, { lineBreak: false });
        };

        // ---------- Portada del reporte ----------
        encabezadoPagina();
        let y = 50;
        doc.rect(X, y, W, 62).fill(CREMA);
        doc.lineWidth(1).rect(X, y, W, 62).stroke(BORDE);
        doc.font('Helvetica-Bold').fontSize(15).fillColor(VERDE)
          .text('SIERRA MADRE HOTEL RESORT - HOSPEDAJE', X, y + 12, { width: W, align: 'center' });
        doc.font('Helvetica').fontSize(10).fillColor('#333333')
          .text(
            datos.soloResumen
              ? 'RESUMEN ESCRITO DE MOVIMIENTOS DEL SISTEMA CONTROL DE HABITACIONES'
              : 'REPORTE DE MOVIMIENTOS DEL SISTEMA CONTROL DE HABITACIONES',
            X, y + 32, { width: W, align: 'center' },
          );
        y += 74;

        const hIni = datos.horaDesde || '00:00';
        const hFin = datos.horaHasta || '23:59';
        const diaCompleto = hIni === '00:00' && hFin === '23:59';
        const periodo = diaCompleto
          ? datos.desde === datos.hasta
            ? fmtFecha(datos.desde)
            : `${fmtFecha(datos.desde)} al ${fmtFecha(datos.hasta)}`
          : datos.desde === datos.hasta
            ? `${fmtFecha(datos.desde)} de ${hIni} a ${hFin}`
            : `${fmtFecha(datos.desde)} ${hIni} al ${fmtFecha(datos.hasta)} ${hFin}`;
        const dato = (etq: string, val: string, x: number) => {
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor(TEXTO).text(etq, x, y, { continued: true })
            .font('Helvetica').text(` ${val}`, { lineBreak: false });
        };
        if (!datos.soloResumen) {
          dato('Periodo:', periodo, X);
          dato('Generado:', `${fmtFechaHora(datos.generadoEn)} (Hermosillo)`, X + 300);
          dato('Por:', datos.generadoPor || '—', X + 540);
          y += 22;
        }

        // Versión completa: tabla de resumen y detalle. La versión "solo resumen" pasa directo al texto.
        if (!datos.soloResumen) {
          // Resumen por categoría
          doc.rect(X, y, W, 20).fill(SECCION);
          doc.font('Helvetica-Bold').fontSize(9.5).fillColor(VERDE)
            .text(`RESUMEN · ${datos.total} movimientos`, X + 8, y + 6, { lineBreak: false });
          y += 20;
          const colsRes = 3;
          const anchoRes = W / colsRes;
          const filasRes = Math.ceil(datos.resumen.length / colsRes);
          datos.resumen.forEach((r, k) => {
            const cx = X + (k % colsRes) * anchoRes;
            const cy = y + Math.floor(k / colsRes) * 20;
            doc.lineWidth(0.7).rect(cx, cy, anchoRes, 20).stroke(BORDE);
            doc.font('Helvetica').fontSize(9).fillColor(TEXTO).text(r.nombre, cx + 8, cy + 6, { width: anchoRes - 50, lineBreak: false });
            doc.font('Helvetica-Bold').text(String(r.cantidad), cx + anchoRes - 40, cy + 6, { width: 32, align: 'right', lineBreak: false });
          });
          y += filasRes * 20 + 8;
          if (datos.truncado) {
            doc.font('Helvetica-Oblique').fontSize(8).fillColor('#B91C1C')
              .text('El periodo tiene demasiados registros: se muestran los primeros 5000 de cada tipo. Use un periodo más corto.', X, y);
            y += 14;
          }
          y += 6;

          // ---------- Detalle ----------
          const cols: Array<[string, number]> = [
            ['No.', 30], ['Fecha y hora', 82], ['Categoría', 72], ['Hab.', 36],
            ['Movimiento', 172], ['Detalle', 230], ['Responsable', 104],
          ];
          const encabezadoTabla = () => {
            doc.rect(X, y, W, 20).fill(VERDE);
            let cx = X;
            doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#FFFFFF');
            for (const [t, w] of cols) {
              doc.text(t, cx + 4, y + 6, { width: w - 8, lineBreak: false });
              cx += w;
            }
            y += 20;
          };
          encabezadoTabla();

          if (datos.movimientos.length === 0) {
            doc.font('Helvetica').fontSize(9).fillColor('#52525B')
              .text('No se registraron movimientos en este periodo.', X + 6, y + 6);
          }

          datos.movimientos.forEach((mv, k) => {
            const valores = [
              String(k + 1),
              fmtFechaHora(mv.fechaHora),
              CORTO[mv.categoria] || mv.categoria,
              mv.habitacion || '—',
              limpio(mv.accion),
              limpio(mv.detalle),
              limpio(mv.responsable),
            ];
            const alto = Math.max(
              16,
              ...valores.map((v, c) => {
                doc.font(c === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.8);
                return doc.heightOfString(v, { width: cols[c][1] - 8 }) + 8;
              }),
            );
            if (y + alto > LIMITE_Y) {
              doc.addPage({ size: 'LETTER', layout: LAYOUT, margin: 0 });
              encabezadoPagina();
              y = 44;
              encabezadoTabla();
            }
            if (k % 2 === 1) doc.rect(X, y, W, alto).fill('#FBF8F3');
            let cx = X;
            valores.forEach((v, c) => {
              doc.font(c === 4 ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.8).fillColor(TEXTO)
                .text(v, cx + 4, y + 4, { width: cols[c][1] - 8 });
              cx += cols[c][1];
            });
            doc.lineWidth(0.5).moveTo(X, y + alto).lineTo(X + W, y + alto).stroke(BORDE);
            y += alto;
          });
        }

        // ---------- Resumen escrito (en prosa, sin tabla) ----------
        if (datos.resumenEscrito?.length) {
          if (datos.soloResumen) {
            y += 8;
          } else {
            doc.addPage({ size: 'LETTER', layout: LAYOUT, margin: 0 });
            encabezadoPagina();
            y = 50;
            doc.font('Helvetica-Bold').fontSize(13).fillColor(VERDE).text('Resumen de los movimientos', X, y);
            y += 22;
            doc.lineWidth(1).moveTo(X, y).lineTo(X + W, y).stroke(BORDE);
            y += 14;
          }
          const TAM = vertical ? 10.5 : 10;
          const opciones = { width: W, align: 'justify' as const, lineGap: 3 };
          for (const parrafo of datos.resumenEscrito) {
            const texto = limpio(parrafo.texto);
            doc.font('Helvetica-Bold').fontSize(TAM + 1);
            const altoTitulo = doc.heightOfString(parrafo.titulo, { width: W });
            doc.font('Helvetica').fontSize(TAM);
            const altoTexto = doc.heightOfString(texto, opciones);
            // El subtítulo no se queda solo al final de una hoja.
            if (y + altoTitulo + Math.min(altoTexto, 40) > LIMITE_Y) {
              doc.addPage({ size: 'LETTER', layout: LAYOUT, margin: 0 });
              encabezadoPagina();
              y = 50;
            }
            doc.font('Helvetica-Bold').fontSize(TAM + 1).fillColor(VERDE).text(parrafo.titulo, X, y, { width: W });
            y += altoTitulo + 4;
            // El párrafo puede seguir en la hoja siguiente: se escribe por líneas que quepan.
            const palabras = texto.split(' ');
            let linea = '';
            const lineas: string[] = [];
            doc.font('Helvetica').fontSize(TAM);
            for (const pal of palabras) {
              const prueba = linea ? `${linea} ${pal}` : pal;
              if (doc.widthOfString(prueba) > W && linea) {
                lineas.push(linea);
                linea = pal;
              } else {
                linea = prueba;
              }
            }
            if (linea) lineas.push(linea);
            const altoLinea = doc.currentLineHeight() + 3;
            // Se escribe por bloques de líneas que caben en la hoja; cada bloque se justifica completo.
            let k = 0;
            while (k < lineas.length) {
              let caben = Math.floor((LIMITE_Y - y) / altoLinea);
              if (caben < 1) {
                doc.addPage({ size: 'LETTER', layout: LAYOUT, margin: 0 });
                encabezadoPagina();
                y = 50;
                caben = Math.floor((LIMITE_Y - y) / altoLinea);
              }
              const bloque = lineas.slice(k, k + caben).join(' ');
              doc.font('Helvetica').fontSize(TAM).fillColor(TEXTO).text(bloque, X, y, opciones);
              y += doc.heightOfString(bloque, opciones);
              k += caben;
            }
            y += 12;
          }
        }

        // Pie con numeración
        const rango = doc.bufferedPageRange();
        for (let i = 0; i < rango.count; i++) {
          doc.switchToPage(rango.start + i);
          doc.lineWidth(0.6).moveTo(X, ALTO - 36).lineTo(X + W, ALTO - 36).stroke('#C9C9C9');
          doc.font('Helvetica').fontSize(7.5).fillColor(CHAMPAN)
            .text(datos.soloResumen ? NOMBRE : `${NOMBRE} · ${periodo}`, X, ALTO - 30, { lineBreak: false });
          const pag = `Página ${i + 1} de ${rango.count}`;
          doc.text(pag, X + W - doc.widthOfString(pag), ALTO - 30, { lineBreak: false });
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }
}
