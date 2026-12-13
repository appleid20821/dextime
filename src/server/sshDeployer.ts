import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Client as SshClient, type SFTPWrapper } from 'ssh2';
import * as tar from 'tar';
import type {
  SshDeployConfigInput,
  SshDeployJobStatus,
  SshDeployStepId,
  SshDeployStepState,
  SshTestResult,
} from '../types/access.ts';

interface ValidatedSshInput {
  domain: string;
  includeWww: boolean;
  host: string;
  resolvedHostIp: string;
  port: number;
  username: string;
  password: string;
  appPort: number;
  installDir: string;
  enableSsl: boolean;
  sslEmail: string;
  includeCurrentData: boolean;
}

interface ActiveDeployJob {
  state: SshDeployJobStatus;
  sshClient: SshClient | null;
  cancelled: boolean;
}

const DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const USERNAME_RE = /^[a-z_][a-z0-9_-]{0,31}$/;
const INSTALL_DIR_RE = /^\/(?:var\/www|opt|srv|home\/[a-z0-9_-]+)\/[a-zA-Z0-9._-]+$/;
const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
  'instance-data',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrReservedIpv4(ip);
  if (version === 6) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::' || low.startsWith('fe80:') || low.startsWith('fc') || low.startsWith('fd')) {
      return true;
    }
    if (low.startsWith('::ffff:')) {
      return isPrivateOrReservedIpv4(low.slice(7));
    }
    return false;
  }
  return true;
}

async function assertPublicHost(host: string): Promise<string[]> {
  const low = host.toLowerCase();
  if (BLOCKED_HOSTNAMES.has(low) || low.endsWith('.local') || low.endsWith('.internal')) {
    throw new Error('آدرس سرور نامعتبر است (آدرس‌های محلی و داخلی مجاز نیستند).');
  }
  const ipVer = net.isIP(host);
  if (ipVer === 4 || ipVer === 6) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('آی‌پی واردشده خصوصی یا محلی است. لطفاً آی‌پی عمومی (Public IP) سرور لینوکس را وارد کنید.');
    }
    return [host];
  }
  if (!DOMAIN_RE.test(low)) {
    throw new Error('فرمت آی‌پی یا هاست سرور نامعتبر است.');
  }
  try {
    const resolved = await dns.lookup(low, { all: true });
    if (!resolved.length) {
      throw new Error('آدرس هاست سرور قابل شناسایی نیست.');
    }
    for (const rec of resolved) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error('هاست سرور به یک آی‌پی داخلی/محلی متصل است و مجاز نیست.');
      }
    }
    return resolved.map((r) => r.address);
  } catch (err) {
    if (err instanceof Error && err.message.includes('مجاز نیست')) throw err;
    throw new Error(`خطا در شناسایی DNS سرور (${host}). لطفاً آی‌پی مستقیم سرور را وارد کنید.`);
  }
}

export async function validateSshInput(raw: SshDeployConfigInput, requireDomain: boolean): Promise<ValidatedSshInput> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('اطلاعات اتصال سرور ارسال نشده است.');
  }

  const cleanDomain = typeof raw.domain === 'string'
    ? raw.domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    : '';
  if (requireDomain) {
    if (!cleanDomain || cleanDomain.length > 253 || !DOMAIN_RE.test(cleanDomain)) {
      throw new Error('لطفاً یک نام دامنه معتبر وارد کنید (مثلاً example.com یا app.example.com).');
    }
  } else if (cleanDomain && (cleanDomain.length > 253 || !DOMAIN_RE.test(cleanDomain))) {
    throw new Error('فرمت نام دامنه نامعتبر است.');
  }

  const host = typeof raw.host === 'string' ? raw.host.trim() : '';
  if (!host || host.length > 253) {
    throw new Error('لطفاً آی‌پی یا آدرس سرور لینوکس را وارد کنید.');
  }
  const resolvedHostIps = await assertPublicHost(host);
  const resolvedHostIp = resolvedHostIps[0];

  const port = Number(raw.port ?? 22);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('پورت SSH باید عددی بین ۱ تا ۶۵۵۳۵ باشد.');
  }

  const username = typeof raw.username === 'string' ? raw.username.trim() : '';
  if (!username || !USERNAME_RE.test(username)) {
    throw new Error('نام کاربری SSH نامعتبر است (فقط حروف کوچک انگلیسی، عدد، _ و - مجاز است).');
  }

  const password = typeof raw.password === 'string' ? raw.password : '';
  if (!password || password.length > 512) {
    throw new Error('لطفاً رمز عبور SSH را وارد کنید.');
  }

  const appPort = Number(raw.appPort ?? 3000);
  if (!Number.isInteger(appPort) || appPort < 1024 || appPort > 65535) {
    throw new Error('پورت داخلی برنامه باید بین ۱۰۲۴ تا ۶۵۵۳۵ باشد.');
  }

  const slug = (cleanDomain || 'ethlab').replace(/[^a-z0-9.-]/g, '-');
  const rawInstallDir =
    typeof raw.installDir === 'string' && raw.installDir.trim()
      ? raw.installDir.trim().replace(/\/+$/, '')
      : `/var/www/${slug}`;
  if (!INSTALL_DIR_RE.test(rawInstallDir) || rawInstallDir.includes('..')) {
    throw new Error('مسیر نصب نامعتبر است. باید زیر /var/www/ یا /opt/ یا /srv/ باشد (مثلاً /var/www/mysite).');
  }

  const sslEmail = typeof raw.sslEmail === 'string' ? raw.sslEmail.trim() : '';
  if (sslEmail && (sslEmail.length > 160 || !EMAIL_RE.test(sslEmail))) {
    throw new Error('ایمیل SSL واردشده معتبر نیست.');
  }

  return {
    domain: cleanDomain,
    includeWww: raw.includeWww === true && cleanDomain.split('.').length === 2,
    host,
    resolvedHostIp,
    port,
    username,
    password,
    appPort,
    installDir: rawInstallDir,
    enableSsl: raw.enableSsl !== false,
    sslEmail,
    includeCurrentData: raw.includeCurrentData !== false,
  };
}

export function connectSsh(cfg: {
  host: string;
  resolvedHostIp: string;
  port: number;
  username: string;
  password: string;
}): Promise<SshClient> {
  return new Promise((resolve, reject) => {
    const conn = new SshClient();
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        conn.end();
        reject(new Error('زمان اتصال SSH به پایان رسید (Timeout). آی‌پی، پورت و فایروال سرور را بررسی کنید.'));
      }
    }, 20_000);

    conn
      .on('ready', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve(conn);
        }
      })
      .on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          const msg = err?.message || 'خطای اتصال SSH';
          if (/All configured authentication methods failed/i.test(msg)) {
            reject(new Error('نام کاربری یا رمز عبور SSH اشتباه است (یا ورود با پسورد در sshd_config غیرفعال است).'));
          } else if (/ECONNREFUSED/i.test(msg)) {
            reject(new Error(`اتصال به پورت ${cfg.port} روی ${cfg.host} رد شد (Connection Refused).`));
          } else if (/ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i.test(msg)) {
            reject(new Error(`سرور ${cfg.host}:${cfg.port} در دسترس نیست (Timeout/Unreachable).`));
          } else {
            reject(new Error(`خطا در اتصال SSH: ${msg}`));
          }
        }
      })
      .connect({
        host: cfg.resolvedHostIp,
        port: cfg.port,
        username: cfg.username,
        password: cfg.password,
        readyTimeout: 18_000,
        tryKeyboard: true,
      });

    conn.on('keyboard-interactive', (_name, _instr, _lang, prompts, finish) => {
      finish(prompts.map(() => cfg.password));
    });
  });
}

function scrubSecret(text: string, secret: string): string {
  if (!secret || secret.length < 2) return text;
  return text.split(secret).join('***');
}

function execRemote(
  conn: SshClient,
  command: string,
  options?: {
    stdinData?: string;
    secretToScrub?: string;
    onLine?: (line: string) => void;
    timeoutMs?: number;
  }
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let finished = false;
    let lineBuffer = '';
    let timer: NodeJS.Timeout | null = null;

    if (options?.timeoutMs) {
      timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          reject(new Error('اجرای دستور روی سرور بیش از حد مجاز طول کشید (Timeout).'));
        }
      }, options.timeoutMs);
    }

    const flushLines = (chunk: string) => {
      if (!options?.onLine) return;
      lineBuffer += chunk;
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = lines.pop() ?? '';
      for (const l of lines) {
        const clean = options.secretToScrub ? scrubSecret(l, options.secretToScrub) : l;
        if (clean.trim()) options.onLine(clean);
      }
    };

    conn.exec(command, (err, stream) => {
      if (err) {
        if (timer) clearTimeout(timer);
        if (!finished) {
          finished = true;
          reject(err);
        }
        return;
      }

      if (options?.stdinData !== undefined) {
        stream.write(options.stdinData);
      }

      stream.on('data', (data: Buffer) => {
        const s = data.toString('utf8');
        stdout += s;
        flushLines(s);
      });

      stream.stderr.on('data', (data: Buffer) => {
        const s = data.toString('utf8');
        stderr += s;
        flushLines(s);
      });

      stream.on('close', (code: number | null) => {
        if (timer) clearTimeout(timer);
        if (lineBuffer.trim() && options?.onLine) {
          const clean = options.secretToScrub ? scrubSecret(lineBuffer, options.secretToScrub) : lineBuffer;
          options.onLine(clean);
        }
        if (!finished) {
          finished = true;
          resolve({
            code: typeof code === 'number' ? code : 0,
            stdout: options?.secretToScrub ? scrubSecret(stdout, options.secretToScrub) : stdout,
            stderr: options?.secretToScrub ? scrubSecret(stderr, options.secretToScrub) : stderr,
          });
        }
      });
    });
  });
}

function getSftp(conn: SshClient): Promise<SFTPWrapper> {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) reject(err);
      else resolve(sftp);
    });
  });
}

function uploadFileViaSftp(
  sftp: SFTPWrapper,
  localPath: string,
  remotePath: string,
  onProgress?: (pct: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    let lastPct = -1;
    sftp.fastPut(
      localPath,
      remotePath,
      {
        step: (transferred, _chunk, total) => {
          if (total > 0 && onProgress) {
            const pct = Math.min(100, Math.round((transferred / total) * 100));
            if (pct - lastPct >= 15 || pct === 100) {
              lastPct = pct;
              onProgress(pct);
            }
          }
        },
      },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function writeTextViaSftp(sftp: SFTPWrapper, content: string, remotePath: string, mode = 0o700): Promise<void> {
  return new Promise((resolve, reject) => {
    const stream = sftp.createWriteStream(remotePath, { mode });
    stream.on('error', reject);
    stream.on('close', () => resolve());
    stream.end(content, 'utf8');
  });
}

async function resolveDomainIpv4(domain: string): Promise<string[]> {
  if (!domain) return [];
  try {
    return await dns.resolve4(domain);
  } catch {
    return [];
  }
}

export async function testSshConnection(rawInput: SshDeployConfigInput): Promise<SshTestResult> {
  const cfg = await validateSshInput(rawInput, false);
  const conn = await connectSsh(cfg);
  try {
    const probeScript = [
      'OS=$(grep -E "^PRETTY_NAME=" /etc/os-release 2>/dev/null | head -n1 | cut -d= -f2- | tr -d \'"\' || uname -sr)',
      'RAM=$(free -m 2>/dev/null | awk "/^Mem:/{print \\$2}" || echo "")',
      'DISK=$(df -h / 2>/dev/null | awk "NR==2{print \\$4}" || echo "?")',
      'NODE=$(node -v 2>/dev/null || echo "")',
      'NGINX=$(command -v nginx >/dev/null 2>&1 && echo "1" || echo "0")',
      'PM2=$(command -v pm2 >/dev/null 2>&1 && echo "1" || echo "0")',
      'CERTBOT=$(command -v certbot >/dev/null 2>&1 && echo "1" || echo "0")',
      'UIDVAL=$(id -u)',
      'HASSUDO=$(command -v sudo >/dev/null 2>&1 && echo "1" || echo "0")',
      'echo "OS=$OS"',
      'echo "RAM=$RAM"',
      'echo "DISK=$DISK"',
      'echo "NODE=$NODE"',
      'echo "NGINX=$NGINX"',
      'echo "PM2=$PM2"',
      'echo "CERTBOT=$CERTBOT"',
      'echo "UID=$UIDVAL"',
      'echo "HASSUDO=$HASSUDO"',
    ].join('\n');

    const { stdout } = await execRemote(conn, `bash -lc ${JSON.stringify(probeScript)}`, {
      timeoutMs: 15_000,
    });
    const kv: Record<string, string> = {};
    for (const line of stdout.split(/\r?\n/)) {
      const idx = line.indexOf('=');
      if (idx > 0) {
        kv[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
      }
    }
    const dnsIps = cfg.domain ? await resolveDomainIpv4(cfg.domain) : [];
    const hostIps = net.isIP(cfg.host) ? [cfg.host] : await resolveDomainIpv4(cfg.host);
    const dnsMatchesHost = dnsIps.some((ip) => hostIps.includes(ip));
    const ramParsed = Number(kv.RAM);

    return {
      ok: true,
      host: cfg.host,
      port: cfg.port,
      username: cfg.username,
      osPrettyName: kv.OS || 'Linux',
      ramMb: Number.isFinite(ramParsed) && ramParsed > 0 ? ramParsed : null,
      diskFree: kv.DISK || '—',
      nodeVersion: kv.NODE || null,
      nginxInstalled: kv.NGINX === '1',
      pm2Installed: kv.PM2 === '1',
      certbotInstalled: kv.CERTBOT === '1',
      isRootOrSudo: kv.UID === '0' || kv.HASSUDO === '1',
      dnsResolvedIps: dnsIps,
      dnsMatchesHost,
      checkedAtMs: Date.now(),
    };
  } finally {
    conn.end();
  }
}

async function buildProjectArchive(includeCurrentData: boolean): Promise<{ archivePath: string; sizeBytes: number; fileCount: number }> {
  const rootDir = process.cwd();
  const entries = fs.readdirSync(rootDir);
  const excludeTopLevel = new Set([
    'node_modules',
    'dist',
    '.git',
    '.env',
    '.env.local',
    '.env.production',
    '.cache',
    '.aistudio',
    '.vite',
    'tmp',
  ]);

  const includeList: string[] = [];
  for (const name of entries) {
    if (excludeTopLevel.has(name)) continue;
    if (name.startsWith('.env')) continue;
    includeList.push(name);
  }

  if (includeCurrentData) {
    const safeCacheFiles = [
      '.cache/site-settings.json',
      '.cache/access/state.json',
      '.cache/chat-store.json',
      '.cache/admin-api-config.json',
      '.cache/accounts',
      '.cache/server-alerts.json',
    ];
    for (const rel of safeCacheFiles) {
      if (fs.existsSync(path.resolve(rootDir, rel))) {
        includeList.push(rel);
      }
    }
  }

  const archivePath = path.join(os.tmpdir(), `ethlab-deploy-${crypto.randomBytes(6).toString('hex')}.tar.gz`);
  await tar.create(
    {
      gzip: { level: 6 },
      cwd: rootDir,
      file: archivePath,
      filter: (p) => {
        const normalized = p.replace(/\\/g, '/');
        if (normalized.includes('/node_modules/') || normalized.startsWith('node_modules/')) return false;
        if (normalized.includes('/.git/') || normalized.startsWith('.git/')) return false;
        return true;
      },
    },
    includeList
  );
  const stat = fs.statSync(archivePath);
  return { archivePath, sizeBytes: stat.size, fileCount: includeList.length };
}

function buildRemoteInstallScript(cfg: ValidatedSshInput, remoteTarPath: string): string {
  const pm2AppName = `app-${cfg.domain.replace(/[^a-z0-9]+/g, '-').slice(0, 42)}`;
  const serverNames = cfg.includeWww ? `${cfg.domain} www.${cfg.domain}` : cfg.domain;
  const certbotDomains = cfg.includeWww ? `-d ${cfg.domain} -d www.${cfg.domain}` : `-d ${cfg.domain}`;
  const certbotEmailArg = cfg.sslEmail
    ? `--email ${cfg.sslEmail}`
    : '--register-unsafely-without-email';

  return `#!/usr/bin/env bash
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive

DOMAIN="${cfg.domain}"
SERVER_NAMES="${serverNames}"
INSTALL_DIR="${cfg.installDir}"
APP_PORT="${cfg.appPort}"
PM2_APP_NAME="${pm2AppName}"
TAR_PATH="${remoteTarPath}"
ENABLE_SSL="${cfg.enableSsl ? '1' : '0'}"

echo "::STEP::prereqs::running::بررسی سیستم‌عامل و نصب پیش‌نیازها (Node.js 22 LTS, Nginx, PM2)..."

# Detect distro package manager
PKG=""
if command -v apt-get >/dev/null 2>&1; then
  PKG="apt"
elif command -v dnf >/dev/null 2>&1; then
  PKG="dnf"
elif command -v yum >/dev/null 2>&1; then
  PKG="yum"
else
  echo "ERROR: پکیج‌منیجر پشتیبانی‌شده (apt/dnf/yum) روی سرور یافت نشد." >&2
  exit 1
fi

# Auto-create 2GB swap if total RAM < 2048MB and no swap active (prevents Vite OOM on 1GB VPS)
TOTAL_RAM=$(free -m 2>/dev/null | awk '/^Mem:/{print $2}' || echo "2048")
TOTAL_SWAP=$(free -m 2>/dev/null | awk '/^Swap:/{print $2}' || echo "0")
if [ "\${TOTAL_RAM:-2048}" -lt 2048 ] && [ "\${TOTAL_SWAP:-0}" -lt 512 ] && [ ! -f /swapfile ]; then
  echo "حافظه RAM کمتر از 2GB است؛ ایجاد 2GB فضای Swap برای بیلد پایدار..."
  (fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none) && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile || true
  if ! grep -q "/swapfile" /etc/fstab 2>/dev/null; then
    echo "/swapfile none swap sw 0 0" >> /etc/fstab || true
  fi
fi

if [ "$PKG" = "apt" ]; then
  apt-get update -y
  apt-get install -y curl ca-certificates gnupg nginx tar
  if [ "$ENABLE_SSL" = "1" ]; then
    apt-get install -y certbot python3-certbot-nginx || true
  fi
  NEED_NODE=1
  if command -v node >/dev/null 2>&1; then
    NODE_MAJOR=$(node -v | sed 's/^v//' | cut -d. -f1)
    if [ "\${NODE_MAJOR:-0}" -ge 22 ]; then
      NEED_NODE=0
    fi
  fi
  if [ "$NEED_NODE" = "1" ]; then
    echo "نصب Node.js 22 LTS (مورد نیاز Vite 8)..."
    mkdir -p /etc/apt/keyrings
    curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
    echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
    apt-get update -y
    apt-get install -y nodejs
  fi
else
  $PKG install -y curl ca-certificates nginx tar || true
  if [ "$ENABLE_SSL" = "1" ]; then
    $PKG install -y epel-release || true
    $PKG install -y certbot python3-certbot-nginx || true
  fi
  NEED_NODE=1
  if command -v node >/dev/null 2>&1; then
    NODE_MAJOR=$(node -v | sed 's/^v//' | cut -d. -f1)
    if [ "\${NODE_MAJOR:-0}" -ge 22 ]; then
      NEED_NODE=0
    fi
  fi
  if [ "$NEED_NODE" = "1" ]; then
    echo "نصب Node.js 22 LTS (مورد نیاز Vite 8)..."
    curl -fsSL https://rpm.nodesource.com/setup_22.x | bash -
    $PKG install -y nodejs
  fi
fi

echo "نسخه Node.js: $(node -v) | نسخه npm: $(npm -v)"
if ! command -v pm2 >/dev/null 2>&1; then
  echo "نصب PM2..."
  npm install -g pm2
fi
echo "::STEP::prereqs::done::پیش‌نیازها آماده شدند (Node $(node -v), Nginx, PM2)"

echo "::STEP::upload::running::استخراج فایل‌های پروژه در $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
if [ -d "$INSTALL_DIR/.cache" ]; then
  mkdir -p "$INSTALL_DIR/.cache"
fi
tar -xzf "$TAR_PATH" -C "$INSTALL_DIR"
rm -f "$TAR_PATH"
echo "::STEP::upload::done::فایل‌های پروژه در $INSTALL_DIR استخراج شدند"

echo "::STEP::build::running::نصب وابستگی‌های npm و بیلد نسخه پروداکشن..."
cd "$INSTALL_DIR"
npm install --include=dev --legacy-peer-deps --no-audit --no-fund
NODE_OPTIONS="--max-old-space-size=1536" ./node_modules/.bin/vite build
echo "::STEP::build::done::بیلد نسخه نهایی با موفقیت انجام شد"

echo "::STEP::pm2::running::راه‌اندازی سرویس دائمی روی پورت $APP_PORT با PM2..."
cat > "$INSTALL_DIR/ecosystem.config.cjs" <<'EOFPM2'
module.exports = {
  apps: [
    {
      name: "${pm2AppName}",
      cwd: "${cfg.installDir}",
      script: "./node_modules/.bin/tsx",
      args: "server.ts",
      interpreter: "none",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "900M",
      env: {
        NODE_ENV: "production",
        PORT: "${cfg.appPort}",
        APP_URL: "https://${cfg.domain}"
      }
    }
  ]
};
EOFPM2

pm2 delete "$PM2_APP_NAME" >/dev/null 2>&1 || true
pm2 start "$INSTALL_DIR/ecosystem.config.cjs"
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || pm2 startup >/dev/null 2>&1 || true

# Verify local server responds
OK_HEALTH=0
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://127.0.0.1:$APP_PORT/api/site-settings" >/dev/null 2>&1; then
    OK_HEALTH=1
    break
  fi
  sleep 1
done
if [ "$OK_HEALTH" != "1" ]; then
  echo "هشدار: بررسی سلامت اولیه سرور طول کشید. لاگ PM2:"
  pm2 logs "$PM2_APP_NAME" --lines 25 --nostream || true
fi
echo "::STEP::pm2::done::سرویس برنامه با PM2 اجرا و فعال شد (پورت $APP_PORT)"

echo "::STEP::nginx::running::تنظیم Nginx و اتصال دامنه $DOMAIN..."
NGINX_CONF=""
if [ -d /etc/nginx/sites-available ] && [ -d /etc/nginx/sites-enabled ]; then
  NGINX_CONF="/etc/nginx/sites-available/$DOMAIN"
else
  NGINX_CONF="/etc/nginx/conf.d/$DOMAIN.conf"
fi

cat > "$NGINX_CONF" <<EOFNGINX
server {
    listen 80;
    listen [::]:80;
    server_name $SERVER_NAMES;

    client_max_body_size 50m;

    location / {
        proxy_pass http://127.0.0.1:$APP_PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \\$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \\$host;
        proxy_set_header X-Real-IP \\$remote_addr;
        proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \\$scheme;
        proxy_cache_bypass \\$http_upgrade;
        proxy_buffering off;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }
}
EOFNGINX

if [ -d /etc/nginx/sites-enabled ]; then
  ln -sf "$NGINX_CONF" "/etc/nginx/sites-enabled/$DOMAIN"
  rm -f /etc/nginx/sites-enabled/default || true
fi

# Free port 80 if apache2 or httpd is running by default on VPS
if systemctl is-active --quiet apache2 2>/dev/null; then
  systemctl stop apache2 >/dev/null 2>&1 || true
  systemctl disable apache2 >/dev/null 2>&1 || true
fi
if systemctl is-active --quiet httpd 2>/dev/null; then
  systemctl stop httpd >/dev/null 2>&1 || true
  systemctl disable httpd >/dev/null 2>&1 || true
fi

nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl restart nginx

# Open firewall ports 80/443 if UFW or firewalld is active
if command -v ufw >/dev/null 2>&1; then
  if ufw status 2>/dev/null | grep -qi "Status: active"; then
    ufw allow 80/tcp >/dev/null 2>&1 || true
    ufw allow 443/tcp >/dev/null 2>&1 || true
  fi
fi
if command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld 2>/dev/null; then
  firewall-cmd --permanent --add-service=http >/dev/null 2>&1 || true
  firewall-cmd --permanent --add-service=https >/dev/null 2>&1 || true
  firewall-cmd --reload >/dev/null 2>&1 || true
fi
echo "::STEP::nginx::done::Nginx روی دامنه $DOMAIN فعال شد"

if [ "$ENABLE_SSL" = "1" ]; then
  echo "::STEP::ssl::running::درخواست گواهی SSL رایگان (Let's Encrypt) برای $DOMAIN..."
  if command -v certbot >/dev/null 2>&1; then
    if certbot --nginx --non-interactive --agree-tos ${certbotEmailArg} --redirect ${certbotDomains}; then
      echo "::SSL_ACTIVE::1"
      echo "::STEP::ssl::done::گواهی HTTPS/SSL با موفقیت نصب و فعال شد"
    else
      echo "::SSL_ACTIVE::0"
      echo "::STEP::ssl::warning::سایت روی HTTP بالا آمد؛ اما صدور SSL فعلاً ناموفق بود (مطمئن شوید رکورد DNS A دامنه به آی‌پی سرور اشاره دارد)."
    fi
  else
    echo "::SSL_ACTIVE::0"
    echo "::STEP::ssl::warning::ابزار Certbot نصب نبود؛ سایت هم‌اکنون روی HTTP در دسترس است."
  fi
else
  echo "::SSL_ACTIVE::0"
  echo "::STEP::ssl::skipped::صدور SSL غیرفعال انتخاب شده بود"
fi

echo "::DEPLOY_COMPLETE::"
`;
}

const jobs = new Map<string, ActiveDeployJob>();
const MAX_JOBS = 12;
const MAX_LOG_LINES = 400;

function pruneOldJobs() {
  if (jobs.size <= MAX_JOBS) return;
  const sorted = [...jobs.values()].sort((a, b) => a.state.startedAtMs - b.state.startedAtMs);
  for (const job of sorted) {
    if (jobs.size <= MAX_JOBS) break;
    if (job.state.status !== 'running') {
      jobs.delete(job.state.jobId);
    }
  }
}

function createInitialSteps(enableSsl: boolean): SshDeployStepState[] {
  return [
    { id: 'package', label: 'بسته‌بندی فایل‌های پروژه', status: 'pending' },
    { id: 'connect', label: 'اتصال به سرور لینوکس (SSH)', status: 'pending' },
    { id: 'prereqs', label: 'نصب پیش‌نیازها (Node.js, Nginx, PM2)', status: 'pending' },
    { id: 'upload', label: 'آپلود و استخراج فایل‌های سایت', status: 'pending' },
    { id: 'build', label: 'نصب پکیج‌ها و بیلد پروژه', status: 'pending' },
    { id: 'pm2', label: 'راه‌اندازی دائمی سرویس با PM2', status: 'pending' },
    { id: 'nginx', label: 'تنظیم Nginx و اتصال دامنه', status: 'pending' },
    {
      id: 'ssl',
      label: "صدور گواهی SSL رایگان (HTTPS)",
      status: enableSsl ? 'pending' : 'skipped',
    },
  ];
}

function updateStep(
  job: ActiveDeployJob,
  stepId: SshDeployStepId,
  status: SshDeployStepState['status'],
  detail?: string
) {
  const step = job.state.steps.find((s) => s.id === stepId);
  if (step) {
    step.status = status;
    if (detail !== undefined) step.detail = detail;
  }
}

function appendLog(job: ActiveDeployJob, line: string) {
  const trimmed = line.trim();
  if (!trimmed) return;
  const ts = new Date().toTimeString().slice(0, 8);
  job.state.logs.push(`[${ts}] ${trimmed}`);
  if (job.state.logs.length > MAX_LOG_LINES) {
    job.state.logs.splice(0, job.state.logs.length - MAX_LOG_LINES);
  }
}

export async function startSshDeployJob(rawInput: SshDeployConfigInput): Promise<SshDeployJobStatus> {
  const cfg = await validateSshInput(rawInput, true);
  // Prevent concurrent deployments to the exact same host
  for (const existing of jobs.values()) {
    if (existing.state.status === 'running' && existing.state.host === cfg.host) {
      throw new Error('یک عملیات نصب هم‌اکنون روی این سرور در حال اجراست. لطفاً تا پایان آن صبر کنید.');
    }
  }

  const jobId = `deploy_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const activeJob: ActiveDeployJob = {
    state: {
      jobId,
      status: 'running',
      domain: cfg.domain,
      host: cfg.host,
      port: cfg.port,
      appPort: cfg.appPort,
      installDir: cfg.installDir,
      enableSsl: cfg.enableSsl,
      startedAtMs: Date.now(),
      finishedAtMs: null,
      siteUrl: null,
      sslActive: false,
      error: null,
      steps: createInitialSteps(cfg.enableSsl),
      logs: [],
    },
    sshClient: null,
    cancelled: false,
  };

  jobs.set(jobId, activeJob);
  pruneOldJobs();

  void runDeployPipeline(activeJob, cfg);
  return cloneJobState(activeJob.state);
}

async function runDeployPipeline(job: ActiveDeployJob, cfg: ValidatedSshInput): Promise<void> {
  let localTarPath: string | null = null;
  const remoteId = crypto.randomBytes(5).toString('hex');
  const remoteTarPath = `/tmp/ethlab-bundle-${remoteId}.tar.gz`;
  const remoteScriptPath = `/tmp/ethlab-install-${remoteId}.sh`;

  try {
    // 1. Package project files
    updateStep(job, 'package', 'running', 'در حال فشرده‌سازی فایل‌های پروژه...');
    appendLog(job, 'شروع بسته‌بندی فایل‌های سورس پروژه...');
    const packed = await buildProjectArchive(cfg.includeCurrentData);
    localTarPath = packed.archivePath;
    const sizeMb = (packed.sizeBytes / (1024 * 1024)).toFixed(2);
    updateStep(job, 'package', 'done', `${sizeMb} MB آماده شد`);
    appendLog(job, `فایل پروژه با حجم ${sizeMb} مگابایت آماده شد.`);

    if (job.cancelled) throw new Error('عملیات توسط مدیر لغو شد.');

    // 2. Connect SSH
    updateStep(job, 'connect', 'running', `اتصال به ${cfg.username}@${cfg.host}:${cfg.port}...`);
    appendLog(job, `در حال برقراری اتصال SSH به ${cfg.host}:${cfg.port}...`);
    const conn = await connectSsh(cfg);
    job.sshClient = conn;
    updateStep(job, 'connect', 'done', 'اتصال SSH برقرار شد');
    appendLog(job, 'اتصال SSH با موفقیت برقرار شد.');

    if (job.cancelled) throw new Error('عملیات توسط مدیر لغو شد.');

    // 3. Upload bundle & install script via SFTP
    updateStep(job, 'upload', 'running', 'در حال آپلود فایل‌های پروژه به سرور...');
    appendLog(job, `شروع آپلود بسته پروژه (${sizeMb} MB) از طریق SFTP...`);
    const sftp = await getSftp(conn);
    await uploadFileViaSftp(sftp, localTarPath, remoteTarPath, (pct) => {
      updateStep(job, 'upload', 'running', `آپلود ${pct}%`);
      appendLog(job, `پیشرفت آپلود: ${pct}%`);
    });
    const scriptContent = buildRemoteInstallScript(cfg, remoteTarPath);
    await writeTextViaSftp(sftp, scriptContent, remoteScriptPath, 0o700);
    sftp.end();
    appendLog(job, 'آپلود بسته پروژه و اسکریپت نصب با موفقیت تمام شد.');

    if (job.cancelled) throw new Error('عملیات توسط مدیر لغو شد.');

    // 4. Execute remote installation script (root or sudo -S)
    const isRoot = cfg.username === 'root';
    const cmd = isRoot
      ? `bash ${remoteScriptPath}; EXIT_CODE=$?; rm -f ${remoteScriptPath} ${remoteTarPath}; exit $EXIT_CODE`
      : `sudo -S -p '' bash ${remoteScriptPath}; EXIT_CODE=$?; rm -f ${remoteScriptPath} ${remoteTarPath}; exit $EXIT_CODE`;

    let sawComplete = false;
    const result = await execRemote(conn, cmd, {
      stdinData: isRoot ? undefined : `${cfg.password}\n`,
      secretToScrub: cfg.password,
      timeoutMs: 12 * 60 * 1000, // 12 minutes max for full VPS provisioning + npm install + vite build
      onLine: (line) => {
        if (line.startsWith('::STEP::')) {
          const parts = line.split('::');
          // ['', 'STEP', stepId, status, detail]
          const stepId = parts[2] as SshDeployStepId;
          const status = parts[3] as SshDeployStepState['status'];
          const detail = parts.slice(4).join('::');
          updateStep(job, stepId, status, detail);
          if (detail) appendLog(job, detail);
          return;
        }
        if (line.startsWith('::SSL_ACTIVE::')) {
          job.state.sslActive = line.endsWith('1');
          return;
        }
        if (line.includes('::DEPLOY_COMPLETE::')) {
          sawComplete = true;
          return;
        }
        appendLog(job, line);
      },
    });

    if (job.cancelled) {
      throw new Error('عملیات توسط مدیر لغو شد.');
    }

    if (result.code !== 0 || !sawComplete) {
      throw new Error(
        `اجرای اسکریپت نصب روی سرور با کد خطای ${result.code} متوقف شد. جزئیات را در لاگ بالا بررسی کنید.`
      );
    }

    job.state.status = 'completed';
    job.state.finishedAtMs = Date.now();
    job.state.siteUrl = `${job.state.sslActive ? 'https' : 'http'}://${cfg.domain}`;
    appendLog(job, `نصب با موفقیت کامل شد! آدرس سایت: ${job.state.siteUrl}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'خطای نامشخص در نصب روی سرور';
    job.state.status = job.cancelled ? 'cancelled' : 'failed';
    job.state.finishedAtMs = Date.now();
    job.state.error = scrubSecret(message, cfg.password);
    // Mark whichever step is currently running as error
    const runningStep = job.state.steps.find((s) => s.status === 'running');
    if (runningStep) {
      runningStep.status = 'error';
      runningStep.detail = job.state.error;
    }
    appendLog(job, `خطا: ${job.state.error}`);
  } finally {
    // Discard password reference & clean up resources
    cfg.password = '';
    if (job.sshClient) {
      try {
        job.sshClient.end();
      } catch {
        // ignore
      }
      job.sshClient = null;
    }
    if (localTarPath) {
      try {
        if (fs.existsSync(localTarPath)) fs.unlinkSync(localTarPath);
      } catch {
        // ignore
      }
    }
  }
}

function cloneJobState(s: SshDeployJobStatus): SshDeployJobStatus {
  return {
    ...s,
    steps: s.steps.map((st) => ({ ...st })),
    logs: [...s.logs],
  };
}

export function getDeployJobStatus(jobId: string): SshDeployJobStatus | null {
  const job = jobs.get(jobId);
  return job ? cloneJobState(job.state) : null;
}

export function listRecentDeployJobs(): SshDeployJobStatus[] {
  return [...jobs.values()]
    .map((j) => cloneJobState(j.state))
    .sort((a, b) => b.startedAtMs - a.startedAtMs);
}

export function cancelDeployJob(jobId: string): SshDeployJobStatus | null {
  const job = jobs.get(jobId);
  if (!job) return null;
  if (job.state.status === 'running') {
    job.cancelled = true;
    appendLog(job, 'درخواست لغو عملیات نصب ارسال شد...');
    if (job.sshClient) {
      try {
        job.sshClient.end();
      } catch {
        // ignore
      }
      job.sshClient = null;
    }
  }
  return cloneJobState(job.state);
}
