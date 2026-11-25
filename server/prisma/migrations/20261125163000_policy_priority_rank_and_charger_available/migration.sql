-- Add manual index ordering rank for SmartChargingPolicy
ALTER TABLE "smart_charging_policies" ADD COLUMN "priority_rank" INTEGER;

UPDATE "smart_charging_policies" SET "priority_rank" = 999 WHERE "id" = 'POL-001';

WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "updated_at" DESC, "id" ASC) AS rn
  FROM "smart_charging_policies"
  WHERE "is_active" = true AND "id" <> 'POL-001' AND "priority_rank" IS NULL
)
UPDATE "smart_charging_policies" AS p
SET "priority_rank" = ranked.rn
FROM ranked
WHERE p."id" = ranked.id;

-- Standardize ChargingPointStatus idle state from OPERATIONAL to AVAILABLE
ALTER TABLE "charging_points" ALTER COLUMN "status" SET DEFAULT 'AVAILABLE';
UPDATE "charging_points" SET "status" = 'AVAILABLE' WHERE "status" = 'OPERATIONAL';
