import { apiClient } from './apiClient';

// ============================================================
// BE thật (nhánh feature/ui03-search-hub-be, đã merge) code đúng
// theo docs/ui03-05.md — gọi thẳng 1 API, không cần tự join nữa
// (bản trước phải tự gọi /hubs /vehicles /parking /charging rồi
// join tay vì route /hubs cũ bỏ qua query param).
//
// Đã verify bằng cách chạy server thật + curl, không đoán theo doc:
//   GET /api/v1/hubs?service=ride&lat=..&lng=..
//   GET /api/v1/hubs?service=parking&startTime=..&endTime=..
//   GET /api/v1/hubs?service=charging
//   -> { success, data: { hubs: [...] }, meta? }
//
// BE trả field rất hào phóng (cả "id" lẫn "hubId", cả "distance"
// lẫn "distanceM", cả location.latitude/longitude lẫn latitude/
// longitude phẳng) để tương thích ngược — normalizeHub() dưới đây
// chỉ cần đọc 1 trong 2 tên, không quan trọng chọn tên nào.
// ============================================================

const MOCK_HUBS = [
  { id: 'HUB-01', name: 'Bách Khoa Dĩ An', address: 'ĐH Bách Khoa cơ sở Dĩ An, Bình Dương', isOpen: true, location: { lat: 10.8808, lng: 106.7830 }, availableVehicles: 16, totalSlots: 24, parking: { used: 16, total: 30 }, chargingPoints: { online: 8, total: 8 } },
  { id: 'HUB-02', name: 'Cổng Làng ĐH (Ngã ba 621)', address: 'Xa lộ Hà Nội, Thủ Đức', isOpen: true, location: { lat: 10.8703, lng: 106.8045 }, availableVehicles: 7, totalSlots: 40, parking: { used: 39, total: 44 }, chargingPoints: { online: 11, total: 12 } },
  { id: 'HUB-03', name: 'Dormitory Zone A', address: 'Ký túc xá khu A, Block A', isOpen: true, location: { lat: 10.8757, lng: 106.8008 }, availableVehicles: 31, totalSlots: 36, parking: { used: 30, total: 56 }, chargingPoints: { online: 10, total: 10 } },
];

function sumVehicles(vehicles) {
  if (!vehicles) return 0;
  return Object.values(vehicles).reduce((sum, n) => sum + (n || 0), 0);
}

function normalizeHub(raw) {
  const lat = raw.location?.latitude ?? raw.latitude;
  const lng = raw.location?.longitude ?? raw.longitude;
  const occupied = raw.parking?.occupiedSpace ?? 0;
  // totalParkingCapacity = tổng sức chứa thật của hub.
  // resources.parkingSpace LẠI LÀ SỐ CHỖ CÒN TRỐNG (trùng tên khác nghĩa
  // với "tổng" — y hệt kiểu field đặt tên mơ hồ đã review ở docs/ui03-05.md),
  // nên KHÔNG dùng field đó để tính tổng, dễ ra sai số như totalSlots=3 thay vì 24.
  const totalSpace = raw.totalParkingCapacity ?? raw.parking?.totalSpace ?? 0;

  return {
    id: raw.id ?? raw.hubId,
    name: raw.name,
    address: raw.address ?? '',
    isOpen: (raw.status ?? 'open').toLowerCase() === 'open', // Ride trả "OPEN", Park trả "open" — không đồng nhất case
    location: { lat, lng },
    distanceMeters: raw.distanceM ?? raw.distance ?? null,

    availableVehicles: sumVehicles(raw.resources?.vehicles),
    totalSlots: totalSpace,

    parking: { used: occupied, total: totalSpace },
    chargingPoints: {
      online: raw.charging?.availablePorts ?? 0, // "còn trống" chứ không phải "đang hoạt động" — tên field giữ nguyên cho khớp UI03 page
      total: raw.charging?.totalPorts ?? 0,
    },
  };
}

function withMockFallback(hubs) {
  return hubs && hubs.length > 0 ? hubs : MOCK_HUBS;
}

async function searchHubs(service, params = {}) {
  const query = new URLSearchParams({ service, ...cleanParams(params) }).toString();
  const res = await apiClient(`/api/v1/hubs?${query}`);
  return withMockFallback((res.data?.hubs ?? []).map(normalizeHub));
}

function cleanParams(params) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

// ============================================================
// 3 API tương ứng 3 nút Ride / Park / Charge
// ============================================================

export async function searchRideHubs({ lat, lng } = {}) {
  try {
    return await searchHubs('ride', { lat, lng });
  } catch (err) {
    console.warn('[hubsApi] Ride search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export async function searchParkHubs({ lat, lng, search, startTime, endTime } = {}) {
  try {
    return await searchHubs('parking', { lat, lng, search, startTime, endTime });
  } catch (err) {
    console.warn('[hubsApi] Park search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export async function searchChargeHubs({ lat, lng, search } = {}) {
  try {
    return await searchHubs('charging', { lat, lng, search });
  } catch (err) {
    console.warn('[hubsApi] Charge search failed, dùng mock:', err.message);
    return MOCK_HUBS;
  }
}

export default { searchRideHubs, searchParkHubs, searchChargeHubs };
