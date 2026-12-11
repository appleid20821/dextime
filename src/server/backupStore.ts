import fs from 'node:fs';
import path from 'node:path';

const BACKUP_DIR = path.resolve(process.cwd(), '.cache/backup');
const ARCHIVES_DIR = path.join(BACKUP_DIR, 'archives');
const SETTINGS_PATH = path.join(BACKUP_DIR, 'settings.json');
const ACCESS_STATE_PATH = path.resolve(process.cwd(), '.cache/access/state.json');
const CHAT_STORE_PATH = path.resolve(process.cwd(), '.cache/chat-store.json');

export interface BackupScheduleConfig {
  frequency: 'disabled' | '1h' | '6h' | '24h' | '7d';
  lastBackupAtMs: number | null;
  autoDriveSync: boolean;
}

export interface SiteBackupPayload {
  version: number;
  timestamp: number;
  label: string;
  accessState: any;
  chatState: any;
  extraFiles?: Record<string, any>;
}

export interface BackupArchiveMeta {
  id: string;
  filename: string;
  timestamp: number;
  label: string;
  sizeBytes: number;
}

function ensureDirs() {
  if (!fs.existsSync(ARCHIVES_DIR)) {
    fs.mkdirSync(ARCHIVES_DIR, { recursive: true });
  }
}

export function loadBackupSettings(): BackupScheduleConfig {
  ensureDirs();
  try {
    if (fs.existsSync(SETTINGS_PATH)) {
      const raw = fs.readFileSync(SETTINGS_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        frequency: parsed.frequency || 'disabled',
        lastBackupAtMs: parsed.lastBackupAtMs || null,
        autoDriveSync: Boolean(parsed.autoDriveSync),
      };
    }
  } catch (e) {
    console.error('Error loading backup settings:', e);
  }
  return { frequency: 'disabled', lastBackupAtMs: null, autoDriveSync: false };
}

export function saveBackupSettings(config: BackupScheduleConfig): void {
  ensureDirs();
  try {
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(config, null, 2), 'utf-8');
  } catch (e) {
    console.error('Error saving backup settings:', e);
  }
}

export function createServerBackup(label?: string): { id: string; filename: string; payload: SiteBackupPayload } {
  ensureDirs();
  let accessState = {};
  let chatState = {};

  try {
    if (fs.existsSync(ACCESS_STATE_PATH)) {
      accessState = JSON.parse(fs.readFileSync(ACCESS_STATE_PATH, 'utf-8'));
    }
  } catch (e) {
    console.error('Error reading access state for backup:', e);
  }

  try {
    if (fs.existsSync(CHAT_STORE_PATH)) {
      chatState = JSON.parse(fs.readFileSync(CHAT_STORE_PATH, 'utf-8'));
    }
  } catch (e) {
    console.error('Error reading chat store for backup:', e);
  }

  const timestamp = Date.now();
  const dateStr = new Date(timestamp).toISOString().replace(/[:.]/g, '-');
  const backupId = `backup_${dateStr}_${Math.random().toString(36).slice(2, 6)}`;
  const filename = `${backupId}.json`;

  const payload: SiteBackupPayload = {
    version: 1,
    timestamp,
    label: label || `ETHLab Backup - ${new Date(timestamp).toLocaleString()}`,
    accessState,
    chatState,
  };

  const filePath = path.join(ARCHIVES_DIR, filename);
  const jsonStr = JSON.stringify(payload, null, 2);
  fs.writeFileSync(filePath, jsonStr, 'utf-8');

  const settings = loadBackupSettings();
  settings.lastBackupAtMs = timestamp;
  saveBackupSettings(settings);

  return { id: backupId, filename, payload };
}

export function listServerBackups(): BackupArchiveMeta[] {
  ensureDirs();
  try {
    const files = fs.readdirSync(ARCHIVES_DIR).filter((f) => f.endsWith('.json'));
    const list: BackupArchiveMeta[] = [];
    for (const filename of files) {
      const filePath = path.join(ARCHIVES_DIR, filename);
      const stat = fs.statSync(filePath);
      let label = filename;
      let timestamp = stat.mtimeMs;
      try {
        const raw = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed.label) label = parsed.label;
        if (parsed.timestamp) timestamp = parsed.timestamp;
      } catch (e) {
        // ignore
      }
      list.push({
        id: filename.replace('.json', ''),
        filename,
        timestamp,
        label,
        sizeBytes: stat.size,
      });
    }
    return list.sort((a, b) => b.timestamp - a.timestamp);
  } catch (e) {
    console.error('Error listing server backups:', e);
    return [];
  }
}

export function restoreServerBackup(payload: SiteBackupPayload): boolean {
  try {
    if (!payload || typeof payload !== 'object') return false;

    if (payload.accessState) {
      const accessDir = path.dirname(ACCESS_STATE_PATH);
      if (!fs.existsSync(accessDir)) fs.mkdirSync(accessDir, { recursive: true });
      fs.writeFileSync(ACCESS_STATE_PATH, JSON.stringify(payload.accessState, null, 2), 'utf-8');
    }

    if (payload.chatState) {
      const chatDir = path.dirname(CHAT_STORE_PATH);
      if (!fs.existsSync(chatDir)) fs.mkdirSync(chatDir, { recursive: true });
      fs.writeFileSync(CHAT_STORE_PATH, JSON.stringify(payload.chatState, null, 2), 'utf-8');
    }

    return true;
  } catch (e) {
    console.error('Error restoring backup:', e);
    return false;
  }
}

export function getBackupPayloadById(id: string): SiteBackupPayload | null {
  ensureDirs();
  const filename = id.endsWith('.json') ? id : `${id}.json`;
  const filePath = path.join(ARCHIVES_DIR, filename);
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as SiteBackupPayload;
    }
  } catch (e) {
    console.error('Error reading backup file:', e);
  }
  return null;
}

let scheduledInterval: NodeJS.Timeout | null = null;
export function initScheduledBackups() {
  if (scheduledInterval) clearInterval(scheduledInterval);
  scheduledInterval = setInterval(() => {
    const settings = loadBackupSettings();
    if (settings.frequency === 'disabled') return;
    const now = Date.now();
    let intervalMs = 24 * 60 * 60 * 1000;
    if (settings.frequency === '1h') intervalMs = 60 * 60 * 1000;
    else if (settings.frequency === '6h') intervalMs = 6 * 60 * 60 * 1000;
    else if (settings.frequency === '24h') intervalMs = 24 * 60 * 60 * 1000;
    else if (settings.frequency === '7d') intervalMs = 7 * 24 * 60 * 60 * 1000;

    if (!settings.lastBackupAtMs || now - settings.lastBackupAtMs >= intervalMs) {
      createServerBackup(`ETHLab Scheduled Backup (${settings.frequency}) - ${new Date().toLocaleString()}`);
    }
  }, 60_000);
}

export function deleteServerBackup(id: string): boolean {
  ensureDirs();
  const filename = id.endsWith('.json') ? id : `${id}.json`;
  const filePath = path.join(ARCHIVES_DIR, filename);
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch (e) {
    console.error('Error deleting server backup:', e);
  }
  return false;
}

