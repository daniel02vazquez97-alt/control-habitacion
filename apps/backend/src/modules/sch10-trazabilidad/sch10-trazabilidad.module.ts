import { Module } from '@nestjs/common';
import { Sch2InventarioModule } from '../sch2-inventario/sch2-inventario.module';
import { Sch10TrazabilidadController } from './sch10-trazabilidad.controller';
import { Sch10TrazabilidadService } from './sch10-trazabilidad.service';

@Module({
  imports: [Sch2InventarioModule],
  controllers: [Sch10TrazabilidadController],
  providers: [Sch10TrazabilidadService],
})
export class Sch10TrazabilidadModule {}
