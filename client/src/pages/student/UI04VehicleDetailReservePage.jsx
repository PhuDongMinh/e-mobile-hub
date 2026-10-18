import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import readyCheck from '../../assets/figma/ready-check.svg';
import StudentTopBar from '../../components/student/StudentTopBar.jsx';
import VehicleSummary from '../../components/student/VehicleSummary.jsx';
import BatteryIndicator from '../../components/ui/BatteryIndicator.jsx';
import BottomSheet from '../../components/ui/BottomSheet.jsx';
import Button from '../../components/ui/Button.jsx';
import Icon from '../../components/ui/Icon.jsx';
import StatusBadge from '../../components/ui/StatusBadge.jsx';
import Toast from '../../components/ui/Toast.jsx';
import { vehicleType } from '../../services/hubService.js';



function FactRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm font-medium leading-[1.4]">
      <span className="text-hub-ink-muted">{label}</span>
      <span className="truncate text-right text-hub-ink">{children}</span>
    </div>
  );
}

function SheetRow({ label, children }) {
  return (
    <div className="flex items-center justify-between text-[13px]">
      <span className="text-hub-ink-muted">{label}</span>
      <span className="font-semibold text-hub-ink">{children}</span>
    </div>
  );
}

function VehicleHeaderCard({ vehicle, type, isAvailable }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] bg-hub-map p-4">
      {/* Khung trắng chứa icon xe và status badge có sẵn */}
      <div className="flex h-16 items-center justify-between rounded-xl bg-hub-surface px-4 shadow-xs">
        <div className="flex items-center justify-center text-hub-ink">
          <Icon name="bike" size={32} />
        </div>
        <StatusBadge tone={isAvailable ? 'available' : vehicle.status === 'RESERVED' ? 'reserved' : 'unavailable'}>
          {isAvailable ? 'Available' : vehicle.status === 'RESERVED' ? 'Reserved' : 'Unavailable'}
        </StatusBadge>
      </div>

      {/* Thông tin tên và loại xe */}
      <div className="flex flex-col gap-0.5">
        <h2 className="font-display text-2xl font-bold leading-tight text-hub-ink">
          {type.label} {vehicle.code}
        </h2>
        <p className="text-sm font-medium leading-[1.4] text-hub-ink-muted">
          Shared {type.label.toLowerCase()} • {isAvailable ? 'Ready' : vehicle.status} at {vehicle.currentHub}
        </p>
      </div>
    </section>
  );
}

function VehicleStatus({ vehicle }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 shadow-xs">
      <h3 className="font-display text-base font-semibold leading-tight text-hub-ink">Vehicle status</h3>
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-hub-ink-muted">Battery</span>
        <BatteryIndicator level={vehicle.battery} />
      </div>
      <FactRow label="Estimated range">{vehicle.range} km</FactRow>
      <FactRow label="Current hub">{vehicle.currentHub}</FactRow>
    </section>
  );
}

function DestinationHub({ destination }) {
  return (
    <section className="flex flex-col gap-3 rounded-[20px] border border-hub-border bg-hub-surface p-4 shadow-xs">
      <h3 className="font-display text-base font-semibold leading-tight text-hub-ink">Destination hub</h3>
      <div className="flex flex-col gap-2">
        <FactRow label="Hub">{destination.name}</FactRow>
        <FactRow label="Trip distance">{destination.tripDistance}</FactRow>
        <FactRow label="Battery at arrival">{destination.batteryAtArrival}</FactRow>
        <FactRow label="Parking spaces">{destination.parkingSpaces}</FactRow>
        <FactRow label="Charging ports">{destination.chargingPorts}</FactRow>
      </div>
    </section>
  );
}

function ReadyToRide() {
  return (
    <section className="flex items-center gap-3.5 rounded-[20px] border border-hub-primary-deep/40 bg-hub-surface p-4 shadow-xs">
      <img src={readyCheck} alt="" width="24" height="24" className="shrink-0" />
      <div className="flex flex-col gap-0.5">
        <p className="font-display text-base font-semibold leading-tight text-hub-ink">Ready to ride</p>
        <p className="text-xs text-hub-ink-muted">Battery, lock and sensors passed the latest check.</p>
      </div>
    </section>
  );
}


// MAIN PAGE COMPONENT


export default function UI04VehicleDetailReservePage() {
  const navigate = useNavigate();
  const { id } = useParams();


  // MOCK DATA 


  // 1. Dữ liệu xe
  const [vehicle, setVehicle] = useState({
    id: id || 'EB-2041',
    code: 'EB-2041',
    name: 'E-bike EB-2041',
    vehicleTypeId: 'type-1',
    type: 'E-BIKE',
    status: 'AVAILABLE', // 'AVAILABLE' | 'RESERVED' | 'UNAVAILABLE'
    battery: 68,
    currentBatterySoc: 68,
    range: 32,
    currentHub: 'Campus Core Hub',
    updatedAt: '2026-09-30T00:00:00Z',
  });

  // 2. Dữ liệu trạm đến
  const [destinationHub] = useState({
    name: 'Dormitory B Hub',
    tripDistance: '4.2 km',
    batteryAtArrival: '~59% || No charge needed',
    parkingSpaces: 'P-A1',
    chargingPorts: 'id chỗ sạc',
  });

  // 3. Cấu hình thời gian giữ xe
  const [reservationConfig] = useState({
    pickupHub: 'Campus Core Hub',
    holdDurationMinutes: 15,
  });

  // 4. Trạng thái Modal (Bottom Sheet)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalState, setModalState] = useState('confirm'); // 'confirm' | 'conflict' | 'error'

  const type = vehicleType(vehicle);
  const isAvailable = vehicle.status === 'AVAILABLE';


  // EVENT HANDLERS


  const handleBack = () => {
    console.log('[UI04] User clicked Back button');
    navigate(-1);
  };

  const handleOpenReserve = () => {
    console.log('[UI04] Clicked "Reserve" button for vehicle:', vehicle.id);
    setModalState('confirm');
    setIsModalOpen(true);
  };

  const handleConfirmReservation = () => {
    console.log('[UI04] Clicked "Confirm reservation" for vehicle ID:', vehicle.id);
    console.log('Sending POST /api/v1/vehicles/' + vehicle.id + '/reservation ...');
    setVehicle((prev) => ({ ...prev, status: 'RESERVED' }));
    setIsModalOpen(false);
    navigate('/student/reservations/active');
  };

  const handleCancelModal = () => {
    console.log('[UI04] Clicked "Cancel" modal button');
    setIsModalOpen(false);
  };

  const handleTryAgain = () => {
    console.log('[UI04] Clicked "Try again" after connection error');
    setModalState('confirm');
  };

  const handleChooseAnotherVehicle = () => {
    console.log('[UI04] Clicked "Choose another vehicle"');
    setIsModalOpen(false);
    navigate('/student/search');
  };

  const handleBackToVehicle = () => {
    console.log('[UI04] Clicked "Back to vehicle"');
    setIsModalOpen(false);
  };

  const handleReportIssue = () => {
    console.log('[UI04] Clicked "Report an issue" for vehicle:', vehicle.id);
    navigate(`/student/incidents?vehicleId=${vehicle.id}`);
  };


  // RENDER

  return (
    <>
      {/* 1. Header */}
      <StudentTopBar title="Vehicle details" onBack={handleBack} />

      {/* <div className="flex items-center justify-between border-b border-hub-border bg-hub-map px-4 py-1.5 text-[11px] text-hub-ink-muted">
        <span className="font-semibold text-hub-ink">Preview Modal:</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setModalState('confirm');
              setIsModalOpen(true);
            }}
            className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${isModalOpen && modalState === 'confirm' ? 'bg-hub-primary text-hub-ink' : 'bg-hub-surface text-hub-ink'
              }`}
          >
            Confirm
          </button>
          <button
            type="button"
            onClick={() => {
              setModalState('conflict');
              setIsModalOpen(true);
            }}
            className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${isModalOpen && modalState === 'conflict' ? 'bg-hub-unavailable text-hub-surface' : 'bg-hub-surface text-hub-ink'
              }`}
          >
            Unavailable
          </button>
          <button
            type="button"
            onClick={() => {
              setModalState('error');
              setIsModalOpen(true);
            }}
            className={`cursor-pointer rounded-md px-2 py-0.5 font-medium transition-colors ${isModalOpen && modalState === 'error' ? 'bg-hub-ink text-hub-surface' : 'bg-hub-surface text-hub-ink'
              }`}
          >
            Error
          </button>
        </div>
      </div> */}

      {/* 2. Nội dung cuộn chính */}
      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-4 pb-8">
        <VehicleHeaderCard vehicle={vehicle} type={type} isAvailable={isAvailable} />
        <VehicleStatus vehicle={vehicle} />
        <DestinationHub destination={destinationHub} />
        {isAvailable && <ReadyToRide />}

        {/* Nút Đặt xe và Báo cáo sự cố */}
        <div className="flex flex-col items-center gap-2 pt-1">
          <Button disabled={!isAvailable} onClick={handleOpenReserve} className="!h-12 !text-sm !font-semibold">
            {isAvailable ? 'Reserve' : 'Not available'}
          </Button>
          <p className="text-center text-xs text-hub-ink-muted">The vehicle will be held for 10–15 minutes.</p>
          <button
            type="button"
            onClick={handleReportIssue}
            className="cursor-pointer text-xs font-semibold text-hub-primary-deep hover:underline"
          >
            Report an issue
          </button>
        </div>
      </div>

      {/* 3. BottomSheet chuẩn của dự án cho màn Confirm Reservation */}
      <BottomSheet open={isModalOpen} onClose={handleCancelModal} labelledBy="reserve-sheet-title">
        {modalState === 'conflict' ? (
          <>
            <h2 id="reserve-sheet-title" className="font-display text-xl font-semibold text-hub-ink">
              Vehicle no longer available
            </h2>
            <p className="text-[13px] text-hub-ink-muted">Another student reserved this vehicle a moment ago.</p>

            <VehicleSummary
              vehicle={vehicle}
              tone="unavailable"
              badge="Unavailable"
              detail={`${vehicle.battery}% battery · ${vehicle.range} km range`}
            />

            <div className="flex flex-col gap-1 rounded-[18px] bg-hub-unavailable-bg p-3.5">
              <p className="text-[13px] font-medium text-hub-unavailable">Someone reserved it first</p>
              <p className="text-xs text-hub-ink-muted">Availability changed before the reservation could be confirmed.</p>
            </div>

            <Button onClick={handleChooseAnotherVehicle}>Choose another vehicle</Button>
            <Button variant="secondary" className="!h-11" onClick={handleBackToVehicle}>
              Back to vehicle
            </Button>
          </>
        ) : (
          <>
            <h2 id="reserve-sheet-title" className="font-display text-xl font-semibold text-hub-ink">
              Confirm reservation
            </h2>
            {modalState === 'error' ? (
              <Toast>Connection lost — reservation not created</Toast>
            ) : (
              <p className="text-[13px] text-hub-ink-muted">Review the vehicle and pickup details before confirming.</p>
            )}

            <VehicleSummary
              vehicle={vehicle}
              tone="available"
              badge="Available"
              detail={`${vehicle.battery}% battery · ${vehicle.range} km range`}
            />

            <div className="flex flex-col gap-2 py-1">
              <SheetRow label="Pickup hub">{reservationConfig.pickupHub}</SheetRow>
              <SheetRow label="Hold duration">{reservationConfig.holdDurationMinutes} minutes</SheetRow>
            </div>

            {modalState === 'error' ? (
              <Button onClick={handleTryAgain}>Try again</Button>
            ) : (
              <Button onClick={handleConfirmReservation}>Confirm reservation</Button>
            )}
            <Button variant="secondary" className="!h-11" onClick={handleCancelModal}>
              Cancel
            </Button>
          </>
        )}
      </BottomSheet>
    </>
  );
}
