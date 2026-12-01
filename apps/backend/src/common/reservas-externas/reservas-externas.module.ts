import { Global, Module } from '@nestjs/common';
import { ReservasExternasService } from './reservas-externas.service';

/** Cliente de la API de Gestión de Reservas (Equipo 3). Global para usarlo en inventario y reservaciones. */
@Global()
@Module({
  providers: [ReservasExternasService],
  exports: [ReservasExternasService],
})
export class ReservasExternasModule {}
