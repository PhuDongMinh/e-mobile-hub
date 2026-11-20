import { defineConfig, env } from "prisma/config";
import dotenv from "dotenv";
import fs from "fs";

// 1. Nạp cấu hình từ Root .env và server/.env.server
const rootEnvCandidates = [".env", "../.env"];
for (const c of rootEnvCandidates) {
  if (fs.existsSync(c)) {
    dotenv.config({ path: c });
    break;
  }
}
const serverEnvCandidates = [".env.server", "server/.env.server"];
for (const c of serverEnvCandidates) {
  if (fs.existsSync(c)) {
    dotenv.config({ path: c });
    break;
  }
}

// 2. Phân giải các biến thế (Variable Substitution) dạng ${VAR}
for (const key of Object.keys(process.env)) {
  const value = process.env[key];
  if (value && value.includes("${")) {
    process.env[key] = value.replace(/\$\{([^}]+)\}/g, (_match, varName) => process.env[varName] || "");
  }
}

const generateFallbackUrl =
  process.argv.includes("generate")
    ? "postgresql://postgres:postgres@localhost:5432/emobility"
    : undefined;

export default defineConfig({
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL || generateFallbackUrl || env("DATABASE_URL"),
  },
});
