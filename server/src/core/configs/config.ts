import dotenv from 'dotenv';
import fs from 'fs';

// 1. Nạp file .env gốc từ Root (chứa cấu hình hạ tầng chung như DB credentials)
const rootEnvCandidates = ['.env', '../.env'];
for (const candidate of rootEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

// 2. Nạp file .env.server từ workspace server (chứa cấu hình riêng của Backend)
const serverEnvCandidates = ['.env.server', 'server/.env.server'];
for (const candidate of serverEnvCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate });
    break;
  }
}

// 3. Phân giải các biến thế (Variable Substitution) dạng ${VAR} trong process.env
for (const key of Object.keys(process.env)) {
  const value = process.env[key];
  if (value && value.includes('${')) {
    process.env[key] = value.replace(/\$\{([^}]+)\}/g, (_match, varName) => process.env[varName] || '');
  }
}

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  rootAdmin: {
    account: process.env.ROOT_ADMIN_ACCOUNT,
    password: process.env.ROOT_ADMIN_PASSWORD,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN || '3d',
  },
  database: {
    type: process.env.DATABASE_TYPE || 'mock',
    url: process.env.DATABASE_URL,
  },
};

export type AppConfig = typeof config;
export default config;
