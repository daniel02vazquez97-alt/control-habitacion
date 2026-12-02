import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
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
  constructor(private readonly servicio: Sch10TrazabilidadService) {}

  @Get('habitaciones/:noHabitacion')
  @ApiOperation({ summary: 'Línea de tiempo de una habitación y lo que se informó de ella para una fecha' })
  @ApiQuery({ name: 'fecha', required: false, description: 'AAAA-MM-DD (por omisión, hoy)' })
  async habitacion(@Param('noHabitacion') noHabitacion: string, @Query('fecha') fecha?: string) {
    return this.servicio.habitacion(noHabitacion, fecha);
  }

  @Get('consultas')
  @ApiOperation({ summary: 'Bitácora de consultas a la API 15 (quién preguntó y qué se le respondió)' })
  @ApiQuery({ name: 'equipo', required: false })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD' })
  @ApiQuery({ name: 'limite', required: false, type: Number })
  async consultas(
    @Query('equipo') equipo?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('limite') limite?: number,
  ) {
    return this.servicio.consultas({ equipo, desde, hasta, limite });
  }
}
