-- AlterEnum
BEGIN;
CREATE TYPE "ChargingSessionStatus_new" AS ENUM ('CHARGING', 'COMPLETED');
ALTER TABLE "public"."charging_sessions" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "charging_sessions" ALTER COLUMN "status" TYPE "ChargingSessionStatus_new" USING ("status"::text::"ChargingSessionStatus_new");
ALTER TYPE "ChargingSessionStatus" RENAME TO "ChargingSessionStatus_old";
ALTER TYPE "ChargingSessionStatus_new" RENAME TO "ChargingSessionStatus";
DROP TYPE "public"."ChargingSessionStatus_old";
ALTER TABLE "charging_sessions" ALTER COLUMN "status" SET DEFAULT 'CHARGING';
COMMIT;

-- AlterEnum
BEGIN;
CREATE TYPE "ParkingSessionStatus_new" AS ENUM ('PARKED', 'COMPLETED');
ALTER TABLE "public"."parking_sessions" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "parking_sessions" ALTER COLUMN "status" TYPE "ParkingSessionStatus_new" USING ("status"::text::"ParkingSessionStatus_new");
ALTER TYPE "ParkingSessionStatus" RENAME TO "ParkingSessionStatus_old";
ALTER TYPE "ParkingSessionStatus_new" RENAME TO "ParkingSessionStatus";
DROP TYPE "public"."ParkingSessionStatus_old";
ALTER TABLE "parking_sessions" ALTER COLUMN "status" SET DEFAULT 'PARKED';
COMMIT;

-- AlterTable
ALTER TABLE "charging_points" ADD COLUMN     "parking_space_id" TEXT;

-- AlterTable
ALTER TABLE "charging_reservations" ADD COLUMN     "battery_start" INTEGER,
ADD COLUMN     "booking_code" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "leave_by" TEXT,
ADD COLUMN     "parking_reservation_id" TEXT,
ADD COLUMN     "port" INTEGER,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'MY_EV',
ADD COLUMN     "target_battery" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN     "timezone_offset" TEXT,
ADD COLUMN     "vehicle_label" TEXT,
ALTER COLUMN "status" SET DEFAULT 'CONFIRMED';

-- AlterTable
ALTER TABLE "charging_sessions" DROP COLUMN "check_in_at",
DROP COLUMN "check_out_at",
ADD COLUMN     "current_battery" INTEGER,
ADD COLUMN     "ended_at" TIMESTAMPTZ(3),
ADD COLUMN     "final_battery" INTEGER,
ADD COLUMN     "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "status" SET DEFAULT 'CHARGING';

-- AlterTable
ALTER TABLE "parking_reservations" ADD COLUMN     "booking_code" TEXT,
ADD COLUMN     "cancelled_at" TIMESTAMPTZ(3),
ADD COLUMN     "timezone_offset" TEXT,
ALTER COLUMN "status" SET DEFAULT 'CONFIRMED';

-- AlterTable
ALTER TABLE "parking_sessions" ALTER COLUMN "status" SET DEFAULT 'PARKED';

-- AlterTable
ALTER TABLE "parking_spaces" ADD COLUMN     "has_charging" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "blocked_until" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "charging_points_parking_space_id_key" ON "charging_points"("parking_space_id");

-- CreateIndex
CREATE UNIQUE INDEX "charging_reservations_booking_code_key" ON "charging_reservations"("booking_code");

-- CreateIndex
CREATE UNIQUE INDEX "parking_reservations_booking_code_key" ON "parking_reservations"("booking_code");

-- AddForeignKey
ALTER TABLE "charging_points" ADD CONSTRAINT "charging_points_parking_space_id_fkey" FOREIGN KEY ("parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_parking_reservation_id_fkey" FOREIGN KEY ("parking_reservation_id") REFERENCES "parking_reservations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
