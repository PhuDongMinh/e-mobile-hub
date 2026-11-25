import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card } from '../../components/operator/NetworkParts.jsx';
import SoIcon from '../../components/operator/SoIcon.jsx';
import { APP_ROUTES } from '../../app/routes.js';

export const SIMULATION_TYPES = [
  {
    id: 'parking-charging',
    title: 'Parking and charging',
    icon: 'battery-charging',
    description: 'Run the network for a few hours, then send a sudden burst of parking requests to a hub. See which hubs fill up and where the overflow is redirected.',
    tags: ['Parking capacity', 'Redirect overflow', 'Move vehicles out'],
  },
  {
    id: 'vehicle-demand',
    title: 'Vehicle demand and dispatch',
    icon: 'arrow-left-right',
    description: 'Raise rental demand at chosen hubs and see which hubs run short of vehicles, and how redistribution orders would restore the balance.',
    tags: ['Demand surge', 'Vehicle shortage', 'Dispatch'],
  },
];

export default function UI16SimulationHomePage() {
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl leading-8 font-bold">Simulation</h2>
          <p className="mt-1 text-[13px] text-so-text-muted">Try a what-if on the network before it happens. Nothing here changes live hub data.</p>
        </div>
        <Button variant="primary" onClick={() => setChoosing(true)}>
          + New simulation
        </Button>
      </div>

      <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="rounded-so-md bg-so-base p-3 text-so-text-muted">
          <SoIcon name="flask-conical" size={28} />
        </span>
        <p className="font-display text-[17px] font-semibold">No simulation running</p>
        <p className="max-w-md text-[13px] text-so-text-muted">Press New simulation and choose what you want to test: parking and charging, or vehicle demand and dispatch.</p>
        <Button onClick={() => setChoosing(true)}>New simulation</Button>
      </Card>

      {choosing && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/40 p-6" onClick={() => setChoosing(false)}>
          <div role="dialog" aria-label="New simulation" className="w-full max-w-[640px] rounded-so-lg bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-xl font-bold">New simulation</h3>
                <p className="mt-1 text-[13px] text-so-text-muted">What do you want to simulate?</p>
              </div>
              <button type="button" aria-label="Close" className="rounded-so-md p-1 text-so-text-muted hover:bg-so-base" onClick={() => setChoosing(false)}>
                <span aria-hidden="true" className="px-1 text-lg leading-none">×</span>
              </button>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              {SIMULATION_TYPES.map((type) => (
                <button
                  key={type.id}
                  type="button"
                  onClick={() => navigate(`${APP_ROUTES.WHAT_IF}/${type.id}`)}
                  className="flex flex-col gap-3 rounded-so-lg border border-so-border p-4 text-left hover:border-so-primary hover:bg-so-base focus-visible:ring-2 focus-visible:ring-so-primary/40 focus-visible:outline-none"
                >
                  <span className="w-fit rounded-so-md bg-so-available-bg p-2 text-so-available">
                    <SoIcon name={type.icon} size={20} />
                  </span>
                  <span className="font-display text-[15px] font-semibold">{type.title}</span>
                  <span className="text-[13px] text-so-text-muted">{type.description}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {type.tags.map((tag) => (
                      <span key={tag} className="rounded-full bg-so-base px-2 py-0.5 text-xs text-so-text-secondary">{tag}</span>
                    ))}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
