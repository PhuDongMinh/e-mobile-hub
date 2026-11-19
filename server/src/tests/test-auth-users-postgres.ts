import assert from 'node:assert/strict';
import http from 'node:http';
import { Role, UserStatus } from '@e-mobile-hub/shared/domain/enum';
import {
  AuthErrorCode,
  HubErrorCode,
  ParkingErrorCode,
  UserErrorCode,
} from '@e-mobile-hub/shared/domain/error-codes';
import { createApp } from '../app.js';
import prisma from '../core/database/prisma.js';
import { UserPrismaRepository } from '../modules/users/repository/user.prisma.repo.js';

async function requestJson(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

function isoVnOffset(hoursFromNow: number): string {
  const target = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const vnMs = target.getTime() + 7 * 60 * 60 * 1000;
  const shifted = new Date(vnMs);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+07:00`;
}

async function runAuthUsersPostgresTests() {
  console.log('🔐 Running Auth & Users PostgreSQL End-to-End Tests...\n');

  const { app } = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const suffix = String(Date.now()).slice(-7);
  const studentEmail = `pgtest.${suffix}@hcmut.edu.vn`;
  const studentCode = `24${suffix}`;
  const studentPassword = 'StudentPassword123!';
  const staffEmail = `staff.${suffix}@demo.com`;
  const staffPassword = 'StaffPassword123!';

  const createdUserIds: string[] = [];
  const createdReservationIds: string[] = [];

  try {
    // 1. Register new student -> persisted in PostgreSQL
    const regRes = await requestJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: studentEmail,
        password: studentPassword,
        fullName: 'PG Integration Student',
        studentId: studentCode,
      },
    });
    assert.equal(regRes.status, 201, `Expected 201 on register, got ${JSON.stringify(regRes.body)}`);
    const registeredStudent = regRes.body.data;
    assert.ok(registeredStudent.id);
    assert.equal(registeredStudent.email, studentEmail);
    assert.equal(registeredStudent.studentId, studentCode);
    assert.equal(registeredStudent.role, Role.STUDENT);
    assert.equal(registeredStudent.status, UserStatus.ACTIVE);
    assert.equal(registeredStudent.passwordHash, undefined);
    createdUserIds.push(registeredStudent.id);

    const dbStudent = await prisma.user.findUnique({ where: { id: registeredStudent.id } });
    assert.ok(dbStudent, 'Registered student must exist in PostgreSQL users table');
    console.log('✅ Step 1: POST /auth/register persisted student in PostgreSQL');

    // 2. Validation & Duplicate constraints (email + studentId P2002 -> 409)
    const badDomainRes = await requestJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: 'bad@gmail.com',
        password: studentPassword,
        fullName: 'Bad Domain',
        studentId: `99${suffix}`,
      },
    });
    assert.equal(badDomainRes.status, 400);
    assert.equal(badDomainRes.body.code, AuthErrorCode.INVALID_EMAIL_DOMAIN);

    const dupEmailRes = await requestJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: studentEmail,
        password: studentPassword,
        fullName: 'Dup Email',
        studentId: `88${suffix}`,
      },
    });
    assert.equal(dupEmailRes.status, 409);
    assert.equal(dupEmailRes.body.code, AuthErrorCode.EMAIL_ALREADY_EXISTS);

    const dupStudentIdRes = await requestJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: {
        email: `other.${suffix}@hcmut.edu.vn`,
        password: studentPassword,
        fullName: 'Dup Student ID',
        studentId: studentCode,
      },
    });
    assert.equal(dupStudentIdRes.status, 409);
    assert.equal(dupStudentIdRes.body.code, AuthErrorCode.STUDENT_ID_ALREADY_EXISTS);
    console.log('✅ Step 2: Duplicate email & studentId constraints map to 409 properly');

    // 3. Login + /auth/me + Demo Login + Seed Credentials
    const loginRes = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: studentEmail, password: studentPassword },
    });
    assert.equal(loginRes.status, 200);
    const studentToken = loginRes.body.data.token as string;
    assert.ok(studentToken);
    assert.equal(loginRes.body.data.user.passwordHash, undefined);

    const badPassRes = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: studentEmail, password: 'WrongPassword!' },
    });
    assert.equal(badPassRes.status, 401);
    assert.equal(badPassRes.body.code, AuthErrorCode.INVALID_CREDENTIALS);

    const meRes = await requestJson(baseUrl, '/api/v1/auth/me', { token: studentToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.id, registeredStudent.id);

    const noAuthMe = await requestJson(baseUrl, '/api/v1/auth/me');
    assert.equal(noAuthMe.status, 401);

    const seedStudentLogin = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@hcmut.edu.vn', password: 'StudentPassword123!' },
    });
    assert.equal(seedStudentLogin.status, 200, 'Seeded student@hcmut.edu.vn must log in with StudentPassword123!');

    const seedSysLogin = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'sys@demo.com', password: 'StaffPassword123!' },
    });
    assert.equal(seedSysLogin.status, 200, 'Seeded sys@demo.com must log in with StaffPassword123!');
    const sysToken = seedSysLogin.body.data.token as string;

    const demoStudentRes = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.STUDENT },
    });
    assert.equal(demoStudentRes.status, 200);
    assert.equal(demoStudentRes.body.data.user.email, 'student@hcmut.edu.vn');

    const demoHubRes = await requestJson(baseUrl, '/api/v1/auth/demo-login', {
      method: 'POST',
      body: { role: Role.HUB_OPERATOR },
    });
    assert.equal(demoHubRes.status, 200);
    assert.equal(demoHubRes.body.data.user.email, 'hub@demo.com');
    console.log('✅ Step 3: Login, /auth/me, seed passwords, and demo-login verified');

    // 4. Cross-module PostgreSQL FK test: newly registered student books parking
    const bookRes = await requestJson(baseUrl, '/api/v1/parking/reservations', {
      method: 'POST',
      token: studentToken,
      body: {
        hubId: 'hub-1',
        slotId: 'parking-11',
        vehicleCategory: 'E_BIKE',
        startTime: isoVnOffset(18),
        endTime: isoVnOffset(20),
      },
    });
    assert.equal(bookRes.status, 201, `Expected 201 booking for new PG user, got ${JSON.stringify(bookRes.body)}`);
    createdReservationIds.push(bookRes.body.data.id);

    const dbReservation = await prisma.parkingReservation.findUnique({
      where: { id: bookRes.body.data.id },
    });
    assert.equal(dbReservation?.userId, registeredStudent.id);

    const bookingDetail = await requestJson(
      baseUrl,
      `/api/v1/parking/reservations/${bookRes.body.data.bookingCode}`,
      { token: studentToken }
    );
    assert.equal(bookingDetail.status, 200);
    assert.equal(bookingDetail.body.data.bookingCode, bookRes.body.data.bookingCode);
    console.log('✅ Step 4: Registered student created real PostgreSQL ParkingReservation (FK verified)');

    // 5. Blocked user persistence sync (blockedUntil -> Parking 403)
    const userRepo = new UserPrismaRepository();
    await userRepo.update(registeredStudent.id, {
      blockedUntil: new Date(Date.now() + 60 * 60 * 1000),
    });

    const blockedBookRes = await requestJson(baseUrl, '/api/v1/parking/reservations', {
      method: 'POST',
      token: studentToken,
      body: {
        hubId: 'hub-2',
        slotId: 'parking-13',
        vehicleCategory: 'E_BIKE',
        startTime: isoVnOffset(18),
        endTime: isoVnOffset(20),
      },
    });
    assert.equal(blockedBookRes.status, 403);
    assert.equal(blockedBookRes.body.code, ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW);

    const noshowLogin = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'noshow@hcmut.edu.vn', password: 'StudentPassword123!' },
    });
    assert.equal(noshowLogin.status, 200);
    const seededNoshowBook = await requestJson(baseUrl, '/api/v1/parking/reservations', {
      method: 'POST',
      token: noshowLogin.body.data.token,
      body: {
        hubId: 'hub-2',
        slotId: 'parking-13',
        vehicleCategory: 'E_BIKE',
        startTime: isoVnOffset(18),
        endTime: isoVnOffset(20),
      },
    });
    assert.equal(seededNoshowBook.status, 403);
    assert.equal(seededNoshowBook.body.code, ParkingErrorCode.USER_RESERVATION_BLOCKED_NOSHOW);
    console.log('✅ Step 5: blockedUntil PostgreSQL persistence & seeded no-show block verified');

    // 6. Staff creation RBAC + P2003 hub check + GET /users & GET /users/:id
    const forbiddenCreateStaff = await requestJson(baseUrl, '/api/v1/users/staff', {
      method: 'POST',
      token: studentToken,
      body: {
        email: staffEmail,
        password: staffPassword,
        fullName: 'Forbidden Staff',
        role: Role.HUB_OPERATOR,
        managedHubId: 'hub-1',
      },
    });
    assert.equal(forbiddenCreateStaff.status, 403);

    const missingHubStaff = await requestJson(baseUrl, '/api/v1/users/staff', {
      method: 'POST',
      token: sysToken,
      body: {
        email: `badhub.${suffix}@demo.com`,
        password: staffPassword,
        fullName: 'Missing Hub Staff',
        role: Role.HUB_OPERATOR,
        managedHubId: 'hub-does-not-exist',
      },
    });
    assert.equal(missingHubStaff.status, 404);
    assert.equal(missingHubStaff.body.code, HubErrorCode.HUB_NOT_FOUND);

    const createStaffRes = await requestJson(baseUrl, '/api/v1/users/staff', {
      method: 'POST',
      token: sysToken,
      body: {
        email: staffEmail,
        password: staffPassword,
        fullName: 'PG Hub Operator',
        role: Role.HUB_OPERATOR,
        managedHubId: 'hub-1',
      },
    });
    assert.equal(createStaffRes.status, 201, `Expected 201 creating staff, got ${JSON.stringify(createStaffRes.body)}`);
    const newStaff = createStaffRes.body.data;
    assert.equal(newStaff.role, Role.HUB_OPERATOR);
    assert.equal(newStaff.managedHubId, 'hub-1');
    assert.equal(newStaff.passwordHash, undefined);
    createdUserIds.push(newStaff.id);

    const staffLoginRes = await requestJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: staffEmail, password: staffPassword },
    });
    assert.equal(staffLoginRes.status, 200);

    const listUsersRes = await requestJson(baseUrl, '/api/v1/users', { token: sysToken });
    assert.equal(listUsersRes.status, 200);
    const allUsers: any[] = listUsersRes.body.data;
    assert.ok(allUsers.some((u) => u.id === registeredStudent.id));
    assert.ok(allUsers.some((u) => u.id === newStaff.id));
    assert.ok(allUsers.every((u) => u.passwordHash === undefined));

    const getOneRes = await requestJson(baseUrl, `/api/v1/users/${registeredStudent.id}`, {
      token: sysToken,
    });
    assert.equal(getOneRes.status, 200);
    assert.equal(getOneRes.body.data.email, studentEmail);

    const getMissingRes = await requestJson(baseUrl, '/api/v1/users/nonexistent-user-id', {
      token: sysToken,
    });
    assert.equal(getMissingRes.status, 404);
    assert.equal(getMissingRes.body.code, UserErrorCode.USER_NOT_FOUND);
    console.log('✅ Step 6: Staff creation, P2003 Hub 404 mapping, and GET /users* verified');

    console.log('\n🎉 All Auth & Users PostgreSQL Tests Passed!');
  } finally {
    if (createdReservationIds.length > 0) {
      await prisma.parkingSession.deleteMany({
        where: { parkingReservationId: { in: createdReservationIds } },
      });
      await prisma.parkingReservation.deleteMany({
        where: { id: { in: createdReservationIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
}

runAuthUsersPostgresTests().catch((err) => {
  console.error('❌ Auth & Users PostgreSQL tests failed:', err);
  process.exit(1);
});
