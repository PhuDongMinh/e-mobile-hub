-- Run with psql -XqAt -v ON_ERROR_STOP=1. This emits one JSON object.
BEGIN READ ONLY;

SELECT jsonb_build_object(
  'version', 1,
  'database', current_database(),
  'serverStartedAt', pg_postmaster_start_time(),
  'capturedAt', statement_timestamp(),
  'hubs', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'capacity', total_parking_capacity) ORDER BY id), '[]'::jsonb) FROM hubs),
  'spaces', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'hubId', hub_id, 'status', status) ORDER BY id), '[]'::jsonb) FROM parking_spaces),
  'chargers', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'hubId', hub_id, 'slotId', parking_space_id, 'status', status) ORDER BY id), '[]'::jsonb)
    FROM charging_points),
  'vehicles', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'hubId', current_hub_id, 'slotId', current_parking_space_id, 'status', status) ORDER BY id), '[]'::jsonb)
    FROM vehicles),
  'holds', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'accountId', user_id, 'vehicleId', vehicle_id) ORDER BY id), '[]'::jsonb)
    FROM vehicle_reservations WHERE status = 'CONFIRMED' AND end_time > statement_timestamp()),
  'trips', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'accountId', t.user_id, 'vehicleId', t.vehicle_id, 'reservationId', t.reservation_id,
    'reservationAccountId', r.user_id, 'reservationVehicleId', r.vehicle_id, 'reservationStatus', r.status)
    ORDER BY t.id), '[]'::jsonb)
    FROM trips t LEFT JOIN vehicle_reservations r ON r.id = t.reservation_id
    WHERE t.status = 'ONGOING'),
  'parking', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'accountId', user_id, 'hubId', hub_id, 'slotId', parking_space_id, 'status', status,
    'start', start_time, 'end', end_time) ORDER BY id), '[]'::jsonb)
    FROM parking_reservations WHERE status IN ('CONFIRMED', 'CHECKED_IN')),
  'charging', (SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', id, 'accountId', user_id, 'hubId', hub_id, 'chargerId', charging_point_id, 'status', status,
    'parkingReservationId', parking_reservation_id, 'source', source, 'start', start_time, 'end', end_time)
    ORDER BY id), '[]'::jsonb)
    FROM charging_reservations
    WHERE status IN ('CONFIRMED', 'CHECKED_IN') OR (status = 'PENDING' AND source <> 'HUB_VEHICLE'))
);
COMMIT;
