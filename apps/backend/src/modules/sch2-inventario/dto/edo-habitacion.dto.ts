import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export enum TipoMovimiento {
  CHECKIN = 'CHECKIN',
  CHECKOUT = 'CHECKOUT',
}

/** Interface 14 EdoHabitacion (matriz de conectividad): Recepción (CIO) -> Control de Habitaciones (HAB). */
export class EdoHabitacionDto {
  @ApiProperty({ enum: TipoMovimiento, example: TipoMovimiento.CHECKIN, description: 'Tipo de movimiento' })
  @IsEnum(TipoMovimiento, { message: 'tipoMovimiento debe ser CHECKIN o CHECKOUT.' })
  tipoMovimiento: TipoMovimiento;

  @ApiProperty({ example: 'RES-2026-000123', description: 'Folio de reserva' })
  @IsString()
  @IsNotEmpty()
  folioReserva: string;

  @ApiProperty({ example: '2026-11-23', description: 'Fecha de entrada (AAAA-MM-DD)' })
  @IsDateString()
  fechaEntrada: string;

  @ApiProperty({ example: '2026-11-26', description: 'Fecha de salida (AAAA-MM-DD)' })
  @IsDateString()
  fechaSalida: string;

  // Opcional y oculto en Swagger: si aparece en el ejemplo con un valor fijo, cada "Try it out" repite el
  // mismo idMensaje y, por idempotencia, la llamada ya no cambia el estado. Se documenta en la guía de APIs.
  @ApiHideProperty()
  @IsOptional()
  @IsUUID('4')
  idMensaje?: string;
}
