export const fetchHubs = async () => {
  return Promise.resolve({
    status: "success",
    data: [
      { id: "HUB-01", name: "Bách Khoa Dĩ An", address: "ĐH Bách Khoa cơ sở Dĩ An, Bình Dương", isOpen: true, location: { lat: 10.8808, lng: 106.7830 }, availableVehicles: 16, totalSlots: 24, parking: { used: 16, total: 30 }, chargingPoints: { online: 8, total: 8 } },
      { id: "HUB-02", name: "Cổng Làng ĐH (Ngã ba 621)", address: "Xa lộ Hà Nội, Thủ Đức", isOpen: true, location: { lat: 10.8703, lng: 106.8045 }, availableVehicles: 7, totalSlots: 40, parking: { used: 39, total: 44 }, chargingPoints: { online: 11, total: 12 } },
      { id: "HUB-03", name: "Dormitory Zone A", address: "Ký túc xá khu A, Block A", isOpen: true, location: { lat: 10.8757, lng: 106.8008 }, availableVehicles: 31, totalSlots: 36, parking: { used: 30, total: 56 }, chargingPoints: { online: 10, total: 10 } },
      { id: "HUB-04", name: "Dormitory Zone B", address: "Ký túc xá khu B, Dĩ An, Bình Dương", isOpen: true, location: { lat: 10.8830, lng: 106.7950 }, availableVehicles: 22, totalSlots: 32, parking: { used: 24, total: 40 }, chargingPoints: { online: 9, total: 10 } },
      { id: "HUB-05", name: "Library Hub", address: "Thư viện Trung tâm ĐHQG-HCM, Linh Trung", isOpen: true, location: { lat: 10.8730, lng: 106.8025 }, availableVehicles: 12, totalSlots: 28, parking: { used: 22, total: 30 }, chargingPoints: { online: 3, total: 12 } },
      { id: "HUB-06", name: "Nhà Văn Hoá Sinh Viên", address: "ĐHQG-HCM, Linh Trung, Thủ Đức", isOpen: true, location: { lat: 10.8745, lng: 106.8015 }, availableVehicles: 15, totalSlots: 22, parking: { used: 13, total: 26 }, chargingPoints: { online: 6, total: 6 } },
      { id: "HUB-07", name: "Hồ Đá", address: "Khu vực Hồ Đá, Dĩ An, Bình Dương", isOpen: true, location: { lat: 10.8715, lng: 106.8070 }, availableVehicles: 3, totalSlots: 20, parking: { used: 24, total: 24 }, chargingPoints: { online: 6, total: 6 } },
      { id: "HUB-08", name: "Chợ Nhân Văn - Coopmart Linh Trung", address: "Linh Trung, Thủ Đức", isOpen: false, location: { lat: 10.8695, lng: 106.7975 }, availableVehicles: 4, totalSlots: 18, parking: { used: 8, total: 22 }, chargingPoints: { online: 0, total: 6 } },
    ]
  });
};
