-- CreateIndex
CREATE INDEX "charging_reservations_charging_point_id_status_start_time_e_idx" ON "charging_reservations"("charging_point_id", "status", "start_time", "end_time");

-- CreateIndex
CREATE INDEX "charging_reservations_hub_id_source_status_idx" ON "charging_reservations"("hub_id", "source", "status");

-- CreateIndex
CREATE INDEX "charging_reservations_parking_reservation_id_status_idx" ON "charging_reservations"("parking_reservation_id", "status");

-- CreateIndex
CREATE INDEX "charging_reservations_user_id_status_updated_at_idx" ON "charging_reservations"("user_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "parking_reservations_hub_id_status_start_time_end_time_idx" ON "parking_reservations"("hub_id", "status", "start_time", "end_time");

-- CreateIndex
CREATE INDEX "parking_reservations_parking_space_id_status_start_time_end_idx" ON "parking_reservations"("parking_space_id", "status", "start_time", "end_time");

-- CreateIndex
CREATE INDEX "parking_reservations_user_id_status_updated_at_idx" ON "parking_reservations"("user_id", "status", "updated_at");
