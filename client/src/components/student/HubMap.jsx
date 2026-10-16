import pinChargeSelected from '../../assets/figma/map-pin-charge-selected.svg';
import pinCharge from '../../assets/figma/map-pin-charge.svg';
import pinParkSelected from '../../assets/figma/map-pin-park-selected.svg';
import pinPark from '../../assets/figma/map-pin-park.svg';
import pinRideSelected from '../../assets/figma/map-pin-ride-selected.svg';
import pinRide from '../../assets/figma/map-pin-ride.svg';

const PINS = {
  ride: { default: pinRide, selected: pinRideSelected },
  park: { default: pinPark, selected: pinParkSelected },
  charge: { default: pinCharge, selected: pinChargeSelected },
};

const GRID_X = [70, 160, 250, 320];
const GRID_Y = [80, 180, 260, 340, 420, 500];

// Projects lat/lng into percentages of the map box, padded so pins never touch the edges.
function makeProjection(points) {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = maxLat - minLat || 0.01;
  const spanLng = maxLng - minLng || 0.01;
  return ({ lat, lng }) => ({
    left: `${15 + ((lng - minLng) / spanLng) * 70}%`,
    top: `${12 + ((maxLat - lat) / spanLat) * 45}%`,
  });
}

export default function HubMap({ mode, hubs, selectedHubId, onSelectHub, destination, children }) {
  const points = hubs.map((h) => ({ lat: h.latitude, lng: h.longitude }));
  if (destination) points.push(destination);
  const project = points.length ? makeProjection(points) : null;

  return (
    <div className="absolute inset-0 overflow-hidden bg-hub-map" aria-label="Hub map">
      {GRID_X.map((x) => (
        <span key={`x${x}`} className="absolute inset-y-0 w-0.5 bg-hub-map-line" style={{ left: x }} />
      ))}
      {GRID_Y.map((y) => (
        <span key={`y${y}`} className="absolute inset-x-0 h-0.5 bg-hub-map-line" style={{ top: y }} />
      ))}

      {project &&
        hubs.map((hub) => {
          const selected = hub.id === selectedHubId;
          return (
            <button
              key={hub.id}
              type="button"
              onClick={() => onSelectHub?.(hub.id)}
              aria-label={hub.name}
              className="absolute -translate-x-1/2 -translate-y-full cursor-pointer"
              style={project({ lat: hub.latitude, lng: hub.longitude })}
            >
              <img
                src={selected ? PINS[mode].selected : PINS[mode].default}
                alt=""
                width={selected ? 34 : 26}
                height={selected ? 40.8 : 31.2}
              />
            </button>
          );
        })}

      {project && destination && (
        <div
          className="absolute flex items-center gap-1.5 rounded-2xl bg-[#121212] py-1.5 pr-3 pl-2.5 text-xs font-medium whitespace-nowrap text-white"
          style={project(destination)}
        >
          <span className="size-2.5 rounded-full bg-white" />
          {destination.shortLabel}
        </div>
      )}

      {children}
    </div>
  );
}
