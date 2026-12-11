import { Module } from '@nestjs/common';
import { Sch2InventarioModule } from '../sch2-inventario/sch2-inventario.module';
import { Sch8DocumentosModule } from '../sch8-documentos/sch8-documentos.module';
import { Sch10TrazabilidadController } from './sch10-trazabilidad.controller';
import { Sch10TrazabilidadService } from './sch10-trazabilidad.service';

@Module({
  imports: [Sch2InventarioModule, Sch8DocumentosModule],
  controllers: [Sch10TrazabilidadController],
  providers: [Sch10TrazabilidadService],
})
export class Sch10TrazabilidadModule {}
