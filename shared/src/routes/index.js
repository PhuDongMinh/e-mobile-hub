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
