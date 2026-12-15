import { BusinessType, User } from '../types';

const OFFLINE_PROFILES_KEY = 'nexus_pos_v2_offline_profiles';

export interface OfflineAuthProfile {
  tenantId: string;
  businessType: BusinessType;
  businessName: string;
  ownerName: string;
  username: string;
  verifierSalt: string;
  verifierHash: string;
  user: User;
  updatedAt: string;
}

// Compact pure-JS SHA-256 fallback for LAN HTTP origins where window.crypto.subtle is unavailable
function sha256FallbackHex(input: string): string {
  const utf8 = unescape(encodeURIComponent(input));
  const msg: number[] = [];
  for (let i = 0; i < utf8.length; i++) msg.push(utf8.charCodeAt(i));

  const bitLen = msg.length * 8;
  msg.push(0x80);
  while ((msg.length % 64) !== 56) msg.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  msg.push((hi >>> 24) & 0xff, (hi >>> 16) & 0xff, (hi >>> 8) & 0xff, hi & 0xff);
  msg.push((lo >>> 24) & 0xff, (lo >>> 16) & 0xff, (lo >>> 8) & 0xff, lo & 0xff);

  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < msg.length; offset += 64) {
    const W = new Array<number>(64);
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      W[i] = ((msg[idx] << 24) | (msg[idx + 1] << 16) | (msg[idx + 2] << 8) | msg[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, W[i - 15]) ^ rotr(18, W[i - 15]) ^ (W[i - 15] >>> 3);
      const s1 = rotr(17, W[i - 2]) ^ rotr(19, W[i - 2]) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ ((~e) & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

async function computeSaltedVerifier(
  salt: string,
  tenantId: string,
  username: string,
  password: string
): Promise<string> {
  const payload = `${salt}:${tenantId.trim()}:${username.toLowerCase().trim()}:${password}`;
  try {
    if (typeof window !== 'undefined' && window.crypto?.subtle && typeof TextEncoder !== 'undefined') {
      const bytes = new TextEncoder().encode(payload);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall back to pure-JS SHA-256
  }
  return sha256FallbackHex(payload);
}

function generateSalt(): string {
  try {
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      const arr = new Uint8Array(12);
      window.crypto.getRandomValues(arr);
      return Array.from(arr)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {}
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function listOfflineProfiles(): OfflineAuthProfile[] {
  try {
    const raw = localStorage.getItem(OFFLINE_PROFILES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOfflineProfiles(profiles: OfflineAuthProfile[]): void {
  try {
    localStorage.setItem(OFFLINE_PROFILES_KEY, JSON.stringify(profiles));
  } catch (e) {
    console.warn('Could not save offline auth vault:', e);
  }
}

export async function saveOfflineAuthProfile(params: {
  tenantId: string;
  businessType: BusinessType;
  businessName: string;
  ownerName: string;
  username: string;
  user: User;
  password: string;
}): Promise<void> {
  const tenantId = (params.tenantId || 'default').trim();
  const username = String(params.username || '').toLowerCase().trim();
  if (!username || !params.password) return;

  const salt = generateSalt();
  const verifierHash = await computeSaltedVerifier(salt, tenantId, username, params.password);

  // Strip raw/hashed password before persisting profile into localStorage
  const { password: _discarded, ...restUser } = params.user as User & { password?: string };
  const safeUser: User = {
    ...restUser,
    tenantId,
    password: '',
  };

  const entry: OfflineAuthProfile = {
    tenantId,
    businessType: params.businessType || 'RETAIL',
    businessName: params.businessName || params.user.businessName || `Biashara (${params.businessType})`,
    ownerName: params.ownerName || params.user.name || username,
    username,
    verifierSalt: salt,
    verifierHash,
    user: safeUser,
    updatedAt: new Date().toISOString(),
  };

  const existing = listOfflineProfiles().filter(
    (p) => !(p.tenantId === tenantId && p.username.toLowerCase().trim() === username)
  );
  existing.unshift(entry);
  writeOfflineProfiles(existing.slice(0, 40));
}

export async function verifyOfflineAuthProfiles(
  username: string,
  password: string,
  chosenTenantId?: string
): Promise<{
  matched?: OfflineAuthProfile;
  requireTenantSelection?: boolean;
  tenantMatches?: Array<{
    tenantId: string;
    businessType: BusinessType;
    businessName: string;
    ownerName: string;
    username: string;
  }>;
}> {
  const cleanUser = String(username || '').toLowerCase().trim();
  if (!cleanUser || !password) return {};

  const profiles = listOfflineProfiles().filter(
    (p) =>
      p.username.toLowerCase().trim() === cleanUser &&
      (!chosenTenantId || p.tenantId === chosenTenantId)
  );

  const validMatches: OfflineAuthProfile[] = [];
  for (const profile of profiles) {
    const exactHash = await computeSaltedVerifier(profile.verifierSalt, profile.tenantId, cleanUser, password);
    if (exactHash === profile.verifierHash) {
      validMatches.push(profile);
      continue;
    }
    const trimmed = password.trim();
    if (trimmed !== password) {
      const trimmedHash = await computeSaltedVerifier(profile.verifierSalt, profile.tenantId, cleanUser, trimmed);
      if (trimmedHash === profile.verifierHash) {
        validMatches.push(profile);
      }
    }
  }

  if (validMatches.length === 0) return {};
  if (validMatches.length > 1 && !chosenTenantId) {
    return {
      requireTenantSelection: true,
      tenantMatches: validMatches.map((m) => ({
        tenantId: m.tenantId,
        businessType: m.businessType,
        businessName: m.businessName,
        ownerName: m.ownerName,
        username: m.username,
      })),
    };
  }
  return { matched: validMatches[0] };
}

const SYNC_META_PREFIX = 'nexus_pos_v2_sync_meta_t_';

export interface OfflineSyncMeta {
  dirty: boolean;
  pendingChanges: number;
  lastLocalEditAt: string | null;
  lastSyncedAt: string | null;
  deletedIds: Record<string, string[]>;
}

function getSyncMetaKey(tenantId: string, bType: string): string {
  const cleanTenant = (tenantId || 'default').trim() || 'default';
  const cleanType = (bType || 'RETAIL').trim().toUpperCase();
  return `${SYNC_META_PREFIX}${cleanTenant}_${cleanType}`;
}

export function readSyncMeta(tenantId: string, bType: string): OfflineSyncMeta {
  try {
    const raw = localStorage.getItem(getSyncMetaKey(tenantId, bType));
    if (!raw) {
      return {
        dirty: false,
        pendingChanges: 0,
        lastLocalEditAt: null,
        lastSyncedAt: null,
        deletedIds: {},
      };
    }
    const parsed = JSON.parse(raw);
    return {
      dirty: Boolean(parsed?.dirty),
      pendingChanges: Number(parsed?.pendingChanges || 0),
      lastLocalEditAt: parsed?.lastLocalEditAt || null,
      lastSyncedAt: parsed?.lastSyncedAt || null,
      deletedIds: parsed?.deletedIds && typeof parsed.deletedIds === 'object' ? parsed.deletedIds : {},
    };
  } catch {
    return {
      dirty: false,
      pendingChanges: 0,
      lastLocalEditAt: null,
      lastSyncedAt: null,
      deletedIds: {},
    };
  }
}

function writeSyncMeta(tenantId: string, bType: string, meta: OfflineSyncMeta): void {
  try {
    localStorage.setItem(getSyncMetaKey(tenantId, bType), JSON.stringify(meta));
  } catch (e) {
    console.warn('Could not persist offline sync metadata:', e);
  }
}

export function markOfflineDirty(
  tenantId: string,
  bType: string,
  deletedEntity?: string,
  deletedId?: string
): OfflineSyncMeta {
  const current = readSyncMeta(tenantId, bType);
  const nextDeleted = { ...(current.deletedIds || {}) };
  if (deletedEntity && deletedId) {
    const list = Array.isArray(nextDeleted[deletedEntity]) ? [...nextDeleted[deletedEntity]] : [];
    if (!list.includes(deletedId)) {
      list.push(deletedId);
    }
    nextDeleted[deletedEntity] = list.slice(-2000);
  }

  const next: OfflineSyncMeta = {
    dirty: true,
    pendingChanges: Math.max(1, (current.pendingChanges || 0) + 1),
    lastLocalEditAt: new Date().toISOString(),
    lastSyncedAt: current.lastSyncedAt,
    deletedIds: nextDeleted,
  };
  writeSyncMeta(tenantId, bType, next);
  return next;
}

export function clearSyncMeta(tenantId: string, bType: string, syncedAt?: string): OfflineSyncMeta {
  const next: OfflineSyncMeta = {
    dirty: false,
    pendingChanges: 0,
    lastLocalEditAt: null,
    lastSyncedAt: syncedAt || new Date().toISOString(),
    deletedIds: {},
  };
  writeSyncMeta(tenantId, bType, next);
  return next;
}

