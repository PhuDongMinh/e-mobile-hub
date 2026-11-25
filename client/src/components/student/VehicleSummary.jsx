import Icon from '../ui/Icon.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import { vehicleType } from '../../services/hubService.js';

export default function VehicleSummary({ vehicle, tone, badge, detail }) {
  // CHANGED: Support currentBatterySoc / currentBatteryPct / batteryPct / battery and avoid "undefined% battery"
  const soc = vehicle?.currentBatterySoc ?? vehicle?.currentBatteryPct ?? vehicle?.batteryPct ?? vehicle?.battery;
  const fallbackDetail = soc != null ? `${Math.round(Number(soc))}% battery · ${vehicle.code}` : vehicle.code;
  return (
    <div className="flex w-full items-center gap-3 rounded-[18px] bg-hub-map p-3.5">
      <Icon name="bike" size={28} />
      <div className="flex min-w-0 flex-1 flex-col gap-[5px]">
        <p className="truncate text-[15px] font-medium text-hub-ink">
          {vehicleType(vehicle).label} {vehicle.code}
        </p>
        <p className="truncate text-xs text-hub-ink-muted">{detail ?? fallbackDetail}</p>
      </div>
      <StatusBadge tone={tone}>{badge}</StatusBadge>
    </div>
  );
}
