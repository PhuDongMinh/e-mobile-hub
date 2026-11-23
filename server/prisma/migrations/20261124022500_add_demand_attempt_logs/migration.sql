-- CreateTable
CREATE TABLE IF NOT EXISTS "demand_attempt_logs" (
    "id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "destination_hub_id" TEXT,
    "user_id" TEXT,
    "service_type" "ReservationType" NOT NULL,
    "vehicle_category" "VehicleCategory" NOT NULL DEFAULT 'E_BIKE',
    "allocation_type" "SpaceAllocationType",
    "charging_source" TEXT,
    "outcome" TEXT NOT NULL DEFAULT 'REJECTED_RESOURCE',
    "reason_code" TEXT,
    "checked_in" BOOLEAN NOT NULL DEFAULT false,
    "duration_minutes" INTEGER NOT NULL DEFAULT 0,
    "charge_duration_minutes" INTEGER NOT NULL DEFAULT 0,
    "is_synthetic" BOOLEAN NOT NULL DEFAULT false,
    "timestamp" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "demand_attempt_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "demand_attempt_logs_hub_id_timestamp_idx" ON "demand_attempt_logs"("hub_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "demand_attempt_logs_service_type_outcome_timestamp_idx" ON "demand_attempt_logs"("service_type", "outcome", "timestamp" DESC);

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'demand_attempt_logs_hub_id_fkey'
    ) THEN
        ALTER TABLE "demand_attempt_logs"
        ADD CONSTRAINT "demand_attempt_logs_hub_id_fkey"
        FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
