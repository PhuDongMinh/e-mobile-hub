const numberOrZero = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const freeParking = (hub) => Math.max(0, numberOrZero(hub.parkingTotal) - numberOrZero(hub.parkingUsed));

function distanceKm(a, b) {
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const arc = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(arc), Math.sqrt(1 - arc));
}

/** Preview a current-state reroute without mutating the supplied network snapshot. */
export function previewParkingRedirect(hubs, sourceHubId, returnCount) {
  const sourceHub = hubs.find((hub) => hub.id === sourceHubId);
  if (!sourceHub) return null;

  const sourceFree = freeParking(sourceHub);
  const base = {
    accepted: sourceFree >= returnCount,
    redirected: sourceFree < returnCount,
    sourceHubId,
    sourceUsed: numberOrZero(sourceHub.parkingUsed),
    sourceTotal: numberOrZero(sourceHub.parkingTotal),
    sourceFree,
  };

  if (sourceFree >= returnCount) return { ...base, toHubId: sourceHubId, toHub: sourceHub, toHubUsedAfter: numberOrZero(sourceHub.parkingUsed) + returnCount };

  const toHub = hubs
    .filter((hub) => hub.id !== sourceHubId && hub.status !== 'DEACTIVATED' && freeParking(hub) >= returnCount)
    .filter((hub) => Number.isFinite(Number(hub.lat)) && Number.isFinite(Number(hub.lng)) && Number.isFinite(Number(sourceHub.lat)) && Number.isFinite(Number(sourceHub.lng)))
    .sort((a, b) => distanceKm(sourceHub, a) - distanceKm(sourceHub, b))[0];

  if (!toHub) return { ...base, accepted: false, toHubId: null, toHub: null, toHubUsedAfter: null };
  return {
    ...base,
    accepted: true,
    toHubId: toHub.id,
    toHub,
    distanceKm: distanceKm(sourceHub, toHub),
    toHubUsedAfter: numberOrZero(toHub.parkingUsed) + returnCount,
  };
}
