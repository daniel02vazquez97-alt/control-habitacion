import { Controller, Get, Post, Query, Res, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiResponse, ApiQuery, ApiProduces } from '@nestjs/swagger';
import { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { RolEmpleado } from '@prisma/client';
import { Sch1TurnoService } from './sch1-turno.service';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';

@ApiTags('SCH-1 Programación de Turno')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('turno')
export class Sch1TurnoController {
  constructor(private readonly turnoService: Sch1TurnoService) {}

  @Post('disparar-reporte-inicial')
  @HttpCode(HttpStatus.OK)
  @Roles(RolEmpleado.SUPERVISOR, RolEmpleado.GERENTE)
  @ApiOperation({ summary: 'Disparar manualmente el reporte inicial de turno hacia Reservaciones' })
  @ApiResponse({ status: 200, description: 'Reporte inicial generado y enviado a Reservaciones' })
  async dispararManualmente(@CurrentUser() user: any) {
    return this.turnoService.ejecutarReporteInicialTurno(user?.id);
  }

  @Get('reporte-inicial/pdf')
  @Roles(RolEmpleado.SUPERVISOR, RolEmpleado.GERENTE)
  @ApiOperation({ summary: 'Descargar en PDF un reporte inicial de turno (sin folio: el más reciente)' })
  @ApiQuery({ name: 'noReporte', required: false, example: 'FR13-01-2026-00001' })
  @ApiProduces('application/pdf')
  async descargarPdf(@Query('noReporte') noReporte: string | undefined, @Res() res: Response) {
    const { buffer, nombreArchivo } = await this.turnoService.obtenerPdfReporteInicial(noReporte || undefined);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`);
    res.setHeader('Content-Length', buffer.length);
    res.end(buffer);
  }
}
