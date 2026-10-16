import { apiClient } from './apiClient';
import { API_ROUTES } from '@e-mobile-hub/shared/routes';

// ============================================================
// LƯU Ý QUAN TRỌNG (đọc trước khi sửa file này):
//
// docs/ui03-05.md (Phú viết) mô tả 1 API tổng hợp sẵn:
//   GET /api/v1/hubs?service=ride&lat=..&lng=..
//   -> trả { data: { hubs: [{ id, location:{latitude,longitude}, resources:{...} }] } }
//
// Nhưng BE THẬT hiện tại (server/src/app.js) CHƯA code theo contract đó:
//   - route /api/v1/hubs bỏ qua mọi query param (?service, ?lat, ?lng vô tác dụng)
//   - trả thẳng state.hubs thô, field theo server/src/modules/hubs/hub.model.js:
//       { id, name, latitude, longitude, address, totalParkingCapacity, status: 'ACTIVE' }
//   - không có sẵn resources/parking/charging join theo từng hub
//
// => File này tự JOIN client-side từ 4 API thô (/hubs /vehicles /parking /charging)
//    để ra được data đủ dùng cho UI03, THAY vì chờ BE làm API tổng hợp.
//    Khi BE code xong đúng docs/ui03-05.md thì xoá phần join ở đây,
//    chỉ cần gọi thẳng 1 API theo đúng contract.
// ============================================================

const MOCK_HUBS = [
  { id: 'HUB-01', name: 'Bách Khoa Dĩ An', address: 'ĐH Bách Khoa cơ sở Dĩ An, Bình Dương', isOpen: true, location: { lat: 10.8808, lng: 106.7830 }, availableVehicles: 16, totalSlots: 24, parking: { used: 16, total: 30 }, chargingPoints: { online: 8, total: 8 } },
  { id: 'HUB-02', name: 'Cổng Làng ĐH (Ngã ba 621)', address: 'Xa lộ Hà Nội, Thủ Đức', isOpen: true, location: { lat: 10.8703, lng: 106.8045 }, availableVehicles: 7, totalSlots: 40, parking: { used: 39, total: 44 }, chargingPoints: { online: 11, total: 12 } },
  { id: 'HUB-03', name: 'Dormitory Zone A', address: 'Ký túc xá khu A, Block A', isOpen: true, location: { lat: 10.8757, lng: 106.8008 }, availableVehicles: 31, totalSlots: 36, parking: { used: 30, total: 56 }, chargingPoints: { online: 10, total: 10 } },
  { id: 'HUB-04', name: 'Dormitory Zone B', address: 'Ký túc xá khu B, Dĩ An, Bình Dương', isOpen: true, location: { lat: 10.8830, lng: 106.7950 }, availableVehicles: 22, totalSlots: 32, parking: { used: 24, total: 40 }, chargingPoints: { online: 9, total: 10 } },
  { id: 'HUB-05', name: 'Library Hub', address: 'Thư viện Trung tâm ĐHQG-HCM, Linh Trung', isOpen: true, location: { lat: 10.8730, lng: 106.8025 }, availableVehicles: 12, totalSlots: 28, parking: { used: 22, total: 30 }, chargingPoints: { online: 3, total: 12 } },
  { id: 'HUB-06', name: 'Nhà Văn Hoá Sinh Viên', address: 'ĐHQG-HCM, Linh Trung, Thủ Đức', isOpen: true, location: { lat: 10.8745, lng: 106.8015 }, availableVehicles: 15, totalSlots: 22, parking: { used: 13, total: 26 }, chargingPoints: { online: 6, total: 6 } },
  { id: 'HUB-07', name: 'Hồ Đá', address: 'Khu vực Hồ Đá, Dĩ An, Bình Dương', isOpen: true, location: { lat: 10.8715, lng: 106.8070 }, availableVehicles: 3, totalSlots: 20, parking: { used: 24, total: 24 }, chargingPoints: { online: 6, total: 6 } },
  { id: 'HUB-08', name: 'Chợ Nhân Văn - Coopmart Linh Trung', address: 'Linh Trung, Thủ Đức', isOpen: false, location: { lat: 10.8695, lng: 106.7975 }, availableVehicles: 4, totalSlots: 18, parking: { used: 8, total: 22 }, chargingPoints: { online: 0, total: 6 } },
];

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

// ------------------------------------------------------------
// Lấy thô 4 API + join lại thành 1 mảng hub "đủ dùng" cho UI03.
// BE bỏ qua query param nên không cần truyền gì, luôn lấy toàn bộ.
// ------------------------------------------------------------
async function fetchJoinedHubs() {
  const [hubsRes, vehiclesRes, parkingRes, chargingRes] = await Promise.all([
    apiClient(API_ROUTES.HUBS),
    apiClient(API_ROUTES.VEHICLES),
    apiClient(API_ROUTES.PARKING),
    apiClient(API_ROUTES.CHARGING),
  ]);

  const hubs = hubsRes.data ?? [];
  const vehicles = vehiclesRes.data ?? [];
  const parkingSpaces = parkingRes.data ?? [];
  const chargingPoints = chargingRes.data ?? [];

  return hubs.map((hub) => {
    const hubVehicles = vehicles.filter((v) => v.currentHubId === hub.id);
    const hubParking = parkingSpaces.filter((p) => p.hubId === hub.id);
    const hubCharging = chargingPoints.filter((c) => c.hubId === hub.id);

    return {
      id: hub.id,
      name: hub.name,
      address: hub.address ?? '',
      isOpen: hub.status === 'ACTIVE', // DB dùng ACTIVE/INACTIVE, không phải "OPEN" như docs/ui03-05.md ghi
      location: { lat: hub.latitude, lng: hub.longitude },

      availableVehicles: hubVehicles.filter((v) => v.status === 'AVAILABLE').length,
      totalSlots: hub.totalParkingCapacity ?? hubParking.length,

      parking: {
        used: hubParking.filter((p) => p.status !== 'AVAILABLE').length,
        total: hubParking.length || hub.totalParkingCapacity || 0,
      },
      chargingPoints: {
        online: hubCharging.filter((c) => c.status === 'OPERATIONAL').length,
        total: hubCharging.length,
      },
    };
  });
}

function withMockFallback(hubs) {
  return hubs && hubs.length > 0 ? hubs : MOCK_HUBS;
}

function sortByDistance(hubs, fromLat, fromLng) {
  if (fromLat == null) return hubs;
  return [...hubs]
    .map((h) => ({ ...h, distanceMeters: haversineMeters(fromLat, fromLng, h.location.lat, h.location.lng) }))
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

// ============================================================
// 3 API tương ứng 3 nút Ride / Park / Charge.
// BE chưa lọc theo service nên cả 3 cùng gọi chung fetchJoinedHubs(),
// khác nhau ở cách SẮP XẾP/LỌC phía client — tạm thời là vậy cho tới
// khi BE code đúng docs/ui03-05.md (lúc đó bỏ hẳn logic join ở trên).
// ============================================================

export async function searchRideHubs({ lat, lng } = {}) {
  try {
    const hubs = await fetchJoinedHubs();
    const withVehicles = hubs.filter((h) => h.availableVehicles > 0);
    return withMockFallback(sortByDistance(withVehicles, lat, lng));
  } catch (err) {
    console.warn('[hubsApi] Ride search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export async function searchParkHubs({ lat, lng } = {}) {
  try {
    const hubs = await fetchJoinedHubs();
    const withSpace = hubs.filter((h) => h.parking.used < h.parking.total);
    return withMockFallback(sortByDistance(withSpace, lat, lng));
  } catch (err) {
    console.warn('[hubsApi] Park search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export async function searchChargeHubs({ lat, lng } = {}) {
  try {
    const hubs = await fetchJoinedHubs();
    const withPorts = hubs.filter((h) => h.chargingPoints.online > 0);
    return withMockFallback(sortByDistance(withPorts, lat, lng));
  } catch (err) {
    console.warn('[hubsApi] Charge search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export default { searchRideHubs, searchParkHubs, searchChargeHubs };
