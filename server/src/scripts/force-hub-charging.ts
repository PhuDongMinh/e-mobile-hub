import 'dotenv/config';
import {
  ChargingPointStatus,
  ReservationStatus,
  SpaceAllocationType,
  VehicleCategory,
  VehicleStatus,
} from '@e-mobile-hub/shared/domain/enum';
import prisma from '../core/database/prisma.js';

interface CliOptions {
  hubId: string;
  count: number;
  minBattery: number;
  maxBattery: number;
  apiBaseUrl: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    hubId: 'hub-1',
    count: 24,
    minBattery: 50,
    maxBattery: 60,
    apiBaseUrl: process.env.SIM_API_URL || 'http://localhost:4000/api/v1',
  };

  for (const arg of argv) {
    if (arg.startsWith('--hub=')) {
      opts.hubId = arg.slice('--hub='.length);
    } else if (arg.startsWith('--count=')) {
      const n = Number(arg.slice('--count='.length));
      if (Number.isInteger(n) && n >= 1 && n <= 50) opts.count = n;
    } else if (arg.startsWith('--min-battery=')) {
      const n = Number(arg.slice('--min-battery='.length));
      if (Number.isFinite(n) && n >= 1 && n <= 99) opts.minBattery = n;
    } else if (arg.startsWith('--max-battery=')) {
      const n = Number(arg.slice('--max-battery='.length));
      if (Number.isFinite(n) && n >= 1 && n <= 99) opts.maxBattery = n;
    } else if (arg.startsWith('--api=')) {
      opts.apiBaseUrl = arg.slice('--api='.length);
    }
  }

  if (opts.maxBattery < opts.minBattery) {
    opts.maxBattery = opts.minBattery;
  }
  return opts;
}

async function apiRequest<T = any>(
  baseUrl: string,
  path: string,
  init: { method?: string; token?: string; body?: unknown } = {}
): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });

  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const msg = json?.error?.message || json?.message || `HTTP ${res.status}`;
    throw new Error(`[API ${init.method ?? 'GET'} ${path}] ${res.status}: ${msg}`);
  }
  return json?.data !== undefined ? json.data : json;
}

async function login(baseUrl: string, email: string, password: string): Promise<string> {
  const data = await apiRequest<{ token: string }>(baseUrl, '/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  if (!data?.token) {
    throw new Error(`Login failed for ${email}: no token returned`);
  }
  return data.token;
}

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));

  try {
    const token = await login(opts.apiBaseUrl, 'sys@demo.com', 'StaffPassword123!');

    // Lấy danh sách xe đã có đơn sạc active/pending trên hub để tránh trùng
    const activeReservations = await prisma.chargingReservation.findMany({
      where: {
        hubId: opts.hubId,
        source: 'HUB_VEHICLE',
        status: { in: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED] },
        vehicleId: { not: null },
      },
      select: { vehicleId: true },
    });
    const excludedVehicleIds = new Set<string>(
      activeReservations.map((r) => r.vehicleId).filter((id): id is string => Boolean(id))
    );

    // Đọc phân bổ loại xe của các trụ FLEXIBLE tại hub để chọn xe khớp trụ (dễ full 25/25 trụ khi Plug in trên UI)
    const flexChargers = await prisma.chargingPoint.findMany({
      where: {
        hubId: opts.hubId,
        status: {
          notIn: [ChargingPointStatus.MAINTENANCE, ChargingPointStatus.FAULTED, ChargingPointStatus.OFFLINE],
        },
        parkingSpace: { allocationType: SpaceAllocationType.FLEXIBLE },
      },
      include: { parkingSpace: true },
      orderBy: { code: 'asc' },
    });

    const targetCategories: VehicleCategory[] = [];
    for (let i = 0; i < opts.count; i++) {
      const ch = flexChargers[i % Math.max(1, flexChargers.length)];
      targetCategories.push(
        (ch?.parkingSpace?.allowedVehicleType as VehicleCategory) ?? VehicleCategory.E_MOTORCYCLE
      );
    }

    const items: Array<{ vehicleId: string; code: string; category: string; batterySoc: number; force: true }> = [];
    const span = opts.maxBattery - opts.minBattery + 1;

    for (let i = 0; i < targetCategories.length; i++) {
      const category = targetCategories[i]!;
      const candidate = await prisma.vehicle.findFirst({
        where: {
          currentHubId: opts.hubId,
          status: VehicleStatus.AVAILABLE,
          id: { notIn: [...excludedVehicleIds] },
          vehicleType: { category },
        },
        orderBy: { code: 'asc' },
      });
      if (!candidate) continue;

      excludedVehicleIds.add(candidate.id);
      const batterySoc = opts.minBattery + (i % span);
      items.push({
        vehicleId: candidate.id,
        code: candidate.code,
        category,
        batterySoc,
        force: true,
      });
    }

    if (items.length === 0) {
      throw new Error(`Không tìm thấy xe AVAILABLE phù hợp tại ${opts.hubId}.`);
    }

    await apiRequest(opts.apiBaseUrl, '/charging/fleet-requests/batch', {
      method: 'POST',
      token,
      body: {
        hubId: opts.hubId,
        items: items.map(({ vehicleId, force, batterySoc }) => ({ vehicleId, force, batterySoc })),
      },
    });

    console.log(
      `\n⚡ Đã Force ${items.length} xe (pin ${opts.minBattery}%–${opts.maxBattery}%) vào Pending Queue của ${opts.hubId} (chưa Plug in):`
    );
    for (const item of items.slice(0, 8)) {
      console.log(`   - ${item.code} (${item.category}) · ${item.batterySoc}% · FORCE`);
    }
    if (items.length > 8) {
      console.log(`   ... và ${items.length - 8} xe khác.`);
    }
    console.log(`\n👉 Mở /hub/charging (${opts.hubId}) để xem hàng đợi và bấm Plug in thủ công.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('\n❌ Force script failed:', err?.message || err);
  process.exit(1);
});
