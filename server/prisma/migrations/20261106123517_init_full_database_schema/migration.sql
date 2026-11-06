-- CreateEnum
CREATE TYPE "Role" AS ENUM ('STUDENT', 'SYSTEM_OPERATOR', 'HUB_OPERATOR', 'MAINTENANCE_STAFF', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'INACTIVE');

-- CreateEnum
CREATE TYPE "HubStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "VehicleCategory" AS ENUM ('E_BIKE', 'E_MOPED', 'E_MOTORCYCLE');

-- CreateEnum
CREATE TYPE "VehicleStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'IN_USE', 'CHARGING', 'MAINTENANCE', 'RELOCATING', 'DECOMMISSIONED');

-- CreateEnum
CREATE TYPE "ConnectorType" AS ENUM ('AC_STANDARD_PLUG', 'TYPE_2', 'DC_FAST');

-- CreateEnum
CREATE TYPE "ConnectorStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'CHARGING', 'RESERVED', 'FAULTED');

-- CreateEnum
CREATE TYPE "SpaceAllocationType" AS ENUM ('SHARED_ONLY', 'PRIVATE_ONLY', 'FLEXIBLE');

-- CreateEnum
CREATE TYPE "ParkingSpaceStatus" AS ENUM ('AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "ChargingPointStatus" AS ENUM ('OPERATIONAL', 'FAULTED', 'OFFLINE', 'MAINTENANCE', 'AVAILABLE', 'OCCUPIED', 'CHARGING', 'RESERVED');

-- CreateEnum
CREATE TYPE "ReservationType" AS ENUM ('SHARED_VEHICLE', 'PRIVATE_PARKING', 'PRIVATE_CHARGING');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('ONGOING', 'COMPLETED', 'CANCELLED', 'INCIDENT');

-- CreateEnum
CREATE TYPE "ParkingSessionStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'OVERSTAY');

-- CreateEnum
CREATE TYPE "ChargingSessionStatus" AS ENUM ('CHARGING', 'COMPLETED', 'INTERRUPTED');

-- CreateEnum
CREATE TYPE "DispatchOrderStatus" AS ENUM ('PENDING', 'ASSIGNED', 'IN_TRANSIT', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "IncidentTargetType" AS ENUM ('VEHICLE', 'CHARGING_POINT', 'CONNECTOR', 'PARKING_SPACE');

-- CreateEnum
CREATE TYPE "IncidentSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IncidentStatus" AS ENUM ('REPORTED', 'INVESTIGATING', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "MaintenanceTaskStatus" AS ENUM ('ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MaintenanceBlockReason" AS ENUM ('WAITING_PARTS', 'WAITING_SPECIALIST', 'WEATHER', 'OTHER');

-- CreateEnum
CREATE TYPE "SimulationScenarioStatus" AS ENUM ('DRAFT', 'RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone_number" TEXT,
    "password_hash" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "student_id" TEXT,
    "role" "Role" NOT NULL DEFAULT 'STUDENT',
    "managed_hub_id" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hubs" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "address" TEXT,
    "total_parking_capacity" INTEGER NOT NULL DEFAULT 0,
    "status" "HubStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hubs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "VehicleCategory" NOT NULL DEFAULT 'E_BIKE',
    "battery_capacity_kwh" DOUBLE PRECISION NOT NULL,
    "max_range_km" DOUBLE PRECISION NOT NULL,
    "compatible_connector_type" "ConnectorType" NOT NULL DEFAULT 'AC_STANDARD_PLUG',
    "max_charging_power_kw" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicles" (
    "id" TEXT NOT NULL,
    "vehicle_type_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "plate_number" TEXT,
    "current_hub_id" TEXT,
    "current_parking_space_id" TEXT,
    "status" "VehicleStatus" NOT NULL DEFAULT 'AVAILABLE',
    "current_battery_soc" DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    "total_distance_km" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_spaces" (
    "id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "slot_number" TEXT NOT NULL,
    "allocation_type" "SpaceAllocationType" NOT NULL DEFAULT 'SHARED_ONLY',
    "allowed_vehicle_type" "VehicleCategory" NOT NULL DEFAULT 'E_MOTORCYCLE',
    "status" "ParkingSpaceStatus" NOT NULL DEFAULT 'AVAILABLE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parking_spaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charging_points" (
    "id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "model" TEXT,
    "max_power_kw" DOUBLE PRECISION NOT NULL,
    "status" "ChargingPointStatus" NOT NULL DEFAULT 'OPERATIONAL',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charging_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charging_connectors" (
    "id" TEXT NOT NULL,
    "charging_point_id" TEXT NOT NULL,
    "parking_space_id" TEXT,
    "connector_number" INTEGER NOT NULL,
    "connector_type" "ConnectorType" NOT NULL DEFAULT 'AC_STANDARD_PLUG',
    "max_output_power_kw" DOUBLE PRECISION NOT NULL,
    "status" "ConnectorStatus" NOT NULL DEFAULT 'AVAILABLE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charging_connectors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_reservations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "pickup_hub_id" TEXT NOT NULL,
    "destination_hub_id" TEXT NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_reservations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "parking_space_id" TEXT NOT NULL,
    "vehicle_category" "VehicleCategory" NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parking_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charging_reservations" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "vehicle_id" TEXT,
    "hub_id" TEXT NOT NULL,
    "connector_id" TEXT NOT NULL,
    "applied_policy_id" TEXT,
    "allocated_power_kw" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "status" "ReservationStatus" NOT NULL DEFAULT 'PENDING',
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charging_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "smart_charging_policies" (
    "id" TEXT NOT NULL,
    "hub_id" TEXT,
    "name" TEXT NOT NULL,
    "parameters" JSONB NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "smart_charging_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trips" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "vehicle_id" TEXT,
    "reservation_id" TEXT NOT NULL,
    "start_hub_id" TEXT NOT NULL,
    "start_parking_space_id" TEXT NOT NULL,
    "start_time" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "start_battery_soc" DOUBLE PRECISION NOT NULL,
    "end_hub_id" TEXT,
    "end_parking_space_id" TEXT,
    "end_time" TIMESTAMP(3),
    "end_battery_soc" DOUBLE PRECISION,
    "distance_km" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "status" "TripStatus" NOT NULL DEFAULT 'ONGOING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "parking_sessions" (
    "id" TEXT NOT NULL,
    "parking_reservation_id" TEXT NOT NULL,
    "check_in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "check_out_at" TIMESTAMP(3),
    "status" "ParkingSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "parking_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "charging_sessions" (
    "id" TEXT NOT NULL,
    "charging_reservation_id" TEXT NOT NULL,
    "check_in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "check_out_at" TIMESTAMP(3),
    "total_energy_kwh" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "status" "ChargingSessionStatus" NOT NULL DEFAULT 'CHARGING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charging_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_orders" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "from_hub_id" TEXT NOT NULL,
    "to_hub_id" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "assigned_to" TEXT,
    "status" "DispatchOrderStatus" NOT NULL DEFAULT 'PENDING',
    "scheduled_departure" TIMESTAMP(3) NOT NULL,
    "actual_departure" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispatch_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_order_items" (
    "id" TEXT NOT NULL,
    "dispatch_order_id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispatch_order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidents" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "reporter_id" TEXT NOT NULL,
    "assigned_to" TEXT,
    "target_type" "IncidentTargetType" NOT NULL,
    "vehicle_id" TEXT,
    "charging_point_id" TEXT,
    "connector_id" TEXT,
    "parking_space_id" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "images" JSONB,
    "severity" "IncidentSeverity" NOT NULL DEFAULT 'MEDIUM',
    "status" "IncidentStatus" NOT NULL DEFAULT 'REPORTED',
    "reported_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "assigned_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "resolution_result" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_tasks" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "severity" "IncidentSeverity" NOT NULL,
    "status" "MaintenanceTaskStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assigned_to" TEXT NOT NULL,
    "assigned_by" TEXT NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMP(3),
    "started_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "block" JSONB,
    "result" JSONB,
    "activity" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_teams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hub_ids" JSONB NOT NULL,
    "member_ids" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "simulation_scenarios" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "baseline_timestamp" TIMESTAMP(3) NOT NULL,
    "status" "SimulationScenarioStatus" NOT NULL DEFAULT 'DRAFT',
    "parameters" JSONB NOT NULL,
    "results" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "simulation_scenarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_telemetry_logs" (
    "id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "trip_id" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "speed_kmh" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "current_battery_soc" DOUBLE PRECISION NOT NULL,
    "is_charging" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "vehicle_telemetry_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hub_state_logs" (
    "id" TEXT NOT NULL,
    "hub_id" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "occupied_parking_slots" INTEGER NOT NULL DEFAULT 0,
    "available_vehicles_count" INTEGER NOT NULL DEFAULT 0,
    "active_charging_power_kw" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "grid_load_percentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,

    CONSTRAINT "hub_state_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_student_id_key" ON "users"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_code_key" ON "vehicles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "vehicles_current_parking_space_id_key" ON "vehicles"("current_parking_space_id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_spaces_hub_id_slot_number_key" ON "parking_spaces"("hub_id", "slot_number");

-- CreateIndex
CREATE UNIQUE INDEX "charging_points_hub_id_code_key" ON "charging_points"("hub_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "charging_connectors_charging_point_id_connector_number_key" ON "charging_connectors"("charging_point_id", "connector_number");

-- CreateIndex
CREATE UNIQUE INDEX "trips_reservation_id_key" ON "trips"("reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "parking_sessions_parking_reservation_id_key" ON "parking_sessions"("parking_reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "charging_sessions_charging_reservation_id_key" ON "charging_sessions"("charging_reservation_id");

-- CreateIndex
CREATE UNIQUE INDEX "dispatch_orders_code_key" ON "dispatch_orders"("code");

-- CreateIndex
CREATE UNIQUE INDEX "dispatch_order_items_dispatch_order_id_vehicle_id_key" ON "dispatch_order_items"("dispatch_order_id", "vehicle_id");

-- CreateIndex
CREATE UNIQUE INDEX "incidents_code_key" ON "incidents"("code");

-- CreateIndex
CREATE UNIQUE INDEX "simulation_scenarios_code_key" ON "simulation_scenarios"("code");

-- CreateIndex
CREATE INDEX "vehicle_telemetry_logs_vehicle_id_timestamp_idx" ON "vehicle_telemetry_logs"("vehicle_id", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "hub_state_logs_hub_id_timestamp_idx" ON "hub_state_logs"("hub_id", "timestamp" DESC);

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_managed_hub_id_fkey" FOREIGN KEY ("managed_hub_id") REFERENCES "hubs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_current_hub_id_fkey" FOREIGN KEY ("current_hub_id") REFERENCES "hubs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_current_parking_space_id_fkey" FOREIGN KEY ("current_parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_spaces" ADD CONSTRAINT "parking_spaces_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_points" ADD CONSTRAINT "charging_points_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_connectors" ADD CONSTRAINT "charging_connectors_charging_point_id_fkey" FOREIGN KEY ("charging_point_id") REFERENCES "charging_points"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_connectors" ADD CONSTRAINT "charging_connectors_parking_space_id_fkey" FOREIGN KEY ("parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_reservations" ADD CONSTRAINT "vehicle_reservations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_reservations" ADD CONSTRAINT "vehicle_reservations_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_reservations" ADD CONSTRAINT "vehicle_reservations_pickup_hub_id_fkey" FOREIGN KEY ("pickup_hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_reservations" ADD CONSTRAINT "vehicle_reservations_destination_hub_id_fkey" FOREIGN KEY ("destination_hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reservations" ADD CONSTRAINT "parking_reservations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reservations" ADD CONSTRAINT "parking_reservations_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_reservations" ADD CONSTRAINT "parking_reservations_parking_space_id_fkey" FOREIGN KEY ("parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "charging_connectors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_reservations" ADD CONSTRAINT "charging_reservations_applied_policy_id_fkey" FOREIGN KEY ("applied_policy_id") REFERENCES "smart_charging_policies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "smart_charging_policies" ADD CONSTRAINT "smart_charging_policies_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "vehicle_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_start_hub_id_fkey" FOREIGN KEY ("start_hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_end_hub_id_fkey" FOREIGN KEY ("end_hub_id") REFERENCES "hubs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_start_parking_space_id_fkey" FOREIGN KEY ("start_parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_end_parking_space_id_fkey" FOREIGN KEY ("end_parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "parking_sessions" ADD CONSTRAINT "parking_sessions_parking_reservation_id_fkey" FOREIGN KEY ("parking_reservation_id") REFERENCES "parking_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charging_sessions" ADD CONSTRAINT "charging_sessions_charging_reservation_id_fkey" FOREIGN KEY ("charging_reservation_id") REFERENCES "charging_reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_orders" ADD CONSTRAINT "dispatch_orders_from_hub_id_fkey" FOREIGN KEY ("from_hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_orders" ADD CONSTRAINT "dispatch_orders_to_hub_id_fkey" FOREIGN KEY ("to_hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_orders" ADD CONSTRAINT "dispatch_orders_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_orders" ADD CONSTRAINT "dispatch_orders_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_order_items" ADD CONSTRAINT "dispatch_order_items_dispatch_order_id_fkey" FOREIGN KEY ("dispatch_order_id") REFERENCES "dispatch_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_order_items" ADD CONSTRAINT "dispatch_order_items_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_charging_point_id_fkey" FOREIGN KEY ("charging_point_id") REFERENCES "charging_points"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "charging_connectors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_parking_space_id_fkey" FOREIGN KEY ("parking_space_id") REFERENCES "parking_spaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_tasks" ADD CONSTRAINT "maintenance_tasks_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "simulation_scenarios" ADD CONSTRAINT "simulation_scenarios_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_telemetry_logs" ADD CONSTRAINT "vehicle_telemetry_logs_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hub_state_logs" ADD CONSTRAINT "hub_state_logs_hub_id_fkey" FOREIGN KEY ("hub_id") REFERENCES "hubs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
