const HUB_SEED = [
  { id: 'hub-1', name: 'Hub Bách Khoa – CS2', lat: 10.88075, lng: 106.80455, parkingTotal: 580, parkingUsed: 501, fleet: 500, vehiclesAvailable: 488 },
  { id: 'hub-2', name: 'Hub KTX B', lat: 10.88215, lng: 106.78235, parkingTotal: 600, parkingUsed: 500, fleet: 500, vehiclesAvailable: 487 },
  { id: 'hub-3', name: 'Ga Đại học Quốc gia', lat: 10.86657, lng: 106.80086, parkingTotal: 600, parkingUsed: 500, fleet: 500, vehiclesAvailable: 487 },
  { id: 'hub-4', name: 'Hub KTX A', lat: 10.875568, lng: 106.8064, parkingTotal: 600, parkingUsed: 500, fleet: 500, vehiclesAvailable: 488 },
  { id: 'hub-5', name: 'Hub UIT', lat: 10.87135, lng: 106.80288, parkingTotal: 580, parkingUsed: 500, fleet: 500, vehiclesAvailable: 488 },
  { id: 'hub-6', name: 'Hub IU', lat: 10.87835, lng: 106.80203, parkingTotal: 550, parkingUsed: 500, fleet: 500, vehiclesAvailable: 488 },
  { id: 'hub-7', name: 'Hub USSH', lat: 10.8706, lng: 106.79825, parkingTotal: 560, parkingUsed: 500, fleet: 500, vehiclesAvailable: 488 },
  { id: 'hub-8', name: 'Hub Khoa học Sức khỏe', lat: 10.888482, lng: 106.7984634, parkingTotal: 550, parkingUsed: 500, fleet: 500, vehiclesAvailable: 488 },
];

export function seedNetwork() {
  const hubs = HUB_SEED.map((hub, i) => ({ ...hub, code: `HUB-${String(i + 1).padStart(2, '0')}`, status: 'ACTIVE', settings: { capacityAlert: 85, redirectAt: 90 } }));
  const sum = (key) => hubs.reduce((total, hub) => total + hub[key], 0);
  return { source: 'seed', hubs, totals: { hubs: hubs.length, fleet: sum('fleet'), available: sum('vehiclesAvailable'), parkingUsed: sum('parkingUsed'), parkingTotal: sum('parkingTotal') } };
}
