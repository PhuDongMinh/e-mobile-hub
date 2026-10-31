export enum HubStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  MAINTENANCE = 'MAINTENANCE'
}

export enum VehicleCategory {
  E_BIKE = 'E_BIKE',                 // Electric bike
  E_MOPED = 'E_MOPED',               // UPDATE
  E_MOTORCYCLE = 'E_MOTORCYCLE'      // Electric motorcycle
}

export enum SpaceAllocationType {
  SHARED_ONLY = 'SHARED_ONLY',       // Exclusive for shared system vehicles
  PRIVATE_ONLY = 'PRIVATE_ONLY',     // Reserved for private student parking
  FLEXIBLE = 'FLEXIBLE'              // Flexible allocation based on dispatch needs
}

export enum ParkingSpaceStatus {
  AVAILABLE = 'AVAILABLE',           // Space is empty
  OCCUPIED = 'OCCUPIED',             // Vehicle currently parked
  RESERVED = 'RESERVED',             // Booked in advance
  MAINTENANCE = 'MAINTENANCE'        // Under maintenance / faulty
}

// UPDATE: Merge enum ConnectorType with ChargingPointStatus
export enum ChargingPointStatus {
  OPERATIONAL = 'OPERATIONAL',       // Sống n
  FAULTED = 'FAULTED',               // Hư hỏng phần cứng
  OFFLINE = 'OFFLINE',               // Mất mạng
  MAINTENANCE = 'MAINTENANCE',       // Đang bảo trì

  AVAILABLE = 'AVAILABLE',           // Rảnh
  OCCUPIED = 'OCCUPIED',             // Đã cắm cáp nhưng chưa sạc
  CHARGING = 'CHARGING',             // Đang sạc
  RESERVED = 'RESERVED'              // Đang bị giữ chỗ
}

// UPDATE: Remove enum ConnectorStatus 

export enum VehicleStatus {
  AVAILABLE = 'AVAILABLE',           // Ready for rental
  RESERVED = 'RESERVED',             // Booked by a user
  IN_USE = 'IN_USE',                 // Currently in a trip
  CHARGING = 'CHARGING',             // Plugged in at a hub
  MAINTENANCE = 'MAINTENANCE',       // Faulty or awaiting repair
  RELOCATING = 'RELOCATING',         // Being dispatched between hubs
  UNAVAILABLE = 'UNAVAILABLE'              // Decommissioned or private vehicle not checked in
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',                 // Normal operation
  SUSPENDED = 'SUSPENDED',           // Temporarily locked due to violations
  // UPDATE: Removed PENDING_VERIFICATION
  INACTIVE = 'INACTIVE'              // Deactivated
}

export enum Role {
  STUDENT = 'STUDENT',
  SYSTEM_OPERATOR = 'SYSTEM_OPERATOR',
  HUB_OPERATOR = 'HUB_OPERATOR',
  MAINTENANCE_STAFF = 'MAINTENANCE_STAFF'
}

export enum ReservationType {
  SHARED_VEHICLE = 'SHARED_VEHICLE',     // Booking a shared vehicle
  PRIVATE_PARKING = 'PRIVATE_PARKING',   // Booking a private parking spot
  PRIVATE_CHARGING = 'PRIVATE_CHARGING'  // Booking a charging session for private vehicle
}

export enum ReservationStatus {
  PENDING = 'PENDING',               // Newly created, waiting for resource confirmation
  CONFIRMED = 'CONFIRMED',           // Successfully reserved
  CHECKED_IN = 'CHECKED_IN',         // User arrived (transitions to Trip/Session)
  COMPLETED = 'COMPLETED',           // Cycle finished
  CANCELLED = 'CANCELLED',           // Cancelled by user
  EXPIRED = 'EXPIRED'                // No-show past the reserved time
}

export enum TripStatus {
  ONGOING = 'ONGOING',               // Currently traveling
  COMPLETED = 'COMPLETED',           // Successfully returned to a hub
  CANCELLED = 'CANCELLED'            // Cancelled immediately after unlocking
}

export enum ParkingSessionStatus {
  BOOKED = 'BOOKED',                 // UPDATE
  HELD = 'HELD',                     // UPDATE
  PARKED = 'PARKED',                 // UPDATE
  REJECT = 'REJECT'                  // UPDATE
}

export enum ChargingSessionStatus {
  CONFIRM = 'CONFIRM',               // UPDATE
  CHARGING = 'CHARGING',             // UPDATE
  REJECT = 'REJECT'                  // UPDATE
}

export enum DispatchOrderStatus {
  PENDING = 'PENDING',               // Order created, waiting for pickup
  IN_TRANSIT = 'IN_TRANSIT',         // Vehicles are being transported
  COMPLETED = 'COMPLETED',           // Delivered to destination hub
  CANCELLED = 'CANCELLED'            // Order cancelled
}

export enum IncidentTargetType {
  VEHICLE = 'VEHICLE',               // Vehicle issue (flat tire, battery fault)
  CHARGING_POINT = 'CHARGING_POINT', // Entire charging point issue (power loss, mainboard)
  PARKING_SPACE = 'PARKING_SPACE',   // Dock lock or sensor issue
  HUB_FACILITY = 'HUB_FACILITY'      // General hub infrastructure issue (power outage, flood)
}

export enum IncidentSeverity {
  LOW = 'LOW',                       // Minor damage, still usable (scratches, dim lights)
  MEDIUM = 'MEDIUM',                 // Partial loss of function
  HIGH = 'HIGH',                     // Unusable, urgent repair needed
  CRITICAL = 'CRITICAL'              // Severe safety/electrical risk, needs emergency shutdown
}

export enum IncidentStatus {
  REPORTED = 'REPORTED',             // Reported by user/operator
  ASSIGNED = 'ASSIGNED',             // Assigned to a technician
  IN_PROGRESS = 'IN_PROGRESS',       // Technician is working on it
  RESOLVED = 'RESOLVED',             // Fixed, awaiting operator verification
  CLOSED = 'CLOSED',                 // Ticket closed by operator
  REJECTED = 'REJECTED'              // False report or spam
}

export enum SimulationScenarioStatus {
  DRAFT = 'DRAFT',
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED'
}

// Maintenance task lifecycle (UI-17/UI-18). The API exposes these in lowercase (assigned, in_progress, ...).
export enum MaintenanceTaskStatus {
  ASSIGNED = 'ASSIGNED',             // Given to a technician by the System Operator
  ACCEPTED = 'ACCEPTED',             // Technician accepted the task
  IN_PROGRESS = 'IN_PROGRESS',       // Technician is working on it
  BLOCKED = 'BLOCKED',               // Technician cannot continue (parts, access, safety)
  COMPLETED = 'COMPLETED'            // Repair finished and the result was reported
}

export enum MaintenanceBlockReason {
  MISSING_PARTS = 'MISSING_PARTS',   // Missing parts or tools
  NO_ACCESS = 'NO_ACCESS',           // Cannot access the equipment
  SAFETY_RISK = 'SAFETY_RISK',       // Safety risk, needs another team
  OTHER = 'OTHER'
}
