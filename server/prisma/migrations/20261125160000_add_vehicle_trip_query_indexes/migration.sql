-- CreateIndex
CREATE INDEX "vehicles_current_hub_id_status_idx" ON "vehicles"("current_hub_id", "status");

-- CreateIndex
CREATE INDEX "vehicle_reservations_user_id_status_idx" ON "vehicle_reservations"("user_id", "status");

-- CreateIndex
CREATE INDEX "vehicle_reservations_vehicle_id_status_idx" ON "vehicle_reservations"("vehicle_id", "status");

-- CreateIndex
CREATE INDEX "trips_user_id_status_idx" ON "trips"("user_id", "status");

-- CreateIndex
CREATE INDEX "trips_vehicle_id_status_idx" ON "trips"("vehicle_id", "status");

