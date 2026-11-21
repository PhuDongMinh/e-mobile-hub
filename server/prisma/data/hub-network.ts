/**
 * Eight proposed mobility hubs, not a claim that these facilities already exist.
 * Coordinates are ground-level pins reviewed against OpenStreetMap parking,
 * campus, building, road and water geometry. See ../README.md for provenance.
 * Capacity describes this simulation's inventory, not a surveyed building plan.
 */
export interface HubSite {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  parkingCapacity: number;
  fleetSize: number;
  chargingPoints: number;
  osmSiteUrl: string;
  placement: string;
}

// Stable hub-1..3 IDs keep existing bookings, trips and incident references valid.
export const HUB_NETWORK: readonly HubSite[] = [
  {
    "id": "hub-1",
    "name": "Hub Bách Khoa – CS2",
    "address": "Bãi xe gần Thư viện ĐHBK, cơ sở Dĩ An, khu đô thị ĐHQG-HCM",
    "latitude": 10.88075,
    "longitude": 106.80455,
    "parkingCapacity": 580,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/488618561",
    "placement": "Trong polygon bãi xe hiện hữu gần thư viện; tránh các lối đi và khối nhà."
  },
  {
    "id": "hub-2",
    "name": "Hub KTX B",
    "address": "Sân tiếp cận phía đường Mạc Đĩnh Chi, KTX B ĐHQG-HCM",
    "latitude": 10.88215,
    "longitude": 106.78235,
    "parkingCapacity": 600,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419351449",
    "placement": "Trong khuôn viên KTX B, gần cổng phía Mạc Đĩnh Chi; ngoài các tòa nhà và mặt đường."
  },
  {
    "id": "hub-3",
    "name": "Ga Đại học Quốc gia",
    "address": "Khoảng sân phía bắc lối tiếp cận ga Đại học Quốc gia, hướng khu đô thị ĐHQG-HCM",
    "latitude": 10.86657,
    "longitude": 106.80086,
    "parkingCapacity": 600,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/node/13097684021",
    "placement": "Điểm mặt đất gần lối tiếp cận phía bắc ga; không dùng tâm ga trên đường ray hoặc làn xe."
  },
  {
    "id": "hub-4",
    "name": "Hub KTX A",
    "address": "Sân tiếp cận gần khu nhà A5, KTX A ĐHQG-HCM, trục Tạ Quang Bửu",
    "latitude": 10.875568,
    "longitude": 106.8064,
    "parkingCapacity": 600,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419075735",
    "placement": "Khoảng sân trong khuôn viên gần điểm gửi xe A5; tránh tòa nhà A5 và đường nội bộ."
  },
  {
    "id": "hub-5",
    "name": "Hub UIT",
    "address": "Bãi xe UIT, đường Hàn Thuyên, khu đô thị ĐHQG-HCM",
    "latitude": 10.87135,
    "longitude": 106.80288,
    "parkingCapacity": 580,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/493448423",
    "placement": "Trong polygon nhà xe UIT; lệch khỏi đường Hàn Thuyên và các khối nhà học."
  },
  {
    "id": "hub-6",
    "name": "Hub IU",
    "address": "Bãi xe Đại học Quốc tế, khu Quảng trường Sáng tạo, ĐHQG-HCM",
    "latitude": 10.87835,
    "longitude": 106.80203,
    "parkingCapacity": 550,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/290397645",
    "placement": "Trong polygon bãi xe do International University quản lý, phía đông khu học tập."
  },
  {
    "id": "hub-7",
    "name": "Hub USSH",
    "address": "Bãi xe phía tây khuôn viên Đại học KHXH&NV, cơ sở trong khu đô thị ĐHQG-HCM",
    "latitude": 10.8706,
    "longitude": 106.79825,
    "parkingCapacity": 560,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1564847836",
    "placement": "Trong polygon bãi xe phía tây khuôn viên; ở phía bắc hồ Ánh Dương, không nằm trong hồ."
  },
  {
    "id": "hub-8",
    "name": "Hub Khoa học Sức khỏe",
    "address": "Bãi xe Đại học Khoa học Sức khỏe, đường Hải Thượng Lãn Ông, khu đô thị ĐHQG-HCM",
    "latitude": 10.888482,
    "longitude": 106.7984634,
    "parkingCapacity": 550,
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419077158",
    "placement": "Trong polygon bãi xe của trường, lệch về một bên đường lưu thông nội bộ."
  }
];
