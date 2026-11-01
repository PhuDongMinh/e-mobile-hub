import { API_V1_ROUTES } from '@e-mobile-hub/shared/routes';
import apiClient from './apiClient.js';
import { fetchHubResources } from './hubService.js';

const fetchIncidents = async () => {
  const data = (await apiClient(API_V1_ROUTES.INCIDENTS)).data ?? [];
  return Array.isArray(data) ? data : data.items ?? [];
};

// The 8 hubs drawn in the Figma SO screens. Used when the API is unreachable so UI-11 / UI-16
// still have a network to show; coordinates are approximate.
const DEMO_HUBS = [
  { id: 'HUB-01', name: 'Dĩ An Campus', lat: 10.8805, lng: 106.8054, fleet: 34, vehiclesAvailable: 24, parkingTotal: 48, parkingUsed: 30, portsTotal: 12, portsOnline: 12, openIncidents: 0 },
  { id: 'HUB-02', name: 'Suối Tiên Metro', lat: 10.8662, lng: 106.8013, fleet: 38, vehiclesAvailable: 6, parkingTotal: 40, parkingUsed: 22, portsTotal: 10, portsOnline: 9, openIncidents: 0 },
  { id: 'HUB-03', name: 'Dormitory Zone A', lat: 10.8752, lng: 106.8115, fleet: 36, vehiclesAvailable: 31, parkingTotal: 44, parkingUsed: 28, portsTotal: 8, portsOnline: 8, openIncidents: 0 },
  { id: 'HUB-04', name: 'Thủ Đức Market', lat: 10.8495, lng: 106.7718, fleet: 28, vehiclesAvailable: 18, parkingTotal: 36, parkingUsed: 20, portsTotal: 8, portsOnline: 8, openIncidents: 1 },
  { id: 'HUB-05', name: 'Library & Learning Centre', lat: 10.8712, lng: 106.7962, fleet: 30, vehiclesAvailable: 17, parkingTotal: 48, parkingUsed: 46, portsTotal: 10, portsOnline: 4, openIncidents: 1 },
  { id: 'HUB-06', name: 'Lý Thường Kiệt', lat: 10.7721, lng: 106.6578, fleet: 26, vehiclesAvailable: 22, parkingTotal: 30, parkingUsed: 14, portsTotal: 6, portsOnline: 6, openIncidents: 0 },
  { id: 'HUB-07', name: 'Bến Thành', lat: 10.7725, lng: 106.698, fleet: 40, vehiclesAvailable: 9, parkingTotal: 42, parkingUsed: 38, portsTotal: 10, portsOnline: 0, openIncidents: 3 },
  { id: 'HUB-08', name: 'Thảo Điền Metro', lat: 10.8025, lng: 106.735, fleet: 32, vehiclesAvailable: 14, parkingTotal: 36, parkingUsed: 18, portsTotal: 8, portsOnline: 8, openIncidents: 0 },
];

const OPEN_INCIDENT = ['REPORTED', 'ASSIGNED', 'IN_PROGRESS'];
const upper = (s) => String(s ?? '').toUpperCase();

function summarize(hubs) {
  return {
    hubs,
    totals: {
      hubs: hubs.length,
      fleet: hubs.reduce((a, h) => a + h.fleet, 0),
      available: hubs.reduce((a, h) => a + h.vehiclesAvailable, 0),
      parkingUsed: hubs.reduce((a, h) => a + h.parkingUsed, 0),
      parkingTotal: hubs.reduce((a, h) => a + h.parkingTotal, 0),
      openIncidents: hubs.reduce((a, h) => a + h.openIncidents, 0),
    },
  };
}

// Raw /hubs rows carry latitude/longitude at the top level; the UI-03 shape nests them under location.
const coordsOf = (hub) => ({
  lat: Number(hub.location?.latitude ?? hub.latitude),
  lng: Number(hub.location?.longitude ?? hub.longitude),
});

/**
 * Network snapshot for UI-11 and the starting state of UI-16, in the HubActivitySummary shape of
 * docs/ui11-14.md. Built from the raw resource lists until /hubs/network-overview exists.
 */
export async function fetchNetworkSnapshot() {
  try {
    const [{ hubs, vehicles, parking, charging }, incidents] = await Promise.all([
      fetchHubResources(),
      fetchIncidents().catch(() => []),
    ]);
    if (!hubs.length) throw new Error('No hubs');
    const rows = hubs
      .map((hub) => {
        const id = hub.id ?? hub.hubId;
        const atHub = (list, key = 'hubId') => list.filter((r) => r[key] === id);
        const hubVehicles = atHub(vehicles, 'currentHubId');
        const hubParking = atHub(parking);
        const hubCharging = atHub(charging);
        return {
          id,
          name: hub.name,
          ...coordsOf(hub),
          status: upper(hub.status),
          fleet: hubVehicles.length,
          vehiclesAvailable: hubVehicles.filter((v) => upper(v.status) === 'AVAILABLE').length,
          parkingTotal: hubParking.length,
          parkingUsed: hubParking.filter((p) => ['OCCUPIED', 'RESERVED'].includes(upper(p.status))).length,
          portsTotal: hubCharging.length,
          portsOnline: hubCharging.filter((c) => upper(c.status) === 'OPERATIONAL').length,
          openIncidents: incidents.filter(
            (i) => i.hubId === id && OPEN_INCIDENT.includes(upper(i.status ?? i.incidentStatus)),
          ).length,
        };
      })
      .filter((h) => Number.isFinite(h.lat) && Number.isFinite(h.lng));
    if (!rows.length) throw new Error('No hubs with coordinates');
    return { ...summarize(rows), source: 'live' };
  } catch {
    return { ...summarize(DEMO_HUBS.map((h) => ({ ...h, status: 'ACTIVE' }))), source: 'demo' };
  }
}

export const isShort = (hub) => hub.fleet > 0 && hub.vehiclesAvailable / hub.fleet < 0.15;
export const isParkingTight = (hub) => hub.parkingTotal > 0 && hub.parkingUsed / hub.parkingTotal >= 0.85;
