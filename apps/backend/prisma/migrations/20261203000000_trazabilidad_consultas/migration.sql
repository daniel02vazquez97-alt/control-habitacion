-- CreateTable
CREATE TABLE "ConsultaDisponibilidad" (
    "id" TEXT NOT NULL,
    "fechaHora" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "equipo" TEXT,
    "ip" TEXT,
    "agente" TEXT,
    "parametros" JSONB NOT NULL,
    "fechaEntrada" DATE,
    "fechaSalida" DATE,
    "disponibles" INTEGER NOT NULL,
    "ocupadas" INTEGER NOT NULL,
    "bloqueadas" INTEGER NOT NULL,
    "detalle" JSONB NOT NULL,

    CONSTRAINT "ConsultaDisponibilidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConsultaDisponibilidad_fechaHora_idx" ON "ConsultaDisponibilidad"("fechaHora");

-- CreateIndex
CREATE INDEX "ConsultaDisponibilidad_fechaEntrada_fechaSalida_idx" ON "ConsultaDisponibilidad"("fechaEntrada", "fechaSalida");

-- CreateIndex
CREATE INDEX "ConsultaDisponibilidad_equipo_idx" ON "ConsultaDisponibilidad"("equipo");
