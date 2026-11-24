import { SOCKET_EVENTS } from '@e-mobile-hub/shared/events';
import { eventBus } from '../../core/events/EventBus.js';
import { TrackingService, trackingService } from './tracking.service.js';

interface StartedTrip {
  id: string;
  vehicleId?: string | null;
  startHubId: string;
  endHubId?: string | null;
}

/** vehicle.service phát { hubId, payload: { trip, vehicle, pickupHub } }; emitter cũ phát { trip }. */
type TripStartedEnvelope = { payload?: { trip?: StartedTrip } } & { trip?: StartedTrip };

/** Lắng nghe TRIP_STARTED (phát khi check-in xe thành công) và báo iot-simulator xe đã được lấy. */
export function registerTrackingListener(service: TrackingService = trackingService): () => void {
  return eventBus.on(SOCKET_EVENTS.TRIP_STARTED, (envelope: TripStartedEnvelope) => {
    const trip = envelope?.payload?.trip ?? envelope?.trip;
    if (!trip?.id) return;
    if (!trip.vehicleId || !trip.endHubId) {
      console.warn(`[tracking] trip ${trip.id} has no vehicle or destination hub, skipped`);
      return;
    }
    service
      .dispatch({ tripId: trip.id, vehicleId: trip.vehicleId, startHubId: trip.startHubId, endHubId: trip.endHubId })
      .then(() => console.log(`[tracking] trip ${trip.id} sent to iot-simulator`))
      .catch((err) => console.error(`[tracking] trip ${trip.id} not dispatched: ${err instanceof Error ? err.message : err}`));
  });
}

export default registerTrackingListener;
