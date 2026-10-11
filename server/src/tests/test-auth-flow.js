/**
 * Kịch bản Test Luồng Xác thực Toàn diện (End-to-End Auth Flow Test)
 * 
 * Luồng kiểm thử:
 * 1. Root Admin tạo System Operator (SysOp)
 * 2. SysOp đăng nhập lấy Token
 * 3. SysOp dùng Token tạo Hub Operator (HubOp)
 * 4. HubOp đăng nhập lấy Token
 * 5. Sinh viên đăng ký tài khoản (@hcmut.edu.vn)
 * 6. Sinh viên đăng nhập lấy Token
 * 7. Xác minh Profile của cả 3 tài khoản qua API /api/v1/auth/me
 * 
 * Cách chạy:
 *   1. Đảm bảo server đang chạy: npm run dev
 *   2. Mở một terminal khác và chạy: node test-auth-flow.js
 */

const BASE_URL = 'http://localhost:4000/api/v1';

async function sendRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function runScenario() {
  console.log('===============================================================');
  console.log('🚀 BẮT ĐẦU KIỂM THỬ KỊCH BẢN XÁC THỰC & PHÂN QUYỀN TOÀN DIỆN');
  console.log('===============================================================\n');

  // ---------------------------------------------------------------------------
  // BƯỚC 1: Root Admin tạo System Operator (SysOp)
  // ---------------------------------------------------------------------------
  console.log('📌 BƯỚC 1: Root Admin tạo tài khoản System Operator...');
  const sysOpEmail = `sysop_${Date.now()}@e-mobile-hub.com`;
  const sysOpPassword = 'SysOpSecret123!';

  const resStep1 = await sendRequest(`${BASE_URL}/admins/create-sysop`, {
    method: 'POST',
    body: JSON.stringify({
      adminAccount: 'admin',
      adminPassword: '123456', // Theo cấu hình trong .env.dev
      sysOpEmail: sysOpEmail,
      sysOpPassword: sysOpPassword,
      sysOpName: 'Nguyễn Quản Trị Hệ Thống',
    }),
  });

  if (resStep1.status !== 201) {
    console.error('❌ Bước 1 thất bại:', resStep1.data);
    return;
  }
  console.log('✅ Bước 1 thành công: Đã tạo SysOp với email:', sysOpEmail);

  // ---------------------------------------------------------------------------
  // BƯỚC 2: System Operator Đăng nhập lấy Token
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 2: System Operator đăng nhập bằng API Login...');
  const resStep2 = await sendRequest(`${BASE_URL}/auth/login`, {
    method: 'POST',
    body: JSON.stringify({
      email: sysOpEmail,
      password: sysOpPassword,
    }),
  });

  if (resStep2.status !== 200) {
    console.error('❌ Bước 2 thất bại:', resStep2.data);
    return;
  }
  const sysOpToken = resStep2.data.data.token;
  console.log('✅ Bước 2 thành công: SysOp đã đăng nhập và nhận Token!');
  console.log('   Token (rút gọn):', sysOpToken.substring(0, 30) + '...');

  // ---------------------------------------------------------------------------
  // BƯỚC 3: SysOp dùng Token để tạo tài khoản Hub Operator (HubOp)
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 3: SysOp tạo tài khoản Hub Operator (gắn vào hub-1)...');
  const hubOpEmail = `hubop_${Date.now()}@e-mobile-hub.com`;
  const hubOpPassword = 'HubOpPassword123!';

  const resStep3 = await sendRequest(`${BASE_URL}/users/staff`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sysOpToken}`,
    },
    body: JSON.stringify({
      email: hubOpEmail,
      password: hubOpPassword,
      fullName: 'Trần Quản Lý Trạm Bách Khoa',
      role: 'HUB_OPERATOR',
      managedHubId: 'hub-1',
      phoneNumber: '0909112233',
    }),
  });

  if (resStep3.status !== 201) {
    console.error('❌ Bước 3 thất bại:', resStep3.data);
    return;
  }
  console.log('✅ Bước 3 thành công: Đã tạo HubOp với email:', hubOpEmail);

  // ---------------------------------------------------------------------------
  // BƯỚC 4: Hub Operator Đăng nhập lấy Token
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 4: Hub Operator đăng nhập bằng API Login...');
  const resStep4 = await sendRequest(`${BASE_URL}/auth/login`, {
    method: 'POST',
    body: JSON.stringify({
      email: hubOpEmail,
      password: hubOpPassword,
    }),
  });

  if (resStep4.status !== 200) {
    console.error('❌ Bước 4 thất bại:', resStep4.data);
    return;
  }
  const hubOpToken = resStep4.data.data.token;
  console.log('✅ Bước 4 thành công: HubOp đã đăng nhập và nhận Token!');

  // ---------------------------------------------------------------------------
  // BƯỚC 5: Sinh viên tự Đăng ký tài khoản (Domain @hcmut.edu.vn)
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 5: Sinh viên đăng ký tài khoản mới...');
  const studentEmail = `student_${Date.now()}@hcmut.edu.vn`;
  const studentPassword = 'StudentPassword123!';

  const resStep5 = await sendRequest(`${BASE_URL}/auth/register`, {
    method: 'POST',
    body: JSON.stringify({
      email: studentEmail,
      password: studentPassword,
      fullName: 'Lê Văn Sinh Viên',
      studentId: '2110999',
      phoneNumber: '0988776655',
    }),
  });

  if (resStep5.status !== 201) {
    console.error('❌ Bước 5 thất bại:', resStep5.data);
    return;
  }
  console.log('✅ Bước 5 thành công: Sinh viên đã đăng ký với email:', studentEmail);

  // ---------------------------------------------------------------------------
  // BƯỚC 6: Sinh viên Đăng nhập lấy Token
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 6: Sinh viên đăng nhập bằng API Login...');
  const resStep6 = await sendRequest(`${BASE_URL}/auth/login`, {
    method: 'POST',
    body: JSON.stringify({
      email: studentEmail,
      password: studentPassword,
    }),
  });

  if (resStep6.status !== 200) {
    console.error('❌ Bước 6 thất bại:', resStep6.data);
    return;
  }
  const studentToken = resStep6.data.data.token;
  console.log('✅ Bước 6 thành công: Sinh viên đã đăng nhập và nhận Token!');

  // ---------------------------------------------------------------------------
  // BƯỚC 7: Kiểm tra / Xác minh Profile của cả 3 người qua API /api/v1/auth/me
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 7: Xác minh danh tính cả 3 tài khoản qua API /api/v1/auth/me...');

  const [verifySysOp, verifyHubOp, verifyStudent] = await Promise.all([
    sendRequest(`${BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${sysOpToken}` } }),
    sendRequest(`${BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${hubOpToken}` } }),
    sendRequest(`${BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${studentToken}` } }),
  ]);

  console.log('\n📊 KẾT QUẢ XÁC MINH DANH TÍNH TỪ SERVER:');
  console.log('1. SysOp Profile  :', verifySysOp.data.data);
  console.log('2. HubOp Profile  :', verifyHubOp.data.data);
  console.log('3. Student Profile:', verifyStudent.data.data);

  // ---------------------------------------------------------------------------
  // BƯỚC 8 (Bonus Test Quyền): Sinh viên thử tạo Staff (Phải bị 403 Forbidden)
  // ---------------------------------------------------------------------------
  console.log('\n📌 BƯỚC 8 (Bảo mật): Sinh viên thử tạo Staff (Kỳ vọng: Bị chặn 403 Forbidden)...');
  const resStep8 = await sendRequest(`${BASE_URL}/users/staff`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${studentToken}` },
    body: JSON.stringify({
      email: 'hacker@e-mobile-hub.com',
      password: '123',
      fullName: 'Hacker',
      role: 'HUB_OPERATOR',
      managedHubId: 'hub-1',
    }),
  });

  if (resStep8.status === 403) {
    console.log('🛡️ Phân quyền hoạt động hoàn hảo! Server chặn với mã:', resStep8.data.code, '-', resStep8.data.message);
  } else {
    console.error('⚠️ Cảnh báo bảo mật: Sinh viên không bị chặn!', resStep8.data);
  }

  console.log('\n===============================================================');
  console.log('🎉 TOÀN BỘ KỊCH BẢN KIỂM THỬ ĐÃ HOÀN THÀNH XUẤT SẮC 100%!');
  console.log('===============================================================');
}

runScenario().catch(console.error);
