import type { Prisma } from '../../src/generated/prisma/index.js';
import { BASELINE_TIME } from './seed-time.js';

// Explicit seed records. Edit this file, then run the database seed to apply changes.
export const HUBS: Prisma.HubCreateInput[] = [
  {
    "id": "hub-1",
    "name": "Hub Bách Khoa – CS2",
    "latitude": 10.88075,
    "longitude": 106.80455,
    "address": "Bãi xe gần Thư viện ĐHBK, cơ sở Dĩ An, khu đô thị ĐHQG-HCM",
    "totalParkingCapacity": 580,
    "maxHubPowerKw": 45,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-2",
    "name": "Hub KTX B",
    "latitude": 10.88215,
    "longitude": 106.78235,
    "address": "Sân tiếp cận phía đường Mạc Đĩnh Chi, KTX B ĐHQG-HCM",
    "totalParkingCapacity": 600,
    "maxHubPowerKw": 45,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-3",
    "name": "Ga Đại học Quốc gia",
    "latitude": 10.86657,
    "longitude": 106.80086,
    "address": "Khoảng sân phía bắc lối tiếp cận ga Đại học Quốc gia, hướng khu đô thị ĐHQG-HCM",
    "totalParkingCapacity": 600,
    "maxHubPowerKw": 45,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-4",
    "name": "Hub KTX A",
    "latitude": 10.875568,
    "longitude": 106.8064,
    "address": "Sân tiếp cận gần khu nhà A5, KTX A ĐHQG-HCM, trục Tạ Quang Bửu",
    "totalParkingCapacity": 600,
    "maxHubPowerKw": 45,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-5",
    "name": "Hub UIT",
    "latitude": 10.87135,
    "longitude": 106.80288,
    "address": "Bãi xe UIT, đường Hàn Thuyên, khu đô thị ĐHQG-HCM",
    "totalParkingCapacity": 580,
    "maxHubPowerKw": 30,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-6",
    "name": "Hub IU",
    "latitude": 10.87835,
    "longitude": 106.80203,
    "address": "Bãi xe Đại học Quốc tế, khu Quảng trường Sáng tạo, ĐHQG-HCM",
    "totalParkingCapacity": 550,
    "maxHubPowerKw": 30,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-7",
    "name": "Hub USSH",
    "latitude": 10.8706,
    "longitude": 106.79825,
    "address": "Bãi xe phía tây khuôn viên Đại học KHXH&NV, cơ sở trong khu đô thị ĐHQG-HCM",
    "totalParkingCapacity": 560,
    "maxHubPowerKw": 30,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
  {
    "id": "hub-8",
    "name": "Hub Khoa học Sức khỏe",
    "latitude": 10.888482,
    "longitude": 106.7984634,
    "address": "Bãi xe Đại học Khoa học Sức khỏe, đường Hải Thượng Lãn Ông, khu đô thị ĐHQG-HCM",
    "totalParkingCapacity": 550,
    "maxHubPowerKw": 30,
    "status": "ACTIVE",
    "createdAt": BASELINE_TIME,
    "updatedAt": BASELINE_TIME
  },
];
