-- CreateTable
CREATE TABLE "ReservaExterna" (
    "id" TEXT NOT NULL,
    "folioReserva" TEXT NOT NULL,
    "huesped" TEXT,
    "fechaEntrada" DATE NOT NULL,
    "fechaSalida" DATE NOT NULL,
    "tipoHabitacion" TEXT NOT NULL,
    "numeroPersonas" INTEGER,
    "estatus" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "enFuente" BOOLEAN NOT NULL DEFAULT true,
    "primeraSincronizacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimaSincronizacion" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReservaExterna_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReservaExterna_folioReserva_key" ON "ReservaExterna"("folioReserva");

-- CreateIndex
CREATE INDEX "ReservaExterna_fechaEntrada_fechaSalida_idx" ON "ReservaExterna"("fechaEntrada", "fechaSalida");

-- CreateIndex
CREATE INDEX "ReservaExterna_tipoHabitacion_idx" ON "ReservaExterna"("tipoHabitacion");
