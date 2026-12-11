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
  async movimientos(@Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.servicio.movimientos({ desde, hasta });
  }

  @Get('movimientos/pdf')
  @ApiOperation({ summary: 'Reporte de movimientos en PDF' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD (por omisión, hoy)' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD (por omisión, igual a desde)' })
  @ApiProduces('application/pdf')
  async movimientosPdf(
    @Req() req: any,
    @Res() res: Response,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
  ) {
    const reporte = await this.servicio.movimientos({ desde, hasta });
    const buffer = await this.documentos.generarPdfMovimientos({
      ...reporte,
      generadoPor: req.user ? `${req.user.nombre} (${req.user.rol})` : '',
    });
    const nombre = `Movimientos_${reporte.desde}${reporte.hasta !== reporte.desde ? `_a_${reporte.hasta}` : ''}.pdf`;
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
