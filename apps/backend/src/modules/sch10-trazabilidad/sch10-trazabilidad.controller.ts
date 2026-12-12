import { Controller, Get, Param, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Sch8DocumentosService } from '../sch8-documentos/sch8-documentos.service';
import { AuthGuard } from '@nestjs/passport';
import { RolEmpleado } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Sch10TrazabilidadService } from './sch10-trazabilidad.service';

@ApiTags('SCH-10 Trazabilidad')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(RolEmpleado.GERENTE, RolEmpleado.SUPERVISOR)
@Controller('trazabilidad')
export class Sch10TrazabilidadController {
  constructor(
    private readonly servicio: Sch10TrazabilidadService,
    private readonly documentos: Sch8DocumentosService,
  ) {}

  @Get('movimientos')
  @ApiOperation({ summary: 'Reporte de movimientos: todo lo que se hizo en el sistema en un periodo' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD (por omisión, hoy)' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD (por omisión, igual a desde)' })
  @ApiQuery({ name: 'horaDesde', required: false, description: 'HH:MM, hora de Hermosillo (por omisión, 00:00)' })
  @ApiQuery({ name: 'horaHasta', required: false, description: 'HH:MM, hora de Hermosillo (por omisión, 23:59)' })
  async movimientos(
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('horaDesde') horaDesde?: string,
    @Query('horaHasta') horaHasta?: string,
  ) {
    return this.servicio.movimientos({ desde, hasta, horaDesde, horaHasta });
  }

  @Get('movimientos/pdf')
  @ApiOperation({ summary: 'Reporte de movimientos en PDF (con soloResumen=true, solo el resumen escrito)' })
  @ApiQuery({ name: 'soloResumen', required: false, type: Boolean, description: 'true: solo el resumen escrito, sin tablas' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD (por omisión, hoy)' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD (por omisión, igual a desde)' })
  @ApiQuery({ name: 'horaDesde', required: false, description: 'HH:MM, hora de Hermosillo (por omisión, 00:00)' })
  @ApiQuery({ name: 'horaHasta', required: false, description: 'HH:MM, hora de Hermosillo (por omisión, 23:59)' })
  @ApiProduces('application/pdf')
  async movimientosPdf(
    @Req() req: any,
    @Res() res: Response,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('horaDesde') horaDesde?: string,
    @Query('horaHasta') horaHasta?: string,
    @Query('soloResumen') soloResumen?: string,
  ) {
    const reporte = await this.servicio.movimientos({ desde, hasta, horaDesde, horaHasta });
    const resumenSolo = soloResumen === 'true' || soloResumen === '1';
    const buffer = await this.documentos.generarPdfMovimientos({
      ...reporte,
      soloResumen: resumenSolo,
      generadoPor: req.user ? `${req.user.nombre} (${req.user.rol})` : '',
    });
    const diaCompleto = reporte.horaDesde === '00:00' && reporte.horaHasta === '23:59';
    const nombre = `${resumenSolo ? 'ResumenMovimientos' : 'Movimientos'}_${reporte.desde}${reporte.hasta !== reporte.desde ? `_a_${reporte.hasta}` : ''}${
      diaCompleto ? '' : `_${reporte.horaDesde.replace(':', '')}-${reporte.horaHasta.replace(':', '')}`
    }.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }

  @Get('habitaciones/:noHabitacion')
  @ApiOperation({ summary: 'Línea de tiempo de una habitación y lo que se informó de ella para una fecha' })
  @ApiQuery({ name: 'fecha', required: false, description: 'AAAA-MM-DD (por omisión, hoy)' })
  async habitacion(@Param('noHabitacion') noHabitacion: string, @Query('fecha') fecha?: string) {
    return this.servicio.habitacion(noHabitacion, fecha);
  }

  @Get('consultas')
  @ApiOperation({ summary: 'Bitácora de consultas a la API 15 (quién preguntó y qué se le respondió)' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD' })
  @ApiQuery({ name: 'limite', required: false, type: Number })
  async consultas(
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('limite') limite?: number,
  ) {
    return this.servicio.consultas({ desde, hasta, limite });
  }
}
