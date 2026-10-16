import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import SearchBar from '../../components/SearchBar';
import HubMap from '../../shared/components/HubMap/HubMap';
import { searchRideHubs, searchParkHubs, searchChargeHubs } from '../../services/hubsApi';

// 3 nút search theo docs/ui03-05.md (Phú), gọi API thật qua hubsApi.js
// (xem file đó để biết chi tiết field BE trả về / normalize).
const TABS = [
  { key: 'ride', label: '🚲 Ride', hint: 'Tìm hub còn xe gần vị trí bạn chọn' },
  { key: 'park', label: '🅿️ Park', hint: 'Tìm hub còn chỗ đỗ' },
  { key: 'charge', label: '🔌 Charge', hint: 'Tìm hub còn trụ sạc trống' },
];

export default function UI03SearchVehicleHubPage() {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab');
  const initialLat = searchParams.get('lat');
  const initialLng = searchParams.get('lng');

  const [activeTab, setActiveTab] = useState(TABS.some((t) => t.key === initialTab) ? initialTab : 'ride');
  const [selectedLocation, setSelectedLocation] = useState(
    initialLat && initialLng ? { lat: Number(initialLat), lng: Number(initialLng), label: 'Vị trí từ URL' } : null
  );
  const [hubs, setHubs] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedHub, setSelectedHub] = useState(null);
  const [startTime, setStartTime] = useState(searchParams.get('startTime') ?? '');
  const [endTime, setEndTime] = useState(searchParams.get('endTime') ?? '');

  const runSearch = async (tab, loc) => {
    setIsSearching(true);
    setSelectedHub(null);
    try {
      const params = { lat: loc?.lat, lng: loc?.lng };
      const result =
        tab === 'ride' ? await searchRideHubs(params) :
        tab === 'park' ? await searchParkHubs(params) :
        await searchChargeHubs(params);
      setHubs(result);
    } finally {
      setIsSearching(false);
    }
  };

  // Charge có mặc định (không cần chọn vị trí trước) — theo mục 3.2 "Default" trong doc
  useEffect(() => {
    if (activeTab === 'charge' && hubs.length === 0 && !selectedLocation) {
      runSearch('charge', null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Deep-link: nếu URL đã có sẵn ?lat&lng (vd dùng để demo/test nhanh, chia sẻ link
  // kèm toạ độ có sẵn) thì tự search luôn 1 lần khi vừa mở trang, khỏi phải gõ lại SearchBar.
  useEffect(() => {
    if ((activeTab === 'ride' || activeTab === 'park') && selectedLocation) {
      runSearch(activeTab, selectedLocation);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLocationSelect = (loc) => {
    setSelectedLocation(loc);
    runSearch(activeTab, loc);
  };

  const handleTabChange = (tabKey) => {
    setActiveTab(tabKey);
    setHubs([]);
    setSelectedHub(null);
    if (tabKey === 'park' && selectedLocation && startTime && endTime) {
      runSearch('park', selectedLocation);
    } else if (tabKey === 'ride' && selectedLocation) {
      runSearch('ride', selectedLocation);
    }
  };

  const activeTabInfo = TABS.find((t) => t.key === activeTab);

  return (
    <div className="p-4 space-y-4 max-w-6xl mx-auto text-slate-100">
      <h1 className="text-2xl font-bold">UI-03 — Tìm kiếm Điểm đến & Hub</h1>

      {/* 3 nút Ride / Park / Charge */}
      <div className="flex gap-2 border-b border-slate-700">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => handleTabChange(tab.key)}
            className={`px-4 py-2 font-semibold rounded-t-md transition-colors ${
              activeTab === tab.key
                ? 'bg-blue-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <p className="text-slate-400 text-sm">{activeTabInfo.hint}</p>

      {/* Ride & Park cần chọn vị trí trước */}
      {(activeTab === 'ride' || activeTab === 'park') && (
        <div className="w-full relative z-50">
          <SearchBar onLocationSelect={handleLocationSelect} />
        </div>
      )}

      {/* Park cần thêm khung giờ */}
      {activeTab === 'park' && (
        <div className="flex gap-3 items-end">
          <label className="text-sm">
            Bắt đầu
            <input
              type="datetime-local"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="block mt-1 px-2 py-1 rounded bg-slate-800 border border-slate-600"
            />
          </label>
          <label className="text-sm">
            Kết thúc
            <input
              type="datetime-local"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="block mt-1 px-2 py-1 rounded bg-slate-800 border border-slate-600"
            />
          </label>
          <button
            onClick={() => selectedLocation && runSearch('park', selectedLocation)}
            disabled={!selectedLocation || !startTime || !endTime}
            className="px-4 py-1.5 bg-blue-600 rounded disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Tìm chỗ đỗ
          </button>
        </div>
      )}

      {selectedLocation && (activeTab === 'ride' || activeTab === 'park') && (
        <div className="p-3 border border-green-700 bg-green-950/40 rounded-md text-sm">
          📍 Vị trí: {selectedLocation.label} ({selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)})
        </div>
      )}

      {isSearching && <p className="text-blue-400 font-semibold animate-pulse">Đang tìm hub...</p>}

      {!isSearching && hubs.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Bản đồ */}
          <div className="h-[420px] rounded-md overflow-hidden border border-slate-700">
            <HubMap
              hubs={hubs}
              onSelectHub={setSelectedHub}
              center={[hubs[0].location.lat, hubs[0].location.lng]}
            />
          </div>

          {/* Danh sách hub */}
          <div className="space-y-2 max-h-[420px] overflow-auto">
            {hubs.map((hub) => (
              <div
                key={hub.id}
                onClick={() => setSelectedHub(hub)}
                className={`p-3 rounded-md border cursor-pointer transition-colors ${
                  selectedHub?.id === hub.id
                    ? 'border-blue-500 bg-blue-950/40'
                    : 'border-slate-700 bg-slate-800 hover:bg-slate-700'
                }`}
              >
                <div className="font-bold">{hub.name}</div>
                <div className="text-slate-400 text-sm">{hub.address}</div>
                {hub.distanceMeters != null && (
                  <div className="text-slate-400 text-xs">~{(hub.distanceMeters / 1000).toFixed(2)} km</div>
                )}
                <div className="flex gap-3 mt-1 text-sm">
                  <span>🚲 {hub.availableVehicles}/{hub.totalSlots}</span>
                  <span>🅿️ {hub.parking.total - hub.parking.used}/{hub.parking.total} trống</span>
                  <span>🔌 {hub.chargingPoints.online}/{hub.chargingPoints.total}</span>
                </div>
                {!hub.isOpen && <div className="text-red-400 text-xs font-semibold mt-1">⚠ Hub đang offline</div>}
                <button className="mt-2 text-sm bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700">
                  Xem chi tiết Hub
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!isSearching && hubs.length === 0 && (activeTab !== 'ride' && activeTab !== 'park' ? false : !!selectedLocation) && (
        <p className="text-slate-400">Không tìm thấy hub nào phù hợp.</p>
      )}
    </div>
  );
}
