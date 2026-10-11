import SearchBar from '../../components/SearchBar';
import { useState } from 'react';

export default function UI03SearchVehicleHubPage() {
  const [selectedLocation, setSelectedLocation] = useState(null);
  const [nearbyHubs, setNearbyHubs] = useState([]);
  const [isSearching, setIsSearching] = useState(false);

  const handleLocationSelect = async (loc) => {
    setSelectedLocation(loc);
    setIsSearching(true);

    try {
      console.log("SENDING POST REQUEST WITH BODY:", {
        locationName: loc.label,
        latitude: loc.lat,
        longitude: loc.lng
      });

      setTimeout(() => {
        setNearbyHubs([
          { id: 1, name: "Hub Đại học Bách Khoa", distance: "0.5km", availableVehicles: 5 },
          { id: 2, name: "Hub Bến Xe Miền Đông", distance: "1.2km", availableVehicles: 2 }
        ]);
        setIsSearching(false);
      }, 1000);

    } catch (error) {
      console.error("Lỗi khi tìm Hub:", error);
      setIsSearching(false);
    }
  };

  return (
    <div className="p-4 space-y-4 max-w-4xl mx-auto text-slate-100">
      <h1 className="text-2xl font-bold">UI-03 — Tìm kiếm Điểm đến & Hub</h1>
      <p className="text-slate-400">
        Demo theo quy trình: Gõ tên điểm đến ➔ (Geocoding API) lấy tọa độ ➔ Gửi `POST /api/search-hubs` với body `{'{'}`lat, lng`{'}'}` ➔ Nhận về danh sách Hub gần đó.
      </p>
      
      <div className="w-full relative z-50">
        <SearchBar onLocationSelect={handleLocationSelect} />
      </div>

      {selectedLocation && (
        <div className="mt-4 p-4 border border-green-200 bg-green-50 rounded-md">
          <h3 className="font-semibold text-green-800">1. Đã lấy Geocoding thành công:</h3>
          <p className="text-sm text-gray-800">Vị trí: {selectedLocation.label}</p>
          <p className="text-sm text-gray-800">Tọa độ: {selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)}</p>
        </div>
      )}

      {isSearching && (
        <p className="text-blue-400 font-semibold mt-4 animate-pulse">
          Đang gửi method POST lên Server để lấy Hub...
        </p>
      )}

      {!isSearching && nearbyHubs.length > 0 && (
        <div className="mt-4">
          <h3 className="font-semibold text-lg mb-2 text-slate-100">2. Kết quả từ Server (Danh sách Hub lân cận):</h3>
          <div className="grid gap-4 md:grid-cols-2">
            {nearbyHubs.map(hub => (
              <div key={hub.id} className="p-4 border border-gray-200 rounded shadow-sm bg-white">
                <h4 className="font-bold text-blue-600">{hub.name}</h4>
                <p className="text-gray-800">Khoảng cách: {hub.distance}</p>
                <p className="text-gray-800">Số xe đang rảnh: {hub.availableVehicles} xe</p>
                <button className="mt-2 text-sm bg-blue-500 text-white px-3 py-1 rounded hover:bg-blue-600">Xem chi tiết Hub</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
