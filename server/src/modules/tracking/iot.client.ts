export interface LatLng {
  lat: number;
  lng: number;
}

/** Lệnh "picked up" gửi sang iot-simulator (tools/iot-simulator, POST /trips). */
export interface PickedUpCommand {
  tripId: string;
  vehicleId: string;
  startHubId: string;
  endHubId: string;
  from: LatLng;
  to: LatLng;
  batterySoc: number;
  maxRangeKm: number;
}

export interface IotSimulatorClient {
  pickedUp(command: PickedUpCommand): Promise<void>;
}

export function createIotSimulatorClient(baseUrl: string, fetchImpl: typeof fetch = fetch): IotSimulatorClient {
  return {
    async pickedUp(command) {
      let res: Response;
      try {
        res = await fetchImpl(`${baseUrl}/trips`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(command),
          signal: AbortSignal.timeout(15000),
        });
      } catch (err) {
        throw new Error(`iot-simulator unreachable at ${baseUrl}: ${err instanceof Error ? err.message : err}`);
      }
      if (!res.ok) {
        const body: any = await res.json().catch(() => null);
        throw new Error(`iot-simulator HTTP ${res.status}: ${body?.error ?? 'request failed'}`);
      }
    },
  };
}
