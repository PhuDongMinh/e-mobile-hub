#!/usr/bin/env node
// Debug helper for the simulation clock (the UI intentionally has no speed control).
//
//   npm run clock                 show current state
//   npm run clock -- 8            set speed to 8x
//   npm run clock -- advance 30   jump forward 30 simulated minutes
//   npm run clock -- reset        back to real time, 1x
//
// Env: SERVER_URL (default: the first of LOCAL_SERVERS that answers), CLOCK_TOKEN (SYSTEM_OPERATOR JWT);
// without a token it uses POST /auth/demo-login with role SYSTEM_OPERATOR (off where ALLOW_DEMO_LOGIN=false).
const LOCAL_SERVERS = ['http://localhost:4000', 'http://localhost']; // npm run dev, then nginx in Docker
const [cmd, arg] = process.argv.slice(2);
let api;

async function findServer() {
  if (process.env.SERVER_URL) return process.env.SERVER_URL.replace(/\/+$/, '');
  for (const url of LOCAL_SERVERS) {
    const res = await fetch(`${url}/api/v1/system/clock`, { signal: AbortSignal.timeout(3000) }).catch(() => null);
    if (res?.ok) return url;
  }
  throw new Error(`no server at ${LOCAL_SERVERS.join(' or ')}. Start it, or set SERVER_URL.`);
}

async function call(path, method = 'GET', body, token) {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json.message ?? ''}`.trim());
  return json;
}

async function getToken() {
  if (process.env.CLOCK_TOKEN) return process.env.CLOCK_TOKEN;
  const res = await call('/auth/demo-login', 'POST', { role: 'SYSTEM_OPERATOR' });
  return res.data.token;
}

function print(state) {
  console.log(`speed ${state.speed}x | sim time ${state.nowIso} | real time ${new Date().toISOString()}`);
}

try {
  const server = await findServer();
  api = `${server}/api/v1`;
  console.log(`server ${server}`);
  if (!cmd) {
    print((await call('/system/clock')).data);
  } else if (cmd === 'reset') {
    print((await call('/system/clock/reset', 'POST', undefined, await getToken())).data);
  } else if (cmd === 'advance') {
    const minutes = Number(arg);
    if (!(minutes > 0)) throw new Error('usage: npm run clock -- advance <minutes>');
    print((await call('/system/clock/advance', 'POST', { minutes }, await getToken())).data);
  } else if (Number(cmd) >= 1) {
    print((await call('/system/clock', 'PATCH', { speed: Number(cmd) }, await getToken())).data);
  } else {
    throw new Error('usage: npm run clock -- [<speed> | advance <minutes> | reset]');
  }
} catch (err) {
  console.error(`[clock] ${err.message}`);
  process.exit(1);
}
