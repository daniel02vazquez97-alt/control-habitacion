-- CreateTable
CREATE TABLE "RegistroDisponibilidad" (
    "id" TEXT NOT NULL,
    "fechaHora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evento" TEXT NOT NULL,
    "origen" TEXT NOT NULL,
    "folioReserva" TEXT,
    "habitacionId" TEXT,
    "noHabitacion" TEXT,
    "estadoHabitacion" TEXT NOT NULL,
    "fechaEntrada" DATE NOT NULL,
    "fechaSalida" DATE NOT NULL,
    "disponibles" INTEGER NOT NULL,
    "ocupadas" INTEGER NOT NULL,
    "bloqueadas" INTEGER NOT NULL,
    "total" INTEGER NOT NULL,

    CONSTRAINT "RegistroDisponibilidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RegistroDisponibilidad_fechaHora_idx" ON "RegistroDisponibilidad"("fechaHora");

-- CreateIndex
CREATE INDEX "RegistroDisponibilidad_noHabitacion_idx" ON "RegistroDisponibilidad"("noHabitacion");

-- CreateIndex
CREATE INDEX "RegistroDisponibilidad_folioReserva_idx" ON "RegistroDisponibilidad"("folioReserva");
