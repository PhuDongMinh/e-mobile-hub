import { Link } from 'react-router-dom';
import { Card } from '../../components/operator/NetworkParts.jsx';
import { APP_ROUTES } from '../../app/routes.js';

export default function UI16VehicleDemandSimulationPage() {
  return (
    <div className="flex flex-col gap-4">
      <Link to={APP_ROUTES.WHAT_IF} className="w-fit text-[13px] font-medium text-so-primary">← Simulation</Link>
      <div>
        <h2 className="font-display text-2xl leading-8 font-bold">Vehicle demand and dispatch</h2>
        <p className="mt-1 text-[13px] text-so-text-muted">Raise rental demand at chosen hubs and see where vehicles run short and how dispatch restores the balance.</p>
      </div>
      <Card className="px-6 py-16 text-center text-[13px] text-so-text-muted">This simulation is being built.</Card>
    </div>
  );
}
