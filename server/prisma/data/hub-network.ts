/**
 * Eight proposed mobility hubs, not a claim that these facilities already exist.
 * Hub database fields (including coordinates and parking capacity) live in hubs.ts.
 * This file only configures expected inventory counts and geographic provenance.
 * See ../README.md for the reviewed OpenStreetMap sources.
 */
export interface HubSite {
  id: string;
  fleetSize: number;
  chargingPoints: number;
  osmSiteUrl: string;
  placement: string;
}

// Stable hub-1..3 IDs keep existing bookings, trips and incident references valid.
export const HUB_NETWORK: readonly HubSite[] = [
  {
    "id": "hub-1",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/488618561",
    "placement": "Trong polygon bãi xe hiện hữu gần thư viện; tránh các lối đi và khối nhà."
  },
  {
    "id": "hub-2",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419351449",
    "placement": "Trong khuôn viên KTX B, gần cổng phía Mạc Đĩnh Chi; ngoài các tòa nhà và mặt đường."
  },
  {
    "id": "hub-3",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/node/13097684021",
    "placement": "Điểm mặt đất gần lối tiếp cận phía bắc ga; không dùng tâm ga trên đường ray hoặc làn xe."
  },
  {
    "id": "hub-4",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419075735",
    "placement": "Khoảng sân trong khuôn viên gần điểm gửi xe A5; tránh tòa nhà A5 và đường nội bộ."
  },
  {
    "id": "hub-5",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/493448423",
    "placement": "Trong polygon nhà xe UIT; lệch khỏi đường Hàn Thuyên và các khối nhà học."
  },
  {
    "id": "hub-6",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/290397645",
    "placement": "Trong polygon bãi xe do International University quản lý, phía đông khu học tập."
  },
  {
    "id": "hub-7",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1564847836",
    "placement": "Trong polygon bãi xe phía tây khuôn viên; ở phía bắc hồ Ánh Dương, không nằm trong hồ."
  },
  {
    "id": "hub-8",
    "fleetSize": 500,
    "chargingPoints": 40,
    "osmSiteUrl": "https://www.openstreetmap.org/way/1419077158",
    "placement": "Trong polygon bãi xe của trường, lệch về một bên đường lưu thông nội bộ."
  }
];
