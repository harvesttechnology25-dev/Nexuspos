import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';

export const ALLOWED_BUSINESS_TYPES = [
  'RETAIL',
  'RESTAURANT',
  'PHARMACY',
  'STATIONERY',
  'MICROFINANCE',
  'CAR_WASH',
] as const;

export type ValidBusinessType = (typeof ALLOWED_BUSINESS_TYPES)[number];

/**
 * Strictly validates and normalizes businessType against an explicit allowlist.
 * Prevents path traversal or invalid MySQL partition keys.
 */
export function validateBusinessType(raw: unknown, fallback: ValidBusinessType = 'RETAIL'): ValidBusinessType {
  const normalized = String(raw || fallback).trim().toUpperCase();
  if ((ALLOWED_BUSINESS_TYPES as readonly string[]).includes(normalized)) {
    return normalized as ValidBusinessType;
  }
  return fallback;
}

export const DEFAULT_TENANT_ID = 'default';

/**
 * Strictly validates and normalizes tenantId against an explicit safe-character pattern.
 * Prevents path traversal or malformed partition keys.
 */
export function validateTenantId(raw: unknown, fallback: string = DEFAULT_TENANT_ID): string {
  if (raw === null || raw === undefined) return fallback;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') return DEFAULT_TENANT_ID;
  if (/^[a-zA-Z0-9_-]{1,64}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

/**
 * Bounded In-Memory TTL Cache with ETag support.
 * Eliminates repeated disk reads, JSON parsing, and MySQL queries under high concurrency.
 */
interface CacheEntry<T> {
  value: T;
  etag: string;
  expiresAt: number;
  updatedAt: number;
}

export class MemoryCache<T = any> {
  private store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  private computeETag(value: unknown): string {
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    const hash = crypto.createHash('sha1').update(serialized).digest('base64url').slice(0, 16);
    return `W/"${hash}"`;
  }

  get(key: string): CacheEntry<T> | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  set(key: string, value: T, ttlMs = 15000): CacheEntry<T> {
    if (this.store.size >= this.maxEntries && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    const now = Date.now();
    const entry: CacheEntry<T> = {
      value,
      etag: this.computeETag(value),
      expiresAt: now + ttlMs,
      updatedAt: now,
    };
    this.store.set(key, entry);
    return entry;
  }

  invalidate(key: string): void {
    this.store.delete(key);
  }

  invalidatePrefix(prefix: string): void {
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }

  clear(): void {
    this.store.clear();
  }

  stats(): { entries: number; maxEntries: number } {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (now > v.expiresAt) this.store.delete(k);
    }
    return { entries: this.store.size, maxEntries: this.maxEntries };
  }
}

/**
 * Sliding-window In-Memory Rate Limiter with automatic stale-key pruning.
 */
interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  message?: string;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, maxRequests, keyPrefix = 'rl', message } = options;
  const buckets = new Map<string, Bucket>();

  // Periodic cleanup prevents unbounded memory growth from unique IPs
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [k, bucket] of buckets.entries()) {
      if (now >= bucket.resetAt) {
        buckets.delete(k);
      }
    }
  }, Math.max(windowMs, 30000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim()
      || req.ip
      || req.socket.remoteAddress
      || 'unknown';

    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 1, resetAt: now + windowMs };
      buckets.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, maxRequests - bucket.count);
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message || 'Too many requests. Please try again shortly.',
        retryAfterSeconds: retryAfterSec,
      });
    }

    return next();
  };
}

/**
 * Request Timeout & Slow-Route Monitoring Middleware for API routes.
 */
export function requestTimeoutMiddleware(timeoutMs = 30000) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Skip SSE long-lived connections
    if (req.path === '/api/updates' || req.headers.accept?.includes('text/event-stream')) {
      return next();
    }

    const start = Date.now();
    let timedOut = false;

    const timer = setTimeout(() => {
      if (!res.headersSent) {
        timedOut = true;
        console.warn(`[API Timeout] ${req.method} ${req.originalUrl} exceeded ${timeoutMs}ms`);
        res.status(504).json({
          error: 'Request timed out. Please retry or narrow your query.',
        });
      }
    }, timeoutMs);

    res.on('finish', () => {
      clearTimeout(timer);
      const elapsed = Date.now() - start;
      if (!timedOut && elapsed > 2000) {
        console.warn(`[Slow API] ${req.method} ${req.originalUrl} took ${elapsed}ms (status ${res.statusCode})`);
      }
    });

    res.on('close', () => {
      clearTimeout(timer);
    });

    next();
  };
}

/**
 * Validates that an outbound URL uses http/https and does not target private/loopback/metadata IPs.
 */
export function assertSafeExternalUrl(rawUrl: string, allowedHosts?: string[]): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid external URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Unsupported URL protocol');
  }

  const host = parsed.hostname.toLowerCase();
  const isBlockedHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal');

  if (isBlockedHost) {
    throw new Error('Outbound requests to local or private network addresses are blocked');
  }

  if (allowedHosts && allowedHosts.length > 0) {
    const matches = allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    if (!matches) {
      throw new Error(`Outbound host "${host}" is not in the allowed host list`);
    }
  }

  return parsed;
}

/**
 * Fetch wrapper with mandatory AbortController timeout so external providers can never hang Node sockets.
 */
export async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 10000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`External request timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Serialized atomic JSON file writer (prevents race-condition corruption under high concurrency).
 * Writes to a temporary file first and renames atomically inside a per-file async mutex.
 */
const fileWriteLocks = new Map<string, Promise<void>>();

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const resolved = path.resolve(filePath);
  const previous = fileWriteLocks.get(resolved) || Promise.resolve();

  const nextWrite = previous
    .catch(() => {})
    .then(async () => {
      const tmpPath = `${resolved}.${process.pid}.${Date.now()}.tmp`;
      const content = JSON.stringify(data, null, 2);
      await fs.promises.writeFile(tmpPath, content, 'utf-8');
      await fs.promises.rename(tmpPath, resolved);
    });

  fileWriteLocks.set(resolved, nextWrite);
  try {
    await nextWrite;
  } finally {
    if (fileWriteLocks.get(resolved) === nextWrite) {
      fileWriteLocks.delete(resolved);
    }
  }
}

/**
 * Safely confines a filename inside a target directory (blocks path traversal like ../../).
 */
export function resolveConfinedFilePath(baseDir: string, unsafeFilename: string): string {
  const baseResolved = path.resolve(baseDir);
  const cleanName = path.basename(String(unsafeFilename || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleanName || cleanName === '.' || cleanName === '..') {
    throw new Error('Invalid filename');
  }
  const target = path.resolve(baseResolved, cleanName);
  if (!target.startsWith(baseResolved + path.sep)) {
    throw new Error('File path escapes allowed directory');
  }
  return target;
}

/**
 * Field projection & lite-mode payload trimmer for /api/store responses.
 * Allows clients/dashboards to request only needed collections (e.g. ?fields=products,sales&lite=true).
 */
export function projectStoreResponse(data: any, fieldsParam?: string, lite = false): any {
  if (!data || typeof data !== 'object') return data;

  let projected = data;

  if (fieldsParam && typeof fieldsParam === 'string' && fieldsParam.trim()) {
    const requested = fieldsParam
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);

    if (requested.length > 0) {
      const subset: Record<string, any> = {};
      for (const field of requested) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
          subset[field] = data[field];
        }
      }
      if (data.settings && !subset.settings) {
        subset.settings = data.settings;
      }
      projected = subset;
    }
  }

  if (lite) {
    const clone: Record<string, any> = { ...projected };
    if (Array.isArray(clone.logs) && clone.logs.length > 200) {
      clone.logs = clone.logs.slice(0, 200);
    }
    if (Array.isArray(clone.products)) {
      clone.products = clone.products.map((p: any) => {
        if (p?.imageUrl && typeof p.imageUrl === 'string' && p.imageUrl.startsWith('data:image') && p.imageUrl.length > 4096) {
          const { imageUrl: _omitted, ...rest } = p;
          return { ...rest, hasInlineImage: true };
        }
        return p;
      });
    }
    return clone;
  }

  return projected;
}

export type JobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

export interface BackgroundJobRecord {
  id: string;
  name: string;
  dedupeKey?: string;
  status: JobStatus;
  attempts: number;
  maxRetries: number;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  result?: any;
  error?: string;
}

interface InternalJob {
  record: BackgroundJobRecord;
  handler: () => Promise<any>;
}

export class BackgroundJobQueue {
  private pending: InternalJob[] = [];
  private activeCount = 0;
  private readonly maxConcurrency: number;
  private readonly maxHistory: number;
  private history = new Map<string, BackgroundJobRecord>();
  private dedupeIndex = new Map<string, InternalJob>();

  constructor(maxConcurrency = 2, maxHistory = 100) {
    this.maxConcurrency = Math.max(1, maxConcurrency);
    this.maxHistory = Math.max(20, maxHistory);
  }

  enqueue(options: {
    name: string;
    handler: () => Promise<any>;
    dedupeKey?: string;
    maxRetries?: number;
  }): BackgroundJobRecord {
    const { name, handler, dedupeKey, maxRetries = 2 } = options;

    if (dedupeKey && this.dedupeIndex.has(dedupeKey)) {
      const existing = this.dedupeIndex.get(dedupeKey)!;
      if (existing.record.status === 'QUEUED') {
        existing.handler = handler;
        existing.record.createdAt = new Date().toISOString();
        return existing.record;
      }
    }

    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const record: BackgroundJobRecord = {
      id,
      name,
      dedupeKey,
      status: 'QUEUED',
      attempts: 0,
      maxRetries,
      createdAt: new Date().toISOString(),
    };

    const job: InternalJob = { record, handler };
    this.pending.push(job);
    this.saveToHistory(record);

    if (dedupeKey) {
      this.dedupeIndex.set(dedupeKey, job);
    }

    this.drain();
    return record;
  }

  private saveToHistory(record: BackgroundJobRecord): void {
    if (this.history.size >= this.maxHistory && !this.history.has(record.id)) {
      const oldestId = this.history.keys().next().value;
      if (oldestId !== undefined) {
        this.history.delete(oldestId);
      }
    }
    this.history.set(record.id, record);
  }

  private drain(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      if (!job) break;

      if (job.record.dedupeKey && this.dedupeIndex.get(job.record.dedupeKey) === job) {
        this.dedupeIndex.delete(job.record.dedupeKey);
      }

      this.runJob(job);
    }
  }

  private async runJob(job: InternalJob): Promise<void> {
    this.activeCount += 1;
    job.record.status = 'RUNNING';
    job.record.startedAt = new Date().toISOString();
    const startTs = Date.now();

    try {
      while (true) {
        job.record.attempts += 1;
        try {
          const result = await job.handler();
          job.record.status = 'COMPLETED';
          job.record.result = result;
          job.record.finishedAt = new Date().toISOString();
          job.record.durationMs = Date.now() - startTs;
          break;
        } catch (err: any) {
          if (job.record.attempts <= job.record.maxRetries) {
            const backoffMs = Math.min(5000, 400 * Math.pow(2, job.record.attempts - 1));
            await new Promise((resolve) => setTimeout(resolve, backoffMs));
            continue;
          }
          job.record.status = 'FAILED';
          job.record.error = err?.message || String(err);
          job.record.finishedAt = new Date().toISOString();
          job.record.durationMs = Date.now() - startTs;
          console.error(`[JobQueue] Job "${job.record.name}" (${job.record.id}) failed:`, job.record.error);
          break;
        }
      }
    } finally {
      this.activeCount -= 1;
      setImmediate(() => this.drain());
    }
  }

  getJob(id: string): BackgroundJobRecord | null {
    return this.history.get(id) || null;
  }

  listJobs(limit = 30): BackgroundJobRecord[] {
    return Array.from(this.history.values()).reverse().slice(0, limit);
  }

  stats(): { active: number; queued: number; totalTracked: number } {
    return {
      active: this.activeCount,
      queued: this.pending.length,
      totalTracked: this.history.size,
    };
  }
}

export const backgroundQueue = new BackgroundJobQueue(2, 100);

