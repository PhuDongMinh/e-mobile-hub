-- AlterTable
ALTER TABLE "hubs" ADD COLUMN "max_hub_power_kw" DOUBLE PRECISION NOT NULL DEFAULT 40.0;

-- AlterTable
ALTER TABLE "charging_reservations" DROP COLUMN IF EXISTS "leave_by",
ADD COLUMN "is_forced" BOOLEAN NOT NULL DEFAULT false;
