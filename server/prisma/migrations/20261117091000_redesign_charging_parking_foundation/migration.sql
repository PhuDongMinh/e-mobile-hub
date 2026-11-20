-- CreateEnum
CREATE TYPE "ParkingReservationOrigin" AS ENUM ('DIRECT_PARKING', 'CHARGING_BUNDLE');

-- AlterTable
ALTER TABLE "charging_reservations" ALTER COLUMN "target_battery" DROP NOT NULL,
ALTER COLUMN "target_battery" DROP DEFAULT;

-- AlterTable
ALTER TABLE "parking_reservations" ADD COLUMN     "charging_requested" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "origin" "ParkingReservationOrigin" NOT NULL DEFAULT 'DIRECT_PARKING';

-- AlterTable
ALTER TABLE "parking_spaces" DROP COLUMN "has_charging";

-- CreateIndex (Partial Unique Index: at most 1 active ChargingReservation per ParkingReservation)
CREATE UNIQUE INDEX "uq_active_charging_per_parking"
ON "charging_reservations" ("parking_reservation_id")
WHERE "parking_reservation_id" IS NOT NULL
  AND "status" IN ('PENDING', 'CONFIRMED', 'CHECKED_IN');
