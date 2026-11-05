const BASE_V1 = '/api/v1';

export const API_V1_ROUTES = {
  HEALTH: '/api/health',
  AUTH: {
    REGISTER: `${BASE_V1}/auth/register`,
    LOGIN: `${BASE_V1}/auth/login`,
    DEMO_LOGIN: `${BASE_V1}/auth/demo-login`,
    ME: `${BASE_V1}/auth/me`,
  },
  ADMINS: {
    CREATE_SYSOP: `${BASE_V1}/admins/create-sysop`,
  },
  USERS: {
    STAFF: `${BASE_V1}/users/staff`,
    LIST: `${BASE_V1}/users`,
    DETAIL: (id) => `${BASE_V1}/users/${id}`,
  },
  BOOKINGS: {
    RESERVE_VEHICLE: `${BASE_V1}/bookings/reservations/vehicles`,
    TRIPS: `${BASE_V1}/bookings/trips`,
  },
  VEHICLES: `${BASE_V1}/vehicles`,
  HUBS: `${BASE_V1}/hubs`,
  HUB_RESOURCES: {
    DETAIL: (hubId) => `${BASE_V1}/hubs/${hubId}`,
    RESOURCES: (hubId) => `${BASE_V1}/hubs/${hubId}/resources`,
    VEHICLES: (hubId) => `${BASE_V1}/hubs/${hubId}/vehicles`,
    PARKING: (hubId) => `${BASE_V1}/hubs/${hubId}/parking`,
    RESERVE_PARKING: (hubId) => `${BASE_V1}/hubs/reserve/${hubId}/parking`,
    CHARGING: (hubId) => `${BASE_V1}/hubs/${hubId}/charging`,
  },
  RESERVATIONS: Object.assign(`${BASE_V1}/reservations`, {
    BASE: `${BASE_V1}/reservations`,
    VEHICLES: `${BASE_V1}/reservations/vehicle`,
    PARKING: `${BASE_V1}/reservations/parking`,
    CHARGING: `${BASE_V1}/reservations/charging`,
    PICKUP: (id) => `${BASE_V1}/reservations/${id}/pickup`,
    DIRECT_PICKUP: `${BASE_V1}/reservations/pickup`,
    CANCEL: (id) => `${BASE_V1}/reservations/${id}/cancel`,
    DETAIL: (id) => `${BASE_V1}/reservations/${id}`,
  }),
  TRIPS: Object.assign(`${BASE_V1}/trips`, {
    BASE: `${BASE_V1}/trips`,
    ACTIVE: `${BASE_V1}/trips/active`,
    DETAIL: (tripId) => `${BASE_V1}/trips/${tripId}`,
    SUMMARY: (tripId) => `${BASE_V1}/trips/${tripId}/summary`,
    RETURN_CHECKS: (tripId) => `${BASE_V1}/trips/${tripId}/return-checks`,
    RETURN: (tripId) => `${BASE_V1}/trips/${tripId}/return`,
    NOTIFY_HUB_FULL: (tripId) => `${BASE_V1}/trips/${tripId}/notify-hub-full`,
  }),
  PARKING: `${BASE_V1}/parking`,
  CHARGING: `${BASE_V1}/charging`,
  INCIDENTS: `${BASE_V1}/incidents`,
  DISPATCH: `${BASE_V1}/dispatch`,
  DISPATCH_ORDERS: `${BASE_V1}/dispatch-orders`,
  MAINTENANCE: `${BASE_V1}/maintenance`,
  MAINTENANCE_TASKS: `${BASE_V1}/maintenance/tasks`,
  DASHBOARD: `${BASE_V1}/dashboard`,
};

export const API_ROUTES = {
  HEALTH: '/api/health',
  AUTH_LOGIN: `${BASE_V1}/auth/demo-login`,
  VEHICLES: `${BASE_V1}/vehicles`,
  HUBS: `${BASE_V1}/hubs`,
  RESERVATIONS: `${BASE_V1}/reservations`,
  TRIPS: `${BASE_V1}/trips`,
  PARKING: `${BASE_V1}/parking`,
  CHARGING: `${BASE_V1}/charging`,
  INCIDENTS: `${BASE_V1}/incidents`,
  DISPATCH: `${BASE_V1}/dispatch`,
  DISPATCH_ORDERS: `${BASE_V1}/dispatch-orders`,
  MAINTENANCE: `${BASE_V1}/maintenance`,
  DASHBOARD: `${BASE_V1}/dashboard`,
};

export default API_ROUTES;
