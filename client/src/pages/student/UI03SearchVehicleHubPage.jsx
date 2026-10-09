import SearchBar from '../../components/SearchBar';
import { useState } from 'react';

export default function UI03SearchVehicleHubPage() {
  const [selectedLocation, setSelectedLocation] = useState(null);

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-2xl font-bold">UI-03 — Search Vehicle & Hub</h1>
      <p className="text-slate-500">Test tính năng Search (Geocoding API)</p>
      
      <div className="w-full relative z-50">
        <SearchBar onLocationSelect={(loc) => setSelectedLocation(loc)} />
      </div>

      {selectedLocation && (
        <div className="mt-4 p-4 border border-green-200 bg-green-50 rounded-md">
          <h3 className="font-semibold text-green-800">Địa điểm đã chọn:</h3>
          <p className="text-sm">Tên: {selectedLocation.label}</p>
          <p className="text-sm">Tọa độ: {selectedLocation.lat.toFixed(6)}, {selectedLocation.lng.toFixed(6)}</p>
        </div>
      )}
    </div>
  );
}
