import { Prisma } from '../src/generated/prisma/index.js';

const TABLES = {
  parking: {
    table: 'parking_spaces',
    fields: {
      id: 'id', hubId: 'hub_id', slotNumber: 'slot_number', allocationType: 'allocation_type',
      allowedVehicleType: 'allowed_vehicle_type', status: 'status', createdAt: 'created_at', updatedAt: 'updated_at',
    },
  },
  charging: {
    table: 'charging_points',
    fields: {
      id: 'id', hubId: 'hub_id', parkingSpaceId: 'parking_space_id', code: 'code', model: 'model',
      maxPowerKw: 'max_power_kw', status: 'status', createdAt: 'created_at', updatedAt: 'updated_at',
    },
  },
  vehicles: {
    table: 'vehicles',
    fields: {
      id: 'id', vehicleTypeId: 'vehicle_type_id', code: 'code', plateNumber: 'plate_number',
      currentHubId: 'current_hub_id', currentParkingSpaceId: 'current_parking_space_id', status: 'status',
      currentBatterySoc: 'current_battery_soc', totalDistanceKm: 'total_distance_km',
      createdAt: 'created_at', updatedAt: 'updated_at',
    },
  },
} as const;

/** Batch upsert avoids ~9,000 individual round trips on the campus-size seed. */
export async function seedResourceRows<T extends object>(
  db: Prisma.TransactionClient,
  kind: keyof typeof TABLES,
  rows: readonly T[],
): Promise<void> {
  const { table, fields } = TABLES[kind];
  // SQL identifiers come exclusively from the static allowlist above; values
  // remain a bound JSON parameter. PostgreSQL converts enums/dates using the
  // destination table's composite type, so no string-built value SQL is needed.
  const identifier = (value: string) => Prisma.raw(`"${value}"`);
  const columns = Object.values(fields);
  const columnSql = Prisma.join(columns.map(identifier));
  const updates = Prisma.join(columns.filter((column) => column !== 'id').map((column) =>
    Prisma.sql`${identifier(column)} = EXCLUDED.${identifier(column)}`,
  ));

  for (let offset = 0; offset < rows.length; offset += 250) {
    const batch = rows.slice(offset, offset + 250).map((row) => {
      const input = row as Record<string, unknown>;
      if (typeof input.id !== 'string' || !input.id) throw new Error(`Missing seed ID in ${table}.`);
      return Object.fromEntries(Object.entries(fields).map(([property, column]) => [column, input[property] ?? null]));
    });
    await db.$executeRaw(Prisma.sql`
      INSERT INTO ${identifier(table)} (${columnSql})
      SELECT ${columnSql}
      FROM jsonb_populate_recordset(NULL::${identifier(table)}, ${JSON.stringify(batch)}::jsonb)
      ON CONFLICT ("id") DO UPDATE SET ${updates}
    `);
  }
}
