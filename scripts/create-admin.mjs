import { pbkdf2Sync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const login = (process.env.ADMIN_LOGIN ?? 'admin').trim().toLowerCase();
const displayName = (process.env.ADMIN_NAME ?? 'Администратор').trim();
const pin = process.env.ADMIN_PIN ?? String(randomInt(10_000_000, 100_000_000));

if (!/^[a-z0-9._-]{2,32}$/.test(login)) throw new Error('ADMIN_LOGIN должен содержать 2–32 латинских символа, цифры, точку, дефис или подчёркивание');
if (!/^\d{8}$/.test(pin)) throw new Error('ADMIN_PIN должен состоять ровно из 8 цифр');

const escapeSql = (value) => `'${String(value).replaceAll("'", "''")}'`;
const salt = randomBytes(16).toString('base64url');
// Cloudflare Workers Web Crypto supports PBKDF2 iteration counts up to 100,000.
const iterations = 100_000;
const hash = pbkdf2Sync(pin, Buffer.from(salt, 'base64url'), iterations, 32, 'sha256').toString('base64url');
const now = new Date().toISOString();
const sql = `INSERT INTO admins (id, login, display_name, pin_salt, pin_hash, pin_iterations, active, created_at)
VALUES (${escapeSql(randomUUID())}, ${escapeSql(login)}, ${escapeSql(displayName)}, ${escapeSql(salt)}, ${escapeSql(hash)}, ${iterations}, 1, ${escapeSql(now)})
ON CONFLICT(login) DO UPDATE SET display_name=excluded.display_name, pin_salt=excluded.pin_salt, pin_hash=excluded.pin_hash, pin_iterations=excluded.pin_iterations, active=1;`;

const result = spawnSync('npx', ['wrangler', 'd1', 'execute', 'chill-play', '--remote', '--config', 'cloudflare.worker.jsonc', '--command', sql], { stdio: 'inherit', shell: false });
if (result.status !== 0) process.exit(result.status ?? 1);
console.log(`ADMIN_LOGIN=${login}`);
console.log(`ADMIN_PIN=${pin}`);
