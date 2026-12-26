import express from "express";
import path from "path";
import fs from "fs";
import http from "http";
import https from "https";
import os from "os";

function loadEnvFile(envPath = path.join(process.cwd(), ".env")): void {
  try {
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, "utf-8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const withoutExport = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
      const eqIndex = withoutExport.indexOf("=");
      if (eqIndex <= 0) continue;
      const key = withoutExport.slice(0, eqIndex).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = withoutExport.slice(eqIndex + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"') && value.length >= 2) || (value.startsWith("'") && value.endsWith("'") && value.length >= 2)) {
        value = value.slice(1, -1);
      } else {
        const hashIdx = value.indexOf(" #");
        if (hashIdx !== -1) value = value.slice(0, hashIdx).trim();
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch (err: any) {
    console.warn("[Env] Could not load .env file:", err?.message || err);
  }
}
loadEnvFile();
import crypto from "crypto";
import compression from "compression";
import * as webpush from "web-push";
import nodemailer from "nodemailer";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { 
  getMySQLPool, 
  getStoreFromMySQL, 
  saveStoreToMySQL,
  saveStoreSnapshotToMySQL,
  syncRelationalTablesOnly,
  resetMySQLDatabase,
  getMySQLStatus, 
  updateMySQLConfig, 
  testMySQLConnection, 
  generateSQLDump,
  executeSQLScript,
  isMySQLConnected,
  closeMySQLPool,
  queryPaginatedSales,
  queryPaginatedProducts,
  queryPaginatedLogs,
  archiveOldRecords,
  parseNexusSQLDumpToStore,
  normalizeTenantId,
  VisitorLogRow,
  insertVisitorLogToMySQL,
  queryVisitorLogsFromMySQL,
  updateBusinessOwnerPasswordInMySQL,
  deleteBusinessOwnerUserFromMySQL,
  listAllMySQLStorePartitions,
  generateFullSystemSQLDump,
  parseFullSystemSQLDump
} from "./server/mysql.ts";
import { validateStrongPassword } from "./utils/passwordPolicy.ts";
import {
  MemoryCache,
  createRateLimiter,
  requestTimeoutMiddleware,
  validateBusinessType,
  validateTenantId,
  DEFAULT_TENANT_ID,
  writeJsonAtomic,
  resolveConfinedFilePath,
  fetchWithTimeout,
  assertSafeExternalUrl,
  projectStoreResponse,
  ALLOWED_BUSINESS_TYPES,
  backgroundQueue
} from "./server/perfMiddleware.ts";
import { getDefaultAdminPermissionsForBusinessType } from "./utils/businessModules.ts";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Enable trust proxy for Google Cloud Run / reverse proxies to correctly detect HTTPS
  app.set("trust proxy", true);

  // Enable Gzip/Deflate compression for all responses >= 1KB (speeds up mobile & LAN loading)
  app.use(compression({ threshold: 1024 }));

  // Bounded In-Memory TTL Caches (eliminates repeated disk/DB hits under high concurrency)
  const storeCache = new MemoryCache<any>(24);
  const settingsCache = new MemoryCache<any>(8);
  const dbStatusCache = new MemoryCache<any>(4);

  // Tiered Sliding-Window Rate Limiters & Request Timeouts
  const apiGeneralLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 240,
    keyPrefix: "api_gen",
    message: "Too many API requests. Please wait a moment and try again.",
  });
  const apiWriteLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 90,
    keyPrefix: "api_write",
    message: "Write rate limit reached. Changes will retry automatically.",
  });
  const apiSensitiveLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    maxRequests: 25,
    keyPrefix: "api_sensitive",
    message: "Too many requests to this endpoint. Please wait before retrying.",
  });

  app.use("/api", requestTimeoutMiddleware(30000));
  app.use("/api", apiGeneralLimiter);
  app.use("/api/auth", apiSensitiveLimiter);
  app.use("/api/dalipay/initiate", apiSensitiveLimiter);
  app.use("/api/dalipay/config", apiSensitiveLimiter);
  app.use("/api/dalipay/test", apiSensitiveLimiter);
  app.use("/api/analyze", apiSensitiveLimiter);
  app.use("/api/database/reset", apiSensitiveLimiter);
  app.use("/api/database/import-sql", apiSensitiveLimiter);
  app.use("/api/vendor/sms/config", apiSensitiveLimiter);
  app.use("/api/vendor/sms/pool/topup", apiSensitiveLimiter);
  app.use("/api/vendor/sms/allocate", apiSensitiveLimiter);
  app.use("/api/vendor/sms/test", apiSensitiveLimiter);
  app.use("/api/sms/purchase/initiate", apiSensitiveLimiter);
  app.use("/api/sms/send", apiSensitiveLimiter);

  // Security Headers & HTTPS Enforcement Middleware
  app.use((req, res, next) => {
    // Check if request is forwarded over HTTP in production and redirect to HTTPS (ONLY on Cloud Run)
    const proto = req.headers["x-forwarded-proto"];
    const isCloudRun = Boolean(process.env.K_SERVICE);
    if (proto === "http" && process.env.NODE_ENV === "production" && isCloudRun) {
      return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }

    // HTTP Strict Transport Security (HSTS) - ONLY on Cloud Run to prevent breaking local LAN HTTP
    if (isCloudRun) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
    }
    // Prevent MIME-sniffing
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Referrer Policy
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    // Allow Google Sign-In popups to complete OAuth flow cleanly
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    // XSS Protection for legacy browsers
    res.setHeader("X-XSS-Protection", "1; mode=block");

    next();
  });

  // Initialize MySQL connection on startup
  getMySQLPool().catch((e) => {
    console.warn("[MySQL] Initial startup connect check:", e.message);
  });

  // CORS and preflight headers supporting credentialed same-origin / preview iframe sessions
  app.use((req, res, next) => {
    const requestOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    if (requestOrigin) {
      let isAllowedOrigin = false;
      try {
        const originUrl = new URL(requestOrigin);
        const originHost = originUrl.host.toLowerCase();
        const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
        const appUrlHost = process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : "";
        const isLocalhost = originUrl.hostname === "localhost" || originUrl.hostname === "127.0.0.1";
        if ((reqHost && originHost === reqHost) || (appUrlHost && originHost === appUrlHost) || isLocalhost) {
          isAllowedOrigin = true;
        }
      } catch {
        isAllowedOrigin = false;
      }
      if (isAllowedOrigin) {
        res.header("Access-Control-Allow-Origin", requestOrigin);
        res.header("Access-Control-Allow-Credentials", "true");
        res.header("Vary", "Origin");
      }
    }
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
    if (req.method === "OPTIONS") {
      return res.sendStatus(200);
    }
    next();
  });

  // Add robust JSON body parser with rawBody capture for HMAC-SHA256 webhook signature verification
  app.use(express.json({
    limit: "150mb",
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  }));
  app.use(express.urlencoded({ limit: "150mb", extended: true }));

  const TENANTS_DIR = path.join(process.cwd(), "tenants");
  fs.promises.mkdir(TENANTS_DIR, { recursive: true }).catch(() => {});

  function resolveAuthTokenSecret(): string {
    const fromEnv = process.env.SESSION_SECRET?.trim();
    if (fromEnv && fromEnv.length >= 16) return fromEnv;

    const secretFile = path.join(process.cwd(), ".session_secret");
    try {
      if (fs.existsSync(secretFile)) {
        const stored = fs.readFileSync(secretFile, "utf-8").trim();
        if (stored.length >= 32) return stored;
      }
      const generated = crypto.randomBytes(32).toString("hex");
      fs.writeFileSync(secretFile, generated, { mode: 0o600 });
      return generated;
    } catch {
      return crypto.randomBytes(32).toString("hex");
    }
  }

  const AUTH_TOKEN_SECRET = resolveAuthTokenSecret();
  const AUTH_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

  interface AuthTokenPayload {
    userId: string;
    username: string;
    role: string;
    tenantId: string;
    allowedBusinessTypes: string[];
    exp: number;
  }

  function issueSessionToken(user: any, tenantId: string): string {
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    const payload: AuthTokenPayload = {
      userId: String(user?.id || ""),
      username: String(user?.username || "").toLowerCase().trim(),
      role: String(user?.role || "CASHIER").toUpperCase(),
      tenantId: safeTenant,
      allowedBusinessTypes: Array.isArray(user?.allowedBusinessTypes)
        ? user.allowedBusinessTypes.map((t: any) => String(t).toUpperCase())
        : [],
      exp: Date.now() + AUTH_TOKEN_TTL_MS,
    };
    const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sig = crypto.createHmac("sha256", AUTH_TOKEN_SECRET).update(encoded).digest("base64url");
    return `${encoded}.${sig}`;
  }

  function verifySessionToken(token: string): AuthTokenPayload | null {
    if (!token || typeof token !== "string") return null;
    const dotIdx = token.indexOf(".");
    if (dotIdx <= 0) return null;
    const encoded = token.slice(0, dotIdx);
    const sig = token.slice(dotIdx + 1);
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac("sha256", AUTH_TOKEN_SECRET).update(encoded).digest("base64url");
    try {
      const a = Buffer.from(sig, "utf8");
      const b = Buffer.from(expectedSig, "utf8");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      if (!decoded || typeof decoded !== "object" || !decoded.exp || Date.now() > Number(decoded.exp)) {
        return null;
      }
      return {
        userId: String(decoded.userId || ""),
        username: String(decoded.username || ""),
        role: String(decoded.role || "CASHIER").toUpperCase(),
        tenantId: validateTenantId(decoded.tenantId, DEFAULT_TENANT_ID),
        allowedBusinessTypes: Array.isArray(decoded.allowedBusinessTypes) ? decoded.allowedBusinessTypes : [],
        exp: Number(decoded.exp),
      };
    } catch {
      return null;
    }
  }

  const SESSION_COOKIE_NAME = "nexus_session";

  function isHttpsRequest(req: express.Request): boolean {
    if (req.secure) return true;
    const xfProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
    return xfProto === "https";
  }

  function readSessionCookie(req: express.Request): string | null {
    const cookieHeader = req.headers.cookie;
    if (!cookieHeader || typeof cookieHeader !== "string") return null;
    for (const part of cookieHeader.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const name = part.slice(0, idx).trim();
      if (name === SESSION_COOKIE_NAME) {
        try {
          return decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
          return part.slice(idx + 1).trim();
        }
      }
    }
    return null;
  }

  function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
    const maxAgeSec = Math.floor(AUTH_TOKEN_TTL_MS / 1000);
    const attrs = isHttpsRequest(req)
      ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${maxAgeSec}`
      : `HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
    res.append("Set-Cookie", `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`);
  }

  function clearSessionCookie(req: express.Request, res: express.Response): void {
    const attrs = isHttpsRequest(req)
      ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
      : `HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
    res.append("Set-Cookie", `${SESSION_COOKIE_NAME}=; ${attrs}`);
  }

  function hasValidCookieCsrf(req: express.Request): boolean {
    if (req.headers["x-requested-with"]) return true;
    const origin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
    if (!origin || !hostHeader) return false;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }

  app.use("/api", (req: express.Request, _res, next) => {
    const authHeader = String(req.headers.authorization || "");
    let resolvedUser: AuthTokenPayload | null = null;
    let resolvedMethod: "bearer" | "cookie" | null = null;

    if (authHeader.toLowerCase().startsWith("bearer ")) {
      const rawToken = authHeader.slice(7).trim();
      const verifiedBearer = verifySessionToken(rawToken);
      if (verifiedBearer) {
        resolvedUser = verifiedBearer;
        resolvedMethod = "bearer";
      }
    }

    if (!resolvedUser) {
      const cookieToken = readSessionCookie(req);
      const verifiedCookie = cookieToken ? verifySessionToken(cookieToken) : null;
      const isMutating = !["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase());
      if (verifiedCookie && (!isMutating || hasValidCookieCsrf(req))) {
        resolvedUser = verifiedCookie;
        resolvedMethod = "cookie";
      }
    }

    (req as any).authUser = resolvedUser;
    (req as any).authMethod = resolvedMethod;
    next();
  });

  function isVendorSession(authUser: AuthTokenPayload | null): boolean {
    if (!authUser) return false;
    return authUser.role === "VENDOR" || authUser.username === "vendor";
  }

  function requireAuth(req: express.Request, res: express.Response): AuthTokenPayload | null {
    const authUser: AuthTokenPayload | null = (req as any).authUser || null;
    if (!authUser) {
      res.status(401).json({ error: "Tafadhali ingia kwenye akaunti yako kwanza (Authentication required)." });
      return null;
    }
    return authUser;
  }

  function requireVendor(req: express.Request, res: express.Response): AuthTokenPayload | null {
    const authUser = requireAuth(req, res);
    if (!authUser) return null;
    if (!isVendorSession(authUser)) {
      res.status(403).json({ error: "Hatua hii inaruhusiwa kwa akaunti ya Vendor pekee." });
      return null;
    }
    return authUser;
  }

  function resolveAuthorizedTenantId(
    req: express.Request,
    res: express.Response,
    explicitRaw?: unknown,
    options?: { allowUnauthDefault?: boolean }
  ): string | null {
    const rawCandidate =
      explicitRaw ??
      req.query.tenantId ??
      (req.body && typeof req.body === "object" ? (req.body.tenantId ?? req.body.settings?.tenantId) : undefined) ??
      req.headers["x-tenant-id"];

    const hasExplicit = rawCandidate !== undefined && rawCandidate !== null && String(rawCandidate).trim() !== "";
    const requestedTenant = validateTenantId(rawCandidate, DEFAULT_TENANT_ID);
    const authUser: AuthTokenPayload | null = (req as any).authUser || null;

    if (authUser) {
      if (isVendorSession(authUser)) {
        return hasExplicit ? requestedTenant : authUser.tenantId;
      }
      if (hasExplicit && requestedTenant !== authUser.tenantId) {
        res.status(403).json({ error: "Huna ruhusa ya kufikia au kubadilisha data za biashara nyingine." });
        return null;
      }
      return authUser.tenantId;
    }

    if (hasExplicit && requestedTenant !== DEFAULT_TENANT_ID) {
      res.status(401).json({ error: "Tafadhali ingia kwenye akaunti yako ili kufikia data za biashara hii." });
      return null;
    }
    if (!options?.allowUnauthDefault) {
      res.status(401).json({ error: "Tafadhali ingia kwenye akaunti yako kwanza (Authentication required)." });
      return null;
    }
    return DEFAULT_TENANT_ID;
  }

  function resolveConfinedTenantDir(tenantId: string): string {
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    return resolveConfinedFilePath(TENANTS_DIR, safeTenant);
  }

  function getPartitionFilePath(bType: string, tenantId: string = DEFAULT_TENANT_ID): string {
    const safeType = validateBusinessType(bType, 'RETAIL');
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    if (safeTenant === DEFAULT_TENANT_ID) {
      return path.join(process.cwd(), `db_${safeType}.json`);
    }
    return resolveConfinedFilePath(resolveConfinedTenantDir(safeTenant), `db_${safeType}.json`);
  }

  async function writePartitionFileAtomic(bType: string, tenantId: string, data: any): Promise<string> {
    const filePath = getPartitionFilePath(bType, tenantId);
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await writeJsonAtomic(filePath, data);
    return filePath;
  }

  interface TenantPartitionEntry {
    tenantId: string;
    businessType: string;
    filePath: string;
  }

  async function listAllTenantPartitions(): Promise<TenantPartitionEntry[]> {
    const entries: TenantPartitionEntry[] = [];
    for (const bType of ALLOWED_BUSINESS_TYPES) {
      const rootFile = getPartitionFilePath(bType, DEFAULT_TENANT_ID);
      if (fs.existsSync(rootFile)) {
        entries.push({ tenantId: DEFAULT_TENANT_ID, businessType: bType, filePath: rootFile });
      }
    }
    if (fs.existsSync(TENANTS_DIR)) {
      try {
        const subDirs = await fs.promises.readdir(TENANTS_DIR, { withFileTypes: true });
        for (const dir of subDirs) {
          if (!dir.isDirectory()) continue;
          const tId = validateTenantId(dir.name, "");
          if (!tId || tId === DEFAULT_TENANT_ID) continue;
          for (const bType of ALLOWED_BUSINESS_TYPES) {
            const pFile = getPartitionFilePath(bType, tId);
            if (fs.existsSync(pFile)) {
              entries.push({ tenantId: tId, businessType: bType, filePath: pFile });
            }
          }
        }
      } catch {}
    }
    return entries;
  }

  let cleanupLeakedDefaultPromise: Promise<void> | null = null;

  async function cleanupLeakedTenantUsersFromDefault(): Promise<void> {
    if (cleanupLeakedDefaultPromise) return cleanupLeakedDefaultPromise;
    cleanupLeakedDefaultPromise = (async () => {
      try {
        const allPartitions = await listAllTenantPartitions();
        const nonDefaultPartitions = allPartitions.filter((p) => p.tenantId !== DEFAULT_TENANT_ID);
        if (nonDefaultPartitions.length === 0) return;

        const SYSTEM_RESERVED_IDS = new Set(["1", "2", "3", "admin", "vendor"]);
        const realTenantUserIds = new Set<string>();
        const realTenantUserKeys = new Set<string>();
        const realTenantStoreNames = new Set<string>();
        const realTenantBranchIds = new Set<string>();

        for (const part of nonDefaultPartitions) {
          try {
            const store = await loadCachedPartitionStore(part.businessType, part.tenantId);
            if (!store || typeof store !== "object") continue;
            const sName = String(store?.settings?.storeName || "").trim().toLowerCase();
            if (sName && sName !== "nexus pos" && sName !== "nexus retail pos") {
              realTenantStoreNames.add(sName);
            }
            const tenantBranches: any[] = Array.isArray(store?.settings?.branches) ? store.settings.branches : [];
            for (const b of tenantBranches) {
              const bid = String(b?.id || "").trim();
              if (bid && bid !== "branch_main") {
                realTenantBranchIds.add(bid);
              }
            }
            const usersList: any[] = Array.isArray(store.users) ? store.users : [];
            for (const u of usersList) {
              if (!u || typeof u !== "object") continue;
              const roleUpper = String(u.role || "").toUpperCase();
              const uname = String(u.username || "").toLowerCase().trim();
              if (roleUpper === "VENDOR" || uname === "vendor") continue;
              const uid = String(u.id || "").trim();
              if (uid && !SYSTEM_RESERVED_IDS.has(uid)) {
                realTenantUserIds.add(uid);
              }
              const uBiz = String(u.businessName || store?.settings?.storeName || "").trim().toLowerCase();
              if (uname && uBiz && uBiz !== "nexus pos") {
                realTenantUserKeys.add(`${uname}::${uBiz}`);
              }
            }
          } catch {}
        }

        if (realTenantUserIds.size === 0 && realTenantUserKeys.size === 0 && realTenantBranchIds.size === 0) return;

        const defaultPartitions = allPartitions.filter((p) => p.tenantId === DEFAULT_TENANT_ID);
        for (const defPart of defaultPartitions) {
          try {
            const defStore = await loadAuthoritativePartitionStoreForWrite(defPart.businessType, DEFAULT_TENANT_ID);
            if (!defStore || typeof defStore !== "object") continue;
            const defUsers: any[] = Array.isArray(defStore.users) ? defStore.users : [];
            const defBranches: any[] = Array.isArray(defStore?.settings?.branches) ? defStore.settings.branches : [];
            const defStoreName = String(defStore?.settings?.storeName || "").trim().toLowerCase();

            const removedIds: string[] = [];
            const cleanedUsers = defUsers.filter((u: any) => {
              if (!u || typeof u !== "object") return false;
              const roleUpper = String(u.role || "").toUpperCase();
              const uname = String(u.username || "").toLowerCase().trim();
              if (roleUpper === "VENDOR" || uname === "vendor") return true;
              const isMasterAdmin =
                roleUpper === "ADMIN" &&
                uname === "admin" &&
                !u.businessName &&
                !u.userSubscription;
              if (isMasterAdmin) return true;

              const uid = String(u.id || "").trim();
              const explicitTenant = typeof u.tenantId === "string" ? u.tenantId.trim() : "";
              const uBiz = String(u.businessName || defStore?.settings?.storeName || "").trim().toLowerCase();

              const hasForeignTenantId = Boolean(explicitTenant && explicitTenant !== DEFAULT_TENANT_ID);
              const matchesRealTenantId = Boolean(uid && realTenantUserIds.has(uid));
              const matchesRealTenantSignature = Boolean(uname && uBiz && realTenantUserKeys.has(`${uname}::${uBiz}`));

              if (hasForeignTenantId || matchesRealTenantId || matchesRealTenantSignature) {
                if (uid) removedIds.push(uid);
                return false;
              }
              return true;
            });

            let removedBranchCount = 0;
            const cleanedBranches = defBranches.filter((b: any) => {
              if (!b || typeof b !== "object" || !b.id) return false;
              const bid = String(b.id).trim();
              const explicitBranchTenant = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
              const hasForeignBranchTenant = Boolean(explicitBranchTenant && explicitBranchTenant !== DEFAULT_TENANT_ID);
              const matchesRealTenantBranch = Boolean(bid !== "branch_main" && realTenantBranchIds.has(bid));
              if (hasForeignBranchTenant || matchesRealTenantBranch) {
                removedBranchCount++;
                return false;
              }
              return true;
            });

            const storeNameLeaked = Boolean(
              removedIds.length > 0 &&
              defStoreName &&
              realTenantStoreNames.has(defStoreName)
            );

            if (removedIds.length === 0 && removedBranchCount === 0 && !storeNameLeaked) continue;

            const nextDefBranches = removedBranchCount > 0 ? cleanedBranches : defBranches;
            const curActiveBranchId = String(defStore?.settings?.activeBranchId || "").trim();
            const nextDefActiveBranchId =
              nextDefBranches.length > 0 && !nextDefBranches.some((b: any) => b?.id === curActiveBranchId)
                ? nextDefBranches[0].id
                : curActiveBranchId;

            const updatedDefStore = {
              ...defStore,
              users: cleanedUsers,
              settings: {
                ...(defStore.settings || {}),
                tenantId: DEFAULT_TENANT_ID,
                ...(removedBranchCount > 0 ? { branches: nextDefBranches, activeBranchId: nextDefActiveBranchId } : {}),
                ...(storeNameLeaked ? { storeName: "Nexus POS" } : {}),
              },
            };

            const sanitized = sanitizeServerStore(updatedDefStore, defPart.businessType, DEFAULT_TENANT_ID);
            storeCache.set(`store:${DEFAULT_TENANT_ID}:${defPart.businessType}`, sanitized, 30000);
            await Promise.all([
              writePartitionFileAtomic(defPart.businessType, DEFAULT_TENANT_ID, sanitized),
              isMySQLConnected() ? saveStoreSnapshotToMySQL(sanitized, defPart.businessType, DEFAULT_TENANT_ID).catch(() => false) : Promise.resolve(false),
            ]);

            if (isMySQLConnected() && removedIds.length > 0) {
              try {
                const pool = await getMySQLPool();
                if (pool) {
                  for (const rid of removedIds) {
                    await pool.query(
                      `DELETE FROM nexus_users WHERE tenant_id = ? AND business_type = ? AND id = ?`,
                      [DEFAULT_TENANT_ID, defPart.businessType, rid]
                    );
                  }
                }
              } catch {}
            }

            console.log(
              `[TenantIsolation] Cleaned ${removedIds.length} leaked user(s) and ${removedBranchCount} leaked branch(es) from default/${defPart.businessType}.`
            );
          } catch {}
        }

        // Also repair any non-default tenant's legacy branch_main that accidentally inherited another tenant's or default placeholder info
        const normVal = (v: any) => String(v || "").trim().toLowerCase();
        const placeholderPhones = new Set(["+255 754 000 000", "0754000000", "255754000000"]);
        const placeholderEmails = new Set(["hq@nexuspos.co.tz", "contact@nexuspos.com"]);
        const placeholderAddrs = new Set(["kariakoo, dar es salaam", "dar es salaam, tanzania", "tanzania"]);
        const placeholderManagers = new Set(["meneja mkuu"]);

        const branchProfileOwners = new Map<string, { addresses: Set<string>; phones: Set<string>; emails: Set<string>; managers: Set<string> }>();
        const tenantStoresMeta: Array<{ part: TenantPartitionEntry; store: any }> = [];
        for (const part of allPartitions) {
          try {
            const store = await loadCachedPartitionStore(part.businessType, part.tenantId);
            if (!store || typeof store !== "object") continue;
            tenantStoresMeta.push({ part, store });
            const st = store.settings && typeof store.settings === "object" ? store.settings : {};
            const ownerAdmin = Array.isArray(store.users)
              ? store.users.find((u: any) => u && String(u.role || "").toUpperCase() === "ADMIN" && String(u.username || "").toLowerCase() !== "vendor")
              : null;
            const entry = branchProfileOwners.get(part.tenantId) || {
              addresses: new Set<string>(),
              phones: new Set<string>(),
              emails: new Set<string>(),
              managers: new Set<string>(),
            };
            const ownAddr = normVal(st.storeAddress || ownerAdmin?.address);
            const ownPhone = normVal(st.storePhone || ownerAdmin?.phone);
            const ownEmail = normVal(st.storeEmail || ownerAdmin?.email);
            const ownMgr = normVal(ownerAdmin?.name || ownerAdmin?.username);
            if (ownAddr) entry.addresses.add(ownAddr);
            if (ownPhone) entry.phones.add(ownPhone);
            if (ownEmail) entry.emails.add(ownEmail);
            if (ownMgr) entry.managers.add(ownMgr);
            branchProfileOwners.set(part.tenantId, entry);
          } catch {}
        }

        const isForeignField = (val: string, myTenantId: string, kind: "addresses" | "phones" | "emails" | "managers") => {
          if (!val) return false;
          for (const [otherTenant, sets] of branchProfileOwners.entries()) {
            if (otherTenant === myTenantId) continue;
            if (sets[kind].has(val)) return true;
          }
          return false;
        };

        for (const { part, store } of tenantStoresMeta) {
          if (part.tenantId === DEFAULT_TENANT_ID) continue;
          const st = store.settings && typeof store.settings === "object" ? store.settings : {};
          const rawBranches: any[] = Array.isArray(st.branches) ? st.branches : [];
          if (rawBranches.length === 0) continue;
          const ownerAdmin = Array.isArray(store.users)
            ? store.users.find((u: any) => u && String(u.role || "").toUpperCase() === "ADMIN" && String(u.username || "").toLowerCase() !== "vendor")
            : null;
          const ownStoreName = String(st.storeName || ownerAdmin?.businessName || "").trim();
          const ownPhone = String(st.storePhone || ownerAdmin?.phone || "").trim();
          const ownEmail = String(st.storeEmail || ownerAdmin?.email || "").trim();
          const ownAddr = String(st.storeAddress || ownerAdmin?.address || "").trim();
          const ownMgr = String(ownerAdmin?.name || ownerAdmin?.username || "").trim();

          let changed = false;
          const repairedBranchesRaw = rawBranches.map((b: any) => {
            if (!b || typeof b !== "object" || !b.isMain || b.id !== "branch_main") return b;
            let nextB = { ...b, tenantId: part.tenantId };
            const curAddr = normVal(b.address);
            const curPhone = normVal(b.phone);
            const curEmail = normVal(b.email);
            const curMgr = normVal(b.managerName);

            if (ownAddr && curAddr !== normVal(ownAddr) && (placeholderAddrs.has(curAddr) || isForeignField(curAddr, part.tenantId, "addresses"))) {
              nextB.address = ownAddr;
              changed = true;
            }
            if (ownPhone && curPhone !== normVal(ownPhone) && (placeholderPhones.has(curPhone) || isForeignField(curPhone, part.tenantId, "phones"))) {
              nextB.phone = ownPhone;
              changed = true;
            }
            if (ownEmail && curEmail !== normVal(ownEmail) && (placeholderEmails.has(curEmail) || isForeignField(curEmail, part.tenantId, "emails"))) {
              nextB.email = ownEmail;
              changed = true;
            }
            if (ownMgr && curMgr !== normVal(ownMgr) && (placeholderManagers.has(curMgr) || isForeignField(curMgr, part.tenantId, "managers"))) {
              nextB.managerName = ownMgr;
              changed = true;
            }
            if (ownStoreName && (!b.name || b.name === "Tawi Kuu (Headquarters)" || b.name === "Main Branch")) {
              nextB.name = `${ownStoreName} (Tawi Kuu)`;
              changed = true;
            }
            return nextB;
          });

          const recovery = recoverBranchesFromStoreData(
            repairedBranchesRaw,
            store,
            part.tenantId,
            ownerAdmin,
            st
          );
          if (recovery.repaired) {
            changed = true;
          }

          let nextLogs = store.logs;
          const survivingMain = recovery.branches.find((b: any) => b?.isMain) || recovery.branches[0];
          const hasLegacyMainBranch = recovery.branches.some((b: any) => b?.id === "branch_main");
          if (!hasLegacyMainBranch && survivingMain && Array.isArray(store.logs)) {
            let logsChanged = false;
            nextLogs = store.logs.map((entry: any) => {
              if (entry && entry.branchId === "branch_main") {
                logsChanged = true;
                return { ...entry, branchId: survivingMain.id, branchName: survivingMain.name };
              }
              return entry;
            });
            if (logsChanged) {
              changed = true;
            }
          }

          if (changed) {
            const nextActiveBranchId = recovery.branches.some((b: any) => b?.id === st.activeBranchId)
              ? st.activeBranchId
              : (survivingMain?.id || st.activeBranchId);
            const updatedStore = {
              ...store,
              ...(nextLogs !== undefined ? { logs: nextLogs } : {}),
              settings: {
                ...st,
                tenantId: part.tenantId,
                branches: recovery.branches,
                ...(nextActiveBranchId ? { activeBranchId: nextActiveBranchId } : {}),
              },
            };
            const sanitizedTenant = sanitizeServerStore(updatedStore, part.businessType, part.tenantId);
            storeCache.set(`store:${part.tenantId}:${part.businessType}`, sanitizedTenant, 30000);
            await Promise.all([
              writePartitionFileAtomic(part.businessType, part.tenantId, sanitizedTenant),
              isMySQLConnected() ? saveStoreSnapshotToMySQL(sanitizedTenant, part.businessType, part.tenantId).catch(() => false) : Promise.resolve(false),
            ]);
            console.log(`[TenantIsolation] Repaired/recovered branches for ${part.tenantId}/${part.businessType}.`);
          }
        }
      } finally {
        cleanupLeakedDefaultPromise = null;
      }
    })();
    return cleanupLeakedDefaultPromise;
  }

  function createUniqueTenantId(prefix = "ten"): string {
    return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  }

  interface SseClientEntry {
    res: express.Response;
    tenantId: string | null;
    isVendor: boolean;
  }

  let clients: SseClientEntry[] = [];

  function broadcastUpdate(payload: Record<string, any>) {
    const message = `data: ${JSON.stringify(payload)}\n\n`;
    const eventType = String(payload.type || "");
    const targetTenant = typeof payload.tenantId === "string" && payload.tenantId.trim() ? payload.tenantId.trim() : null;
    const isStrictlyPrivateSaleEvent = eventType === "sale_created";
    const deadClients: SseClientEntry[] = [];
    for (const client of clients) {
      if (isStrictlyPrivateSaleEvent) {
        if (!targetTenant || !client.tenantId || client.tenantId !== targetTenant) {
          continue;
        }
      } else if (eventType === "store_updated" && targetTenant) {
        if (client.tenantId && !client.isVendor && client.tenantId !== targetTenant) {
          continue;
        }
      }
      try {
        client.res.write(message);
      } catch {
        deadClients.push(client);
      }
    }
    if (deadClients.length > 0) {
      clients = clients.filter((c) => !deadClients.includes(c));
    }
  }

  function detectAndBroadcastNewSales(params: {
    prevSales: any;
    nextSales: any;
    tenantId: string;
    businessType: string;
    currency?: string;
    sourceClientId?: string;
  }) {
    const nextList = Array.isArray(params.nextSales) ? params.nextSales : [];
    if (nextList.length === 0) return;
    const prevList = Array.isArray(params.prevSales) ? params.prevSales : [];
    const prevStatusById = new Map<string, string>();
    for (const ps of prevList) {
      if (ps && typeof ps === "object" && ps.id !== undefined && ps.id !== null) {
        prevStatusById.set(String(ps.id), String(ps.status || "COMPLETED").toUpperCase());
      }
    }

    const newlyCompleted: any[] = [];
    for (const s of nextList) {
      if (!s || typeof s !== "object" || !s.id) continue;
      const id = String(s.id);
      const status = String(s.status || "COMPLETED").toUpperCase();
      if (status === "PENDING") continue;
      const prevStatus = prevStatusById.get(id);
      if (prevStatus === undefined || prevStatus === "PENDING") {
        newlyCompleted.push(s);
      }
    }

    // Cap burst broadcasts during huge initial imports so we never spam a phone/desktop
    const toEmit = newlyCompleted.slice(0, 5);
    for (const s of toEmit) {
      const saleSummary = {
        id: String(s.id),
        totalAmount: Number(s.totalAmount || 0),
        currency: params.currency || "TZS",
        paymentMethod: String(s.paymentMethod || ""),
        status: String(s.status || "COMPLETED"),
        branchId: String(s.branchId || ""),
        branchName: String(s.branchName || ""),
        cashierName: String(s.cashierName || ""),
        itemCount: Array.isArray(s.items) ? s.items.length : 0,
        date: s.date || new Date().toISOString(),
      };

      broadcastUpdate({
        type: "sale_created",
        tenantId: params.tenantId,
        businessType: params.businessType,
        sourceClientId: params.sourceClientId,
        sale: saleSummary,
      });

      const formattedAmount = `${saleSummary.currency} ${Math.round(saleSummary.totalAmount).toLocaleString()}`;
      const details: string[] = [];
      if (saleSummary.branchName) details.push(saleSummary.branchName);
      if (saleSummary.cashierName) details.push(saleSummary.cashierName);
      if (saleSummary.paymentMethod) details.push(saleSummary.paymentMethod);
      if (saleSummary.itemCount > 0) details.push(`Bidhaa ${saleSummary.itemCount}`);

      void sendWebPushToTenant(params.tenantId, {
        title: `Mauzo Mapya! — ${formattedAmount}`,
        body: details.length > 0 ? details.join(" • ") : "Muamala mpya umekamilika.",
        icon: "/pwa-192x192.png",
        badge: "/pwa-192x192.png",
        tag: `nexus-sale-${saleSummary.id}`,
        url: "/",
        sale: saleSummary,
      });
    }
  }

  // ==========================================
  // Web Push (VAPID) Multi-Device Sale Alerts
  // ==========================================
  interface StoredPushSubscription {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
    userId: string;
    username: string;
    role: string;
    tenantId: string;
    deviceLabel: string;
    language: string;
    updatedAt: string;
  }

  const MAX_PUSH_DEVICES_PER_TENANT = 50;

  function resolveVapidConfig(): { publicKey: string; privateKey: string; subject: string } {
    const subject = String(process.env.VAPID_SUBJECT || "mailto:support@nexuspos.co.tz").trim();
    const envPub = String(process.env.VAPID_PUBLIC_KEY || "").trim();
    const envPriv = String(process.env.VAPID_PRIVATE_KEY || "").trim();
    if (envPub && envPriv) {
      return { publicKey: envPub, privateKey: envPriv, subject };
    }

    const vapidFile = path.join(process.cwd(), ".vapid_keys.json");
    try {
      if (fs.existsSync(vapidFile)) {
        const parsed = JSON.parse(fs.readFileSync(vapidFile, "utf-8"));
        if (parsed?.publicKey && parsed?.privateKey) {
          return {
            publicKey: String(parsed.publicKey),
            privateKey: String(parsed.privateKey),
            subject: String(parsed.subject || subject),
          };
        }
      }
      const generated = webpush.generateVAPIDKeys();
      fs.writeFileSync(
        vapidFile,
        JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey, subject }, null, 2),
        { mode: 0o600 }
      );
      return { publicKey: generated.publicKey, privateKey: generated.privateKey, subject };
    } catch {
      const ephemeral = webpush.generateVAPIDKeys();
      return { publicKey: ephemeral.publicKey, privateKey: ephemeral.privateKey, subject };
    }
  }

  const VAPID_CONFIG = resolveVapidConfig();
  let webPushReady = false;
  try {
    webpush.setVapidDetails(VAPID_CONFIG.subject, VAPID_CONFIG.publicKey, VAPID_CONFIG.privateKey);
    webPushReady = true;
  } catch (err: any) {
    console.warn("[WebPush] VAPID initialization failed:", err?.message || err);
  }

  function isValidPushEndpoint(endpoint: string): boolean {
    try {
      const parsed = new URL(endpoint);
      if (parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      if (!host || host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local")) {
        return false;
      }
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function getPushSubsFilePath(tenantId: string): string {
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    if (safeTenant === DEFAULT_TENANT_ID) {
      return path.join(process.cwd(), "push_subscriptions.json");
    }
    return resolveConfinedFilePath(resolveConfinedTenantDir(safeTenant), "push_subscriptions.json");
  }

  async function loadTenantPushSubscriptions(tenantId: string): Promise<StoredPushSubscription[]> {
    const filePath = getPushSubsFilePath(tenantId);
    try {
      if (!fs.existsSync(filePath)) return [];
      const raw = await fs.promises.readFile(filePath, "utf-8");
      if (!raw.trim()) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  async function saveTenantPushSubscriptions(tenantId: string, subs: StoredPushSubscription[]): Promise<void> {
    const filePath = getPushSubsFilePath(tenantId);
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
    await writeJsonAtomic(filePath, subs.slice(0, MAX_PUSH_DEVICES_PER_TENANT));
  }

  async function sendWebPushToTenant(
    tenantId: string,
    payload: {
      title: string;
      body: string;
      icon?: string;
      badge?: string;
      tag?: string;
      url?: string;
      sale?: Record<string, any>;
    }
  ): Promise<{ sent: number; removed: number; total: number }> {
    if (!webPushReady) return { sent: 0, removed: 0, total: 0 };
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    const subs = await loadTenantPushSubscriptions(safeTenant);
    if (subs.length === 0) return { sent: 0, removed: 0, total: 0 };

    const serialized = JSON.stringify(payload);
    const deadEndpoints = new Set<string>();
    let sent = 0;

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            serialized,
            { TTL: 3600, urgency: "high" }
          );
          sent += 1;
        } catch (err: any) {
          const status = Number(err?.statusCode || 0);
          if (status === 404 || status === 410) {
            deadEndpoints.add(sub.endpoint);
          }
        }
      })
    );

    if (deadEndpoints.size > 0) {
      const remaining = subs.filter((s) => !deadEndpoints.has(s.endpoint));
      await saveTenantPushSubscriptions(safeTenant, remaining).catch(() => {});
    }

    return { sent, removed: deadEndpoints.size, total: subs.length - deadEndpoints.size };
  }

  app.get("/api/push/public-key", (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.json({
      enabled: webPushReady,
      publicKey: VAPID_CONFIG.publicKey,
    });
  });

  app.get("/api/push/status", async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID);
    const subs = await loadTenantPushSubscriptions(tenantId);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.json({
      enabled: webPushReady,
      deviceCount: subs.length,
      devices: subs.map((s) => ({
        id: crypto.createHash("sha256").update(s.endpoint).digest("hex").slice(0, 12),
        deviceLabel: s.deviceLabel || "Device",
        username: s.username,
        role: s.role,
        updatedAt: s.updatedAt,
      })),
    });
  });

  app.post("/api/push/subscribe", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID);

    const sub = req.body?.subscription;
    const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint.trim() : "";
    const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh.trim() : "";
    const auth = typeof sub?.keys?.auth === "string" ? sub.keys.auth.trim() : "";
    if (!endpoint || !p256dh || !auth || !isValidPushEndpoint(endpoint)) {
      return res.status(400).json({ error: "Invalid push subscription payload." });
    }

    const deviceLabel = String(req.body?.deviceLabel || "Device").trim().slice(0, 60);
    const language = req.body?.language === "en" ? "en" : "sw";

    const existing = await loadTenantPushSubscriptions(tenantId);
    const nowIso = new Date().toISOString();
    const record: StoredPushSubscription = {
      endpoint,
      keys: { p256dh, auth },
      userId: String(authUser.userId || ""),
      username: String(authUser.username || ""),
      role: String(authUser.role || "USER"),
      tenantId,
      deviceLabel,
      language,
      updatedAt: nowIso,
    };

    const next = [record, ...existing.filter((s) => s.endpoint !== endpoint)].slice(0, MAX_PUSH_DEVICES_PER_TENANT);
    await saveTenantPushSubscriptions(tenantId, next);

    res.setHeader("Content-Type", "application/json");
    res.json({ success: true, deviceCount: next.length });
  });

  app.post("/api/push/unsubscribe", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID);
    const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
    if (!endpoint) {
      return res.status(400).json({ error: "Missing subscription endpoint." });
    }
    const existing = await loadTenantPushSubscriptions(tenantId);
    const next = existing.filter((s) => s.endpoint !== endpoint);
    if (next.length !== existing.length) {
      await saveTenantPushSubscriptions(tenantId, next);
    }
    res.setHeader("Content-Type", "application/json");
    res.json({ success: true, deviceCount: next.length });
  });

  app.post("/api/push/test", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID);
    const sw = req.body?.language !== "en";
    const storeName = String(req.body?.storeName || "Nexus POS").trim().slice(0, 60);
    const testSale = {
      id: `test_${Date.now()}`,
      totalAmount: 45000,
      currency: "TZS",
      paymentMethod: "CASH",
      status: "COMPLETED",
      branchName: storeName,
      cashierName: authUser.username || "Admin",
      itemCount: 3,
      date: new Date().toISOString(),
      isTest: true,
    };

    const result = await sendWebPushToTenant(tenantId, {
      title: sw ? "Jaribio la Mauzo — TZS 45,000" : "Test Sale Alert — TZS 45,000",
      body: `${storeName} • ${testSale.cashierName} • CASH`,
      icon: "/pwa-192x192.png",
      badge: "/pwa-192x192.png",
      tag: `nexus-sale-${testSale.id}`,
      url: "/",
      sale: testSale,
    });

    broadcastUpdate({
      type: "sale_created",
      tenantId,
      sale: testSale,
    });

    res.setHeader("Content-Type", "application/json");
    res.json({
      success: true,
      sent: result.sent,
      removed: result.removed,
      deviceCount: result.total,
    });
  });

  // Health & performance telemetry endpoint
  app.get("/api/health", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.json({
      status: "ok",
      environment: process.env.NODE_ENV || "development",
      uptimeSeconds: Math.floor(process.uptime()),
      mysqlConnected: isMySQLConnected(),
      sseClients: clients.length,
      cache: storeCache.stats(),
      queue: backgroundQueue.stats(),
    });
  });

  // ==========================================
  // MySQL XAMPP Database Management Endpoints
  // ==========================================

  // Get MySQL Database Connection Status (cached 15s per tenant to prevent cross-tenant leakage & COUNT(*) storms)
  app.get("/api/database/status", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bTypeParam = req.query.bType ? validateBusinessType(req.query.bType, "RETAIL") : undefined;
      const cacheKey = `status:${tenantId}:${bTypeParam || "ALL"}`;
      const bypassCache = req.query.fresh === "true";
      if (!bypassCache) {
        const cached = dbStatusCache.get(cacheKey);
        if (cached) {
          res.setHeader("ETag", cached.etag);
          res.setHeader("Cache-Control", "private, max-age=10");
          if (req.headers["if-none-match"] === cached.etag) {
            return res.status(304).end();
          }
          return res.json(cached.value);
        }
      }

      const status = await getMySQLStatus(tenantId, bTypeParam);
      const entry = dbStatusCache.set(cacheKey, status, 15000);
      res.setHeader("ETag", entry.etag);
      res.setHeader("Cache-Control", "private, max-age=10");
      res.json(status);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to fetch database status" });
    }
  });

  // Test MySQL Connection with custom or default credentials (Vendor only)
  app.post("/api/database/test", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const config = req.body;
      const result = await testMySQLConnection(config);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || "Failed to test MySQL connection" });
    }
  });

  // Update MySQL Configuration (Vendor only — protects shared server DB settings)
  app.post("/api/database/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const config = req.body;
      if (!config || typeof config !== "object") {
        return res.status(400).json({ error: "Invalid database configuration" });
      }
      const updatedStatus = await updateMySQLConfig(config);
      dbStatusCache.clear();
      res.json(updatedStatus);
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to update database configuration" });
    }
  });

  // Export full SQL Schema and Data strictly for authorized tenant + businessType
  app.get("/api/database/export-sql", async (req, res) => {
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType, 'RETAIL');
      let currentData: any = null;
      currentData = await getStoreFromMySQL(bType, tenantId);
      const partitionFile = getPartitionFilePath(bType, tenantId);
      if (!currentData && fs.existsSync(partitionFile)) {
        const fileContent = await fs.promises.readFile(partitionFile, "utf-8");
        if (fileContent.trim()) {
          currentData = JSON.parse(fileContent);
        }
      }
      const sqlContent = generateSQLDump(currentData, bType, tenantId);
      res.setHeader("Content-Type", "application/sql");
      res.setHeader("Content-Disposition", `attachment; filename="nexus_pos_${tenantId}_${bType.toLowerCase()}_xampp.sql"`);
      res.send(sqlContent);
    } catch (error: any) {
      console.error("Error generating SQL dump:", error);
      res.status(500).send(`-- Error generating SQL: ${error.message}`);
    }
  });

  // Export full JSON database snapshot strictly for authorized tenant + businessType
  app.get("/api/database/export-json", async (req, res) => {
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType, 'RETAIL');
      let currentData: any = null;
      currentData = await getStoreFromMySQL(bType, tenantId);
      const partitionFile = getPartitionFilePath(bType, tenantId);
      if (!currentData && fs.existsSync(partitionFile)) {
        const fileContent = await fs.promises.readFile(partitionFile, "utf-8");
        if (fileContent.trim()) {
          currentData = JSON.parse(fileContent);
        }
      }
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition", `attachment; filename="nexus_pos_${tenantId}_${bType.toLowerCase()}_backup_${new Date().toISOString().split('T')[0]}.json"`);
      res.send(JSON.stringify(currentData || {}, null, 2));
    } catch (error: any) {
      console.error("Error exporting JSON backup:", error);
      res.status(500).json({ error: error.message || "Failed to export JSON backup" });
    }
  });

  // Shared Safe Importer for single-owner offline XAMPP SQL / JSON backups
  // Strictly isolates data to targetTenantId & preserves online owner login + subscription unless overridden
  async function importOfflineDatabaseForTenant(params: {
    rawStoreData: any;
    targetBType: string;
    targetTenantId: string;
    preserveExistingOwner?: boolean;
    ownerAccountOverride?: {
      id?: string;
      username: string;
      passwordHash: string;
      name: string;
      phone?: string;
      email?: string;
      businessName: string;
      subscription: any;
      license: any;
      permissions: string[];
    };
  }): Promise<{
    store: any;
    summary: { products: number; sales: number; customers: number; expenses: number; categories: number; users: number };
  }> {
    const safeBType = validateBusinessType(params.targetBType, "RETAIL");
    const safeTenant = validateTenantId(params.targetTenantId, DEFAULT_TENANT_ID);

    // Load existing tenant partition (if any) so we can preserve online credentials/subscription cleanly
    let existingStore: any = null;
    const pFile = getPartitionFilePath(safeBType, safeTenant);
    if (fs.existsSync(pFile)) {
      try {
        const raw = await fs.promises.readFile(pFile, "utf-8");
        if (raw.trim()) existingStore = JSON.parse(raw);
      } catch {}
    }

    const sanitized = sanitizeServerStore(params.rawStoreData, safeBType, safeTenant);

    const isTemplateOrVendorUser = (u: any): boolean => {
      if (!u || typeof u !== "object") return true;
      const role = String(u.role || "").toUpperCase();
      const uname = String(u.username || "").toLowerCase().trim();
      if (role === "VENDOR" || uname === "vendor") return true;
      const isUnconfiguredTemplate =
        String(u.id) === "1" && uname === "admin" && !u.businessName && !u.userSubscription;
      return isUnconfiguredTemplate;
    };

    let existingOnlineOwner: any = null;
    if (params.preserveExistingOwner !== false && existingStore && Array.isArray(existingStore.users)) {
      existingOnlineOwner = existingStore.users.find(
        (u: any) => String(u?.role || "").toUpperCase() === "ADMIN" && !isTemplateOrVendorUser(u)
      ) || null;
    }

    const rawImportedUsers: any[] = Array.isArray(sanitized.users) ? sanitized.users : [];
    const cleanedImportedUsers = rawImportedUsers
      .filter((u: any) => {
        if (!u || typeof u !== "object") return false;
        const role = String(u.role || "").toUpperCase();
        const uname = String(u.username || "").toLowerCase().trim();
        if (role === "VENDOR" || uname === "vendor") return false;
        if ((existingOnlineOwner || params.ownerAccountOverride) && isTemplateOrVendorUser(u)) {
          return false;
        }
        return true;
      })
      .map((u: any) => ({
        ...u,
        tenantId: safeTenant,
        allowedBusinessTypes: [safeBType],
      }));

    let finalUsers: any[] = [];
    let finalOwnerSettings: any = {};

    if (params.ownerAccountOverride) {
      const ov = params.ownerAccountOverride;
      const ovUsernameLower = ov.username.toLowerCase().trim();
      const staffWithoutConflict = cleanedImportedUsers.filter(
        (u: any) =>
          String(u.username || "").toLowerCase().trim() !== ovUsernameLower &&
          String(u.role || "").toUpperCase() !== "ADMIN"
      );
      const newOwnerUser = {
        id: ov.id || `usr_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`,
        username: ovUsernameLower,
        name: ov.name || ov.businessName,
        role: "ADMIN",
        phone: ov.phone || "",
        email: ov.email || "",
        emailVerified: true,
        password: ov.passwordHash,
        active: true,
        requiresPasswordChange: false,
        permissions: ov.permissions,
        allowedBusinessTypes: [safeBType],
        businessName: ov.businessName,
        tenantId: safeTenant,
        userSubscription: ov.subscription,
        userLicense: ov.license,
      };
      finalUsers = [newOwnerUser, ...staffWithoutConflict];
      finalOwnerSettings = {
        storeName: ov.businessName,
        ...(ov.phone ? { storePhone: ov.phone } : {}),
        ...(ov.email ? { storeEmail: ov.email } : {}),
        subscription: ov.subscription,
        license: ov.license,
      };
    } else if (existingOnlineOwner) {
      const ownerUsernameLower = String(existingOnlineOwner.username || "").toLowerCase().trim();
      const mergedStaff = cleanedImportedUsers.filter(
        (u: any) =>
          String(u.id || "") !== String(existingOnlineOwner.id || "") &&
          String(u.username || "").toLowerCase().trim() !== ownerUsernameLower
      );
      const preservedOwner = {
        ...existingOnlineOwner,
        tenantId: safeTenant,
        allowedBusinessTypes: [safeBType],
      };
      finalUsers = [preservedOwner, ...mergedStaff];
      finalOwnerSettings = {
        ...(existingStore?.settings?.storeName ? { storeName: existingStore.settings.storeName } : {}),
        ...(existingStore?.settings?.storePhone ? { storePhone: existingStore.settings.storePhone } : {}),
        ...(existingStore?.settings?.storeEmail ? { storeEmail: existingStore.settings.storeEmail } : {}),
        ...(existingStore?.settings?.subscription ? { subscription: existingStore.settings.subscription } : {}),
        ...(existingStore?.settings?.license ? { license: existingStore.settings.license } : {}),
      };
    } else {
      finalUsers = cleanedImportedUsers;
    }

    const stampArr = (arr: any[]) =>
      (Array.isArray(arr) ? arr : []).map((item: any) =>
        item && typeof item === "object"
          ? { ...item, tenantId: safeTenant, businessType: safeBType }
          : item
      );

    const finalStore = {
      ...sanitized,
      users: finalUsers,
      products: stampArr(sanitized.products),
      categories: stampArr(sanitized.categories),
      units: Array.isArray(sanitized.units)
        ? sanitized.units.map((u: any) => (u && typeof u === "object" ? { ...u, tenantId: safeTenant } : u))
        : [],
      sales: stampArr(sanitized.sales),
      customers: stampArr(sanitized.customers),
      expenses: stampArr(sanitized.expenses),
      settings: {
        ...(sanitized.settings || {}),
        ...finalOwnerSettings,
        businessType: safeBType,
        tenantId: safeTenant,
      },
    };

    await writePartitionFileAtomic(safeBType, safeTenant, finalStore);
    if (isMySQLConnected()) {
      await saveStoreToMySQL(finalStore, safeBType, { syncRelational: true, tenantId: safeTenant }).catch((e) => {
        console.warn("[Import DB] MySQL sync warning:", e?.message);
      });
    }

    storeCache.invalidate(`store:${safeTenant}:${safeBType}`);
    dbStatusCache.clear();
    broadcastUpdate({
      type: "store_updated",
      subType: "database_imported",
      tenantId: safeTenant,
      businessType: safeBType,
    });

    return {
      store: finalStore,
      summary: {
        products: finalStore.products.length,
        sales: finalStore.sales.length,
        customers: finalStore.customers.length,
        expenses: finalStore.expenses.length,
        categories: finalStore.categories.length,
        users: finalStore.users.length,
      },
    };
  }

  // Safely Import XAMPP SQL Script (.sql file) strictly for the authorized owner's tenant & businessType
  app.post("/api/database/import-sql", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const { sql, businessType, preserveExistingOwner } = req.body || {};
      const bType = validateBusinessType(businessType || req.query.bType, 'RETAIL');
      if (!sql || typeof sql !== "string" || !sql.trim()) {
        return res.status(400).json({ success: false, message: "No SQL content provided" });
      }

      const parsed = parseNexusSQLDumpToStore(sql, bType);
      if (!parsed.store) {
        return res.status(400).json({
          success: false,
          message: "Faili la .sql halina data ya Nexus POS (hakikisha ni backup ya Nexus POS au phpMyAdmin yenye jedwali za nexus_*)."
        });
      }

      const imported = await importOfflineDatabaseForTenant({
        rawStoreData: parsed.store,
        targetBType: bType,
        targetTenantId: tenantId,
        preserveExistingOwner: preserveExistingOwner !== false,
      });

      res.json({
        success: true,
        tenantId,
        businessType: bType,
        executedCount: parsed.statementCount || 1,
        summary: imported.summary,
        message: `Data ya mmiliki (${tenantId} - ${bType}) imeingizwa salama bila kugusa akaunti za wamiliki wengine!`,
        data: imported.store,
      });
    } catch (error: any) {
      console.error("Error importing SQL script:", error);
      res.status(500).json({ success: false, message: error.message || "Server error importing SQL" });
    }
  });

  // Restore complete JSON database snapshot strictly for the authorized tenant + businessType
  app.post("/api/database/restore-json", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const data = req.body;
      const bType = validateBusinessType(req.query.bType || req.body?.settings?.businessType, 'RETAIL');
      if (!data || typeof data !== "object") {
        return res.status(400).json({ success: false, message: "Invalid JSON backup data" });
      }

      const imported = await importOfflineDatabaseForTenant({
        rawStoreData: data,
        targetBType: bType,
        targetTenantId: tenantId,
        preserveExistingOwner: req.query.preserveOwner !== "false",
      });

      res.json({
        success: true,
        tenantId,
        businessType: bType,
        summary: imported.summary,
        mysql: isMySQLConnected(),
        message: "Nakala ya JSON imerejeshwa salama kwa akaunti hii pekee bila kugusa wamiliki wengine!"
      });
    } catch (error: any) {
      console.error("Error restoring JSON database:", error);
      res.status(500).json({ success: false, message: error.message || "Failed to restore database" });
    }
  });

  // Force sync from tenant state to MySQL
  app.post("/api/database/sync", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
    if (!tenantId) return;
    const bType = validateBusinessType(req.query.bType || req.body?.settings?.businessType, 'RETAIL');
    try {
      let dataToSync = req.body && typeof req.body === "object" && Object.keys(req.body).length > 1 ? req.body : null;
      if (!dataToSync) {
        const fileToRead = getPartitionFilePath(bType, tenantId);
        if (fs.existsSync(fileToRead)) {
          const fileContent = await fs.promises.readFile(fileToRead, "utf-8");
          if (fileContent.trim()) {
            dataToSync = JSON.parse(fileContent);
          }
        }
      }

      if (!dataToSync || typeof dataToSync !== "object") {
        return res.status(400).json({ error: "No data available to sync" });
      }

      const saved = await saveStoreToMySQL(dataToSync, bType, { syncRelational: true, tenantId });
      dbStatusCache.clear();
      if (saved) {
        res.json({ success: true, tenantId, message: "System data successfully synced to MySQL!" });
      } else {
        res.status(500).json({ success: false, message: "Failed to sync to MySQL. Please verify MySQL connection." });
      }
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  function sanitizeServerStore(data: any, bType: string, tenantId: string = DEFAULT_TENANT_ID): any {
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    if (!data || typeof data !== "object") {
      return {
        products: [],
        categories: [],
        units: [],
        sales: [],
        customers: [],
        expenses: [],
        settings: { businessType: bType, tenantId: safeTenant }
      };
    }

    const products = Array.isArray(data.products)
      ? data.products.filter((p: any) => {
          if (!p) return false;
          if (p.businessType) return p.businessType === bType;
          const id = String(p.id || '');
          const catId = String(p.categoryId || '');
          if (bType === 'CAR_WASH') {
            return id.startsWith('demo-cw-') || catId.startsWith('cat-cw-') || p.isService || (p.washerCommission && p.washerCommission > 0);
          }
          if (bType === 'PHARMACY') return id.startsWith('demo-phar-') || catId.startsWith('cat-phar-') || p.requiresPrescription;
          if (bType === 'RESTAURANT') return id.startsWith('demo-rest-') || catId.startsWith('cat-rest-') || p.diningOption;
          if (bType === 'MICROFINANCE') return id.startsWith('demo-micro-') || catId.startsWith('cat-micro-') || p.isLoan;
          if (bType === 'STATIONERY') return id.startsWith('demo-stat-') || catId.startsWith('cat-stat-');
          if (id.startsWith('demo-cw-') || id.startsWith('demo-phar-') || id.startsWith('demo-rest-') || id.startsWith('demo-micro-') || id.startsWith('demo-stat-')) {
            return false;
          }
          return true;
        }).map((p: any) => ({ ...p, businessType: bType, tenantId: safeTenant }))
      : [];

    const sales = Array.isArray(data.sales)
      ? data.sales.filter((s: any) => {
          if (!s) return false;
          if (s.businessType) return s.businessType === bType;
          if (bType === 'CAR_WASH') {
            return Boolean(s.vehiclePlateNumber || s.washerStaffName || s.washerStaffId || s.bayNumber || s.carWashStatus || s.washStatus);
          }
          if (bType === 'MICROFINANCE') return Boolean(s.isLoan || s.loanPrincipal !== undefined);
          if (bType === 'RESTAURANT') return Boolean(s.diningOption || s.tableNumber);
          if (bType === 'PHARMACY') return Boolean(s.prescriptionChecked || s.prescriptionDoctor);
          if (s.vehiclePlateNumber || s.washerStaffName || s.isLoan || s.diningOption || s.tableNumber || s.prescriptionChecked) {
            return false;
          }
          return true;
        }).map((s: any) => ({ ...s, businessType: bType, tenantId: safeTenant }))
      : [];

    const customers = Array.isArray(data.customers)
      ? data.customers.filter((c: any) => {
          if (!c) return false;
          if (c.customerBusinessType && ['RETAIL','RESTAURANT','PHARMACY','STATIONERY','MICROFINANCE','CAR_WASH'].includes(c.customerBusinessType)) {
            return c.customerBusinessType === bType;
          }
          if (c.businessType && ['RETAIL','RESTAURANT','PHARMACY','STATIONERY','MICROFINANCE','CAR_WASH'].includes(c.businessType)) {
            return c.businessType === bType;
          }
          const isCarWash = Boolean(c.plateNumber || c.vehiclePlateNumber || c.vehicleModel || c.vehicleType);
          const isMicro = Boolean(c.borrowerStatus || c.monthlyIncome !== undefined || c.emergencyContactName || c.emergencyContactPhone);
          if (bType === 'CAR_WASH') return isCarWash;
          if (bType === 'MICROFINANCE') return isMicro;
          if (isCarWash || isMicro) return false;
          return true;
        }).map((c: any) => ({ ...c, businessType: bType, tenantId: safeTenant }))
      : [];

    const categories = Array.isArray(data.categories)
      ? data.categories.filter((cat: any) => {
          if (!cat) return false;
          if (cat.businessType) return cat.businessType === bType;
          const id = String(cat.id || '');
          if (bType === 'CAR_WASH') return id.startsWith('cat-cw-');
          if (bType === 'PHARMACY') return id.startsWith('cat-phar-');
          if (bType === 'RESTAURANT') return id.startsWith('cat-rest-');
          if (bType === 'MICROFINANCE') return id.startsWith('cat-micro-');
          if (bType === 'STATIONERY') return id.startsWith('cat-stat-');
          if (id.startsWith('cat-cw-') || id.startsWith('cat-phar-') || id.startsWith('cat-rest-') || id.startsWith('cat-micro-') || id.startsWith('cat-stat-')) return false;
          return true;
        }).map((cat: any) => ({ ...cat, businessType: bType, tenantId: safeTenant }))
      : [];

    const expenses = Array.isArray(data.expenses)
      ? data.expenses.filter((e: any) => !e.businessType || e.businessType === bType)
          .map((e: any) => ({ ...e, businessType: bType, tenantId: safeTenant }))
      : [];

    const branchTransfers = Array.isArray(data.branchTransfers)
      ? data.branchTransfers.filter((bt: any) => bt && (!bt.businessType || bt.businessType === bType))
          .map((bt: any) => ({ ...bt, businessType: bType, tenantId: safeTenant }))
      : [];

    const existingSettings = data.settings && typeof data.settings === "object" ? data.settings : {};
    const ownerAdmin = Array.isArray(data.users)
      ? data.users.find((u: any) => u && String(u.role || "").toUpperCase() === "ADMIN" && String(u.username || "").toLowerCase() !== "vendor")
      : null;

    const rawBranches = Array.isArray(existingSettings.branches)
      ? existingSettings.branches.filter((b: any) => {
          if (!b || typeof b !== "object" || !b.id) return false;
          const explicitBranchTenant = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
          // Reject any branch explicitly stamped with a foreign tenantId.
          // Keep legacy untagged branches already stored inside this tenant's own isolated partition and stamp them.
          if (explicitBranchTenant && explicitBranchTenant !== safeTenant) {
            return false;
          }
          return true;
        }).map((b: any) => ({ ...b, tenantId: safeTenant }))
      : [];

    const seededBranches = rawBranches.length > 0
      ? rawBranches
      : createDefaultTenantBranches({
          tenantId: safeTenant,
          storeName: existingSettings.storeName || ownerAdmin?.businessName,
          phone: existingSettings.storePhone || ownerAdmin?.phone,
          email: existingSettings.storeEmail || ownerAdmin?.email,
          address: existingSettings.storeAddress || ownerAdmin?.address,
          managerName: ownerAdmin?.name || ownerAdmin?.username,
        });

    const effectiveBranches = recoverBranchesFromStoreData(
      seededBranches,
      data,
      safeTenant,
      ownerAdmin,
      existingSettings
    ).branches;

    const requestedActiveBranchId = String(existingSettings.activeBranchId || "").trim();
    const effectiveActiveBranchId = effectiveBranches.some((b: any) => b.id === requestedActiveBranchId)
      ? requestedActiveBranchId
      : effectiveBranches[0].id;

    return {
      ...data,
      products,
      categories,
      sales,
      customers,
      expenses,
      branchTransfers,
      settings: {
        ...existingSettings,
        businessType: bType,
        tenantId: safeTenant,
        branches: effectiveBranches,
        activeBranchId: effectiveActiveBranchId,
      }
    };
  }

  function getDefaultMainBranchId(tenantId: string): string {
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    return safeTenant === DEFAULT_TENANT_ID ? "branch_main" : `branch_main_${safeTenant}`;
  }

  function recoverBranchesFromStoreData(
    baseBranches: any[],
    storeData: any,
    safeTenant: string,
    ownerAdmin: any,
    existingSettings: any
  ): { branches: any[]; repaired: boolean } {
    const result: any[] = Array.isArray(baseBranches)
      ? baseBranches.filter((b: any) => b && typeof b === "object" && b.id).map((b: any) => ({ ...b, tenantId: safeTenant }))
      : [];
    const seenIds = new Set<string>(result.map((b: any) => String(b.id || "").trim()).filter(Boolean));
    let repaired = false;

    const recordCollections = [
      "products",
      "categories",
      "sales",
      "customers",
      "expenses",
      "returns",
      "suppliers",
      "purchaseOrders",
      "returnPurchaseOrders",
      "stockAdjustments",
      "employees",
      "payrollRecords",
      "attendanceRecords",
      "customerComplaints",
    ];

    const branchMetaMap = new Map<string, { name: string; count: number }>();
    const recordBranchHit = (rawId: any, rawName?: any) => {
      const bid = typeof rawId === "string" ? rawId.trim() : "";
      if (!bid) return;
      const existing = branchMetaMap.get(bid) || { name: "", count: 0 };
      existing.count += 1;
      const cleanName = typeof rawName === "string" ? rawName.trim() : "";
      if (cleanName && !existing.name) {
        existing.name = cleanName;
      }
      branchMetaMap.set(bid, existing);
    };

    if (storeData && typeof storeData === "object") {
      for (const col of recordCollections) {
        const list = storeData[col];
        if (!Array.isArray(list)) continue;
        for (const item of list) {
          if (item && typeof item === "object") {
            recordBranchHit(item.branchId, item.branchName);
          }
        }
      }
      if (Array.isArray(storeData.branchTransfers)) {
        for (const tr of storeData.branchTransfers) {
          if (!tr || typeof tr !== "object") continue;
          recordBranchHit(tr.fromBranchId, tr.fromBranchName);
          recordBranchHit(tr.toBranchId, tr.toBranchName);
        }
      }
      if (Array.isArray(storeData.users)) {
        for (const u of storeData.users) {
          if (!u || typeof u !== "object") continue;
          recordBranchHit(u.branchId, u.branchName);
          if (Array.isArray(u.allowedBranchIds)) {
            for (const abId of u.allowedBranchIds) {
              recordBranchHit(abId);
            }
          }
        }
      }
    }

    const legacyMainStats = branchMetaMap.get("branch_main");
    const newStyleMainId = getDefaultMainBranchId(safeTenant);
    const newStyleMainStats = branchMetaMap.get(newStyleMainId);
    if (
      safeTenant !== DEFAULT_TENANT_ID &&
      legacyMainStats &&
      legacyMainStats.count > 0 &&
      !seenIds.has("branch_main")
    ) {
      const syntheticMainIdx = result.findIndex((b: any) => b.id === newStyleMainId && b.isMain);
      if (syntheticMainIdx >= 0 && (!newStyleMainStats || newStyleMainStats.count === 0)) {
        result[syntheticMainIdx] = {
          ...result[syntheticMainIdx],
          id: "branch_main",
          tenantId: safeTenant,
          ...(legacyMainStats.name && (!result[syntheticMainIdx].name || result[syntheticMainIdx].name === "Tawi Kuu (Headquarters)")
            ? { name: legacyMainStats.name }
            : {}),
        };
        seenIds.delete(newStyleMainId);
        seenIds.add("branch_main");
        repaired = true;
      } else {
        result.unshift({
          id: "branch_main",
          tenantId: safeTenant,
          name:
            legacyMainStats.name ||
            (existingSettings?.storeName || ownerAdmin?.businessName
              ? `${existingSettings.storeName || ownerAdmin.businessName} (Tawi Kuu)`
              : "Tawi Kuu (Headquarters)"),
          code: "BR-01",
          phone: String(existingSettings?.storePhone || ownerAdmin?.phone || ""),
          email: String(existingSettings?.storeEmail || ownerAdmin?.email || ""),
          address: String(existingSettings?.storeAddress || ownerAdmin?.address || ""),
          managerName: String(ownerAdmin?.name || ownerAdmin?.username || "Meneja Mkuu"),
          isMain: result.every((b: any) => !b.isMain),
          status: "ACTIVE",
          createdAt: "2026-01-01T00:00:00.000Z",
        });
        seenIds.add("branch_main");
        repaired = true;
      }
    }

    let nextCodeNum = result.length + 1;
    for (const [bid, meta] of branchMetaMap.entries()) {
      if (seenIds.has(bid)) continue;
      if (meta.count <= 0) continue;
      if (bid === newStyleMainId && seenIds.has("branch_main")) continue;
      const fallbackName =
        meta.name ||
        (bid === "branch_main"
          ? "Tawi Kuu (Headquarters)"
          : `Tawi ${nextCodeNum}`);
      result.push({
        id: bid,
        tenantId: safeTenant,
        name: fallbackName,
        code: `BR-${String(nextCodeNum).padStart(2, "0")}`,
        phone: String(existingSettings?.storePhone || ownerAdmin?.phone || ""),
        email: String(existingSettings?.storeEmail || ownerAdmin?.email || ""),
        address: String(existingSettings?.storeAddress || ownerAdmin?.address || ""),
        managerName: String(ownerAdmin?.name || ownerAdmin?.username || "Meneja Mkuu"),
        isMain: false,
        status: "ACTIVE",
        createdAt: new Date().toISOString(),
      });
      seenIds.add(bid);
      nextCodeNum += 1;
      repaired = true;
    }

    // Remove a duplicate ghost "branch_main" ("Tawi Kuu (Headquarters)" / "Main Branch") on non-default tenants
    // when the tenant already has its own named branch (e.g. branch_main_<tenantId>) and zero operational records use "branch_main".
    let finalResult = result;
    if (safeTenant !== DEFAULT_TENANT_ID && result.length > 1) {
      const legacyIdx = result.findIndex((b: any) => b?.id === "branch_main");
      const hasOtherBranch = result.some((b: any) => b?.id && b.id !== "branch_main");
      if (legacyIdx >= 0 && hasOtherBranch && (!legacyMainStats || legacyMainStats.count === 0)) {
        const legacyName = String(result[legacyIdx]?.name || "").trim();
        const isGenericPlaceholder =
          !legacyName ||
          legacyName === "Tawi Kuu (Headquarters)" ||
          legacyName === "Main Branch (Headquarters)" ||
          legacyName === "Main Branch" ||
          legacyName === "Headquarters";
        if (isGenericPlaceholder) {
          finalResult = result.filter((b: any) => b?.id !== "branch_main");
          if (finalResult.length > 0 && finalResult.every((b: any) => !b.isMain)) {
            const preferredMainIdx = finalResult.findIndex((b: any) => b?.id === newStyleMainId);
            const promoteIdx = preferredMainIdx >= 0 ? preferredMainIdx : 0;
            finalResult[promoteIdx] = { ...finalResult[promoteIdx], isMain: true };
          }
          repaired = true;
        }
      }
    }

    return { branches: finalResult, repaired };
  }

  function createDefaultTenantBranches(opts: {
    tenantId: string;
    storeName?: string;
    phone?: string;
    email?: string;
    address?: string;
    managerName?: string;
    createdAt?: string;
  }) {
    const safeTenant = validateTenantId(opts.tenantId, DEFAULT_TENANT_ID);
    const cleanName = String(opts.storeName || "").trim();
    return [
      {
        id: getDefaultMainBranchId(safeTenant),
        tenantId: safeTenant,
        name: cleanName ? `${cleanName} (Tawi Kuu)` : "Tawi Kuu (Headquarters)",
        code: "BR-01",
        phone: String(opts.phone || ""),
        email: String(opts.email || ""),
        address: String(opts.address || (safeTenant === DEFAULT_TENANT_ID ? "Tanzania" : "")),
        managerName: String(opts.managerName || "Meneja Mkuu"),
        isMain: true,
        status: "ACTIVE",
        createdAt: opts.createdAt || new Date().toISOString(),
      },
    ];
  }

  // Factory reset MySQL database tables & partition file strictly for requested tenant & business type
  app.post("/api/database/reset", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const rawBType = (req.query.bType || req.body?.businessType || req.body?.bType || '').toString().trim();
      const bType = rawBType ? validateBusinessType(rawBType, 'RETAIL') : '';
      if (!bType) {
        if (!requireVendor(req, res)) return;
      }
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: Boolean(bType) });
      if (!tenantId) return;

      const resetOk = await resetMySQLDatabase(bType || undefined, tenantId);

      if (bType) {
        const safeBType = bType;
        const emptyStore = {
          users: [],
          products: [],
          categories: [],
          units: [],
          sales: [],
          customers: [],
          expenses: [],
          settings: { businessType: safeBType, tenantId }
        };
        await writePartitionFileAtomic(safeBType, tenantId, emptyStore).catch(() => {});
        storeCache.invalidate(`store:${tenantId}:${safeBType}`);
      } else {
        for (const t of ALLOWED_BUSINESS_TYPES) {
          const p = getPartitionFilePath(t, tenantId);
          if (fs.existsSync(p)) {
            try { fs.unlinkSync(p); } catch {}
          }
        }
        storeCache.clear();
      }
      dbStatusCache.clear();

      broadcastUpdate({ type: "store_updated", tenantId, businessType: bType });

      res.json({ 
        success: resetOk,
        tenantId,
        businessType: bType || 'ALL',
        message: resetOk 
          ? `Database reset for ${bType || 'all business types'} completed successfully` 
          : "Failed to reset MySQL tables" 
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // ==========================================
  // Scalable Server-Side Paginated Endpoints & Background Jobs
  // ==========================================

  function isUntouchedDefaultBranches(branches: any): boolean {
    if (!Array.isArray(branches) || branches.length === 0) return true;
    if (branches.length !== 1) return false;
    const b = branches[0];
    if (!b || typeof b !== "object") return true;
    const id = String(b.id || "").trim();
    const name = String(b.name || "").trim();
    const code = String(b.code || "").trim();
    const address = String(b.address || "").trim();
    const isDefaultName =
      !name ||
      name === "Tawi Kuu (Headquarters)" ||
      name === "Main Branch" ||
      name === "Headquarters" ||
      name.endsWith(" (Tawi Kuu)");
    const isDefaultAddr =
      !address ||
      address === "Kariakoo, Dar es Salaam" ||
      address === "Dar es Salaam, Tanzania" ||
      address === "Tanzania";
    const isDefaultId = id === "branch_main" || id.startsWith("branch_main_");
    return isDefaultId && isDefaultName && (!code || code === "BR-01") && isDefaultAddr;
  }

  async function collectForeignBranchIds(targetTenant: string): Promise<Set<string>> {
    const foreignIds = new Set<string>();
    const safeTarget = validateTenantId(targetTenant, DEFAULT_TENANT_ID);
    try {
      const allParts = await listAllTenantPartitions();
      for (const part of allParts) {
        if (part.tenantId === safeTarget) continue;
        try {
          const otherStore = await loadCachedPartitionStore(part.businessType, part.tenantId);
          const otherBranches: any[] = Array.isArray(otherStore?.settings?.branches)
            ? otherStore.settings.branches
            : [];
          for (const b of otherBranches) {
            const bid = String(b?.id || "").trim();
            if (bid && bid !== "branch_main") {
              foreignIds.add(bid);
            }
          }
        } catch {}
      }
    } catch {}
    return foreignIds;
  }

  function filterIncomingBranchesForTenant(
    incomingBranches: any,
    targetTenant: string,
    existingBranches: any,
    foreignBranchIds: Set<string>
  ): any[] | undefined {
    if (!Array.isArray(incomingBranches)) return undefined;
    const safeTarget = validateTenantId(targetTenant, DEFAULT_TENANT_ID);
    const existingIds = new Set<string>(
      Array.isArray(existingBranches)
        ? existingBranches
            .filter((b: any) => b && typeof b === "object" && b.id)
            .map((b: any) => String(b.id).trim())
        : []
    );

    const seenIds = new Set<string>();
    const cleaned = incomingBranches
      .filter((b: any) => {
        if (!b || typeof b !== "object" || !b.id) return false;
        const bid = String(b.id).trim();
        if (!bid || seenIds.has(bid)) return false;

        const explicitTenant = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
        // Reject any branch explicitly stamped with another tenantId
        if (explicitTenant && explicitTenant !== safeTarget) return false;

        // Reject any branch ID known to belong to another tenant
        if (bid !== "branch_main" && foreignBranchIds.has(bid) && !existingIds.has(bid)) {
          return false;
        }

        // For untagged branches coming from stale client state, allow only if already owned by this tenant
        // (or legacy branch_main on default tenant).
        if (!explicitTenant && !existingIds.has(bid) && !(safeTarget === DEFAULT_TENANT_ID && bid === "branch_main")) {
          return false;
        }

        seenIds.add(bid);
        return true;
      })
      .map((b: any) => ({ ...b, tenantId: safeTarget }));

    return cleaned.length > 0 ? cleaned : undefined;
  }

  function pickRicherBranches(existingBranches: any, incomingBranches: any, allowExplicitOverwrite: boolean = false): any[] | undefined {
    const hasIncoming = Array.isArray(incomingBranches) && incomingBranches.length > 0;
    const hasExisting = Array.isArray(existingBranches) && existingBranches.length > 0;
    if (allowExplicitOverwrite && hasIncoming) return incomingBranches;
    if (!hasIncoming) return hasExisting ? existingBranches : undefined;
    if (!hasExisting) return incomingBranches;
    if (isUntouchedDefaultBranches(incomingBranches) && !isUntouchedDefaultBranches(existingBranches)) {
      return existingBranches;
    }
    if (existingBranches.length > incomingBranches.length && !allowExplicitOverwrite) {
      const merged = [...existingBranches];
      const existingIds = new Set(existingBranches.map((b: any) => b?.id).filter(Boolean));
      for (const inc of incomingBranches) {
        if (inc?.id && !existingIds.has(inc.id)) {
          merged.push(inc);
        }
      }
      return merged;
    }
    return incomingBranches;
  }

  function isNewerActiveSubscription(candidate: any, baseline: any): boolean {
    if (!candidate || typeof candidate !== "object") return false;
    const candStatus = String(candidate.status || "").toUpperCase();
    const baseStatus = String(baseline?.status || "").toUpperCase();
    const candExp = candidate.expiryDate ? new Date(candidate.expiryDate).getTime() : 0;
    const baseExp = baseline?.expiryDate ? new Date(baseline.expiryDate).getTime() : 0;
    const nowMs = Date.now();
    const candActiveValid = candStatus === "ACTIVE" && !Number.isNaN(candExp) && candExp > nowMs;
    const baseActiveValid = baseStatus === "ACTIVE" && !Number.isNaN(baseExp) && baseExp > nowMs;
    if (candActiveValid && !baseActiveValid) return true;
    if (candActiveValid && baseActiveValid && candExp > baseExp) return true;
    return false;
  }

  function pickAuthoritativeSubscription(existingSub: any, incomingSub: any, allowDowngrade: boolean = false): any {
    if (allowDowngrade) return incomingSub ?? existingSub;
    if (!incomingSub || typeof incomingSub !== "object") return existingSub;
    if (isNewerActiveSubscription(existingSub, incomingSub)) {
      return existingSub;
    }
    return incomingSub;
  }

  function mergeUsersPreservingExisting(
    existingUsers: any,
    incomingUsers: any,
    deletedIds: Set<string>,
    allowSubDowngrade: boolean = false
  ): any[] {
    const prevList = Array.isArray(existingUsers) ? existingUsers.filter((u: any) => u && typeof u === "object") : [];
    const nextList = Array.isArray(incomingUsers) ? incomingUsers.filter((u: any) => u && typeof u === "object") : [];
    if (nextList.length === 0) {
      return prevList.filter((u: any) => !deletedIds.has(String(u.id || "")));
    }

    const existingById = new Map<string, any>();
    const existingByUsername = new Map<string, any>();
    for (const eu of prevList) {
      if (eu.id) existingById.set(String(eu.id), eu);
      if (eu.username) existingByUsername.set(String(eu.username).toLowerCase().trim(), eu);
    }

    const resultById = new Map<string, any>();
    const matchedExistingIds = new Set<string>();

    for (const nu of nextList) {
      const nuId = String(nu.id || "");
      const nuUname = String(nu.username || "").toLowerCase().trim();
      const matched = (nuId && existingById.get(nuId)) || (nuUname && existingByUsername.get(nuUname)) || null;
      const targetId = matched?.id ? String(matched.id) : (nuId || `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      if (matched?.id) matchedExistingIds.add(String(matched.id));

      if (matched) {
        const incomingPass = typeof nu.password === "string" ? nu.password.trim() : "";
        const preservePass =
          !incomingPass ||
          incomingPass === "__OFFLINE_VERIFIED__" ||
          (String(matched.password || "").startsWith("scrypt$") && !incomingPass.startsWith("scrypt$") && incomingPass === matched.password);
        const resolvedSub = pickAuthoritativeSubscription(matched.userSubscription, nu.userSubscription, allowSubDowngrade);
        const keepExistingLic = !allowSubDowngrade && isNewerActiveSubscription(matched.userSubscription, nu.userSubscription) && matched.userLicense;

        resultById.set(targetId, {
          ...matched,
          ...nu,
          id: targetId,
          password: preservePass ? matched.password : nu.password,
          ...(resolvedSub ? { userSubscription: resolvedSub } : {}),
          ...(keepExistingLic ? { userLicense: matched.userLicense } : {}),
        });
      } else {
        resultById.set(targetId, { ...nu, id: targetId });
      }
    }

    // Preserve any existing tenant staff/users omitted by a stale client snapshot unless explicitly deleted
    for (const eu of prevList) {
      const euId = String(eu.id || "");
      const euUname = String(eu.username || "").toLowerCase().trim();
      if (euId && (matchedExistingIds.has(euId) || resultById.has(euId) || deletedIds.has(euId))) continue;
      const unameExists = euUname && Array.from(resultById.values()).some((u: any) => String(u?.username || "").toLowerCase().trim() === euUname);
      if (unameExists) continue;
      resultById.set(euId || `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, eu);
    }

    return Array.from(resultById.values());
  }

  // Loads the richest authoritative store across MySQL + partition JSON file before any write/renewal
  async function loadAuthoritativePartitionStoreForWrite(bType: string, tenantId: string = DEFAULT_TENANT_ID): Promise<any | null> {
    const safeType = validateBusinessType(bType, "RETAIL");
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);

    let mysqlData: any = null;
    if (isMySQLConnected()) {
      try {
        const loaded = await getStoreFromMySQL(safeType, safeTenant);
        if (loaded && typeof loaded === "object" && Object.keys(loaded).length > 0) {
          mysqlData = loaded;
        }
      } catch {}
    }

    let diskData: any = null;
    const pFile = getPartitionFilePath(safeType, safeTenant);
    if (fs.existsSync(pFile)) {
      try {
        const raw = await fs.promises.readFile(pFile, "utf-8");
        if (raw.trim()) {
          diskData = JSON.parse(raw);
        }
      } catch {}
    }

    if (!mysqlData && !diskData) return null;
    if (!mysqlData) return diskData;
    if (!diskData) return mysqlData;

    // Merge both sources so neither stale disk nor stale MySQL ever drops cashiers or edited branches
    const mergedUsers = mergeUsersPreservingExisting(diskData.users, mysqlData.users, new Set<string>(), false);
    const mergedBranches = pickRicherBranches(diskData.settings?.branches, mysqlData.settings?.branches, false);
    const mergedSub = pickAuthoritativeSubscription(diskData.settings?.subscription, mysqlData.settings?.subscription, false);
    const useDiskLic = isNewerActiveSubscription(diskData.settings?.subscription, mysqlData.settings?.subscription) && diskData.settings?.license;

    return {
      ...diskData,
      ...mysqlData,
      users: mergedUsers,
      settings: {
        ...(diskData.settings || {}),
        ...(mysqlData.settings || {}),
        ...(mergedBranches ? { branches: mergedBranches } : {}),
        ...(mergedSub ? { subscription: mergedSub } : {}),
        ...(useDiskLic ? { license: diskData.settings.license } : {}),
        businessType: safeType,
        tenantId: safeTenant,
      },
    };
  }

  async function loadCachedPartitionStore(bType: string, tenantId: string = DEFAULT_TENANT_ID): Promise<any> {
    const safeType = validateBusinessType(bType, 'RETAIL');
    const safeTenant = validateTenantId(tenantId, DEFAULT_TENANT_ID);
    const cacheKey = `store:${safeTenant}:${safeType}`;
    const cached = storeCache.get(cacheKey);
    if (cached) return cached.value;

    const globalSettings = await getGlobalServerSettings();
    const rawData = await loadAuthoritativePartitionStoreForWrite(safeType, safeTenant);

    const sanitized = sanitizeServerStore(rawData, safeType, safeTenant);
    if (globalSettings) {
      // Only merge platform-wide vendor config — NEVER overwrite tenant storeName/subscription/license
      const platformTrialDays = Number(globalSettings.defaultTrialDays || globalSettings.subscriptionPricing?.trialDurationDays || 14);
      sanitized.settings = {
        ...(sanitized.settings || {}),
        defaultTrialDays: platformTrialDays,
        subscriptionPricing: {
          ...(sanitized.settings?.subscriptionPricing || {}),
          ...(globalSettings.subscriptionPricing || {}),
          trialDurationDays: platformTrialDays,
        },
        ...(globalSettings.platformSiteInfo ? { platformSiteInfo: globalSettings.platformSiteInfo } : {}),
        ...(globalSettings.platformAnnouncement ? { platformAnnouncement: globalSettings.platformAnnouncement } : {}),
        ...(globalSettings.daliPayConfig ? { daliPayConfig: sanitizeDaliPayConfigForClient(globalSettings.daliPayConfig) } : {}),
        businessType: safeType,
        tenantId: safeTenant,
      };
    }

    storeCache.set(cacheKey, sanitized, 30000);
    return sanitized;
  }

  // Paginated Sales API (strictly scoped by tenantId + businessType)
  app.get("/api/sales/paginated", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType, "RETAIL");
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const cursor = typeof req.query.cursor === "string" ? req.query.cursor : undefined;
      const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
      const status = typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
      const fromDate = typeof req.query.from === "string" ? req.query.from : undefined;
      const toDate = typeof req.query.to === "string" ? req.query.to : undefined;

      if (isMySQLConnected()) {
        const sqlResult = await queryPaginatedSales({ bType, tenantId, page, limit, cursor, search, status, fromDate, toDate });
        if (sqlResult) {
          res.setHeader("Cache-Control", "private, max-age=5");
          return res.json({ source: "mysql", ...sqlResult });
        }
      }

      const store = await loadCachedPartitionStore(bType, tenantId);
      let list: any[] = Array.isArray(store.sales) ? [...store.sales] : [];
      list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

      if (status && status !== "ALL") list = list.filter((s) => String(s.status || "").toUpperCase() === status);
      if (fromDate) {
        const fromMs = new Date(fromDate).getTime();
        if (!isNaN(fromMs)) list = list.filter((s) => new Date(s.date).getTime() >= fromMs);
      }
      if (toDate) {
        const toMs = new Date(toDate).getTime();
        if (!isNaN(toMs)) list = list.filter((s) => new Date(s.date).getTime() <= toMs);
      }
      if (search) {
        const q = search.toLowerCase();
        list = list.filter((s) =>
          String(s.id || "").toLowerCase().includes(q) ||
          String(s.invoiceNumber || "").toLowerCase().includes(q) ||
          String(s.customerName || "").toLowerCase().includes(q) ||
          String(s.cashierName || "").toLowerCase().includes(q)
        );
      }
      if (cursor) {
        const cursorMs = new Date(cursor).getTime();
        if (!isNaN(cursorMs)) list = list.filter((s) => new Date(s.date).getTime() < cursorMs);
      }

      const total = list.length;
      const start = cursor ? 0 : (page - 1) * limit;
      const items = list.slice(start, start + limit);
      const nextCursor = items.length === limit ? items[items.length - 1].date : null;

      res.setHeader("Cache-Control", "private, max-age=5");
      res.json({
        source: "cache",
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        nextCursor,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to query paginated sales" });
    }
  });

  // Paginated Products API (strictly scoped by tenantId + businessType)
  app.get("/api/products/paginated", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType, "RETAIL");
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const search = typeof req.query.search === "string" ? req.query.search.trim() : undefined;
      const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
      const lowStock = req.query.lowStock === "true";

      if (isMySQLConnected()) {
        const sqlResult = await queryPaginatedProducts({ bType, tenantId, page, limit, search, categoryId, lowStock });
        if (sqlResult) {
          res.setHeader("Cache-Control", "private, max-age=10");
          return res.json({ source: "mysql", ...sqlResult });
        }
      }

      const store = await loadCachedPartitionStore(bType, tenantId);
      let list: any[] = Array.isArray(store.products) ? [...store.products] : [];

      if (categoryId && categoryId !== "all") list = list.filter((p) => p.categoryId === categoryId);
      if (lowStock) list = list.filter((p) => Number(p.stock || 0) <= Number(p.lowStockThreshold || 5));
      if (search) {
        const q = search.toLowerCase();
        list = list.filter((p) =>
          String(p.name || "").toLowerCase().includes(q) ||
          String(p.sku || "").toLowerCase().includes(q) ||
          String(p.barcode || "").toLowerCase().includes(q) ||
          String(p.supplier || "").toLowerCase().includes(q)
        );
      }

      const total = list.length;
      const start = (page - 1) * limit;
      const items = list.slice(start, start + limit);

      res.setHeader("Cache-Control", "private, max-age=10");
      res.json({
        source: "cache",
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to query paginated products" });
    }
  });

  // Paginated Activity Logs API (strictly scoped by tenantId + businessType)
  app.get("/api/logs/paginated", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType, "RETAIL");
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const type = typeof req.query.type === "string" ? req.query.type.toUpperCase() : undefined;

      if (isMySQLConnected()) {
        const sqlResult = await queryPaginatedLogs({ bType, tenantId, page, limit, type });
        if (sqlResult) {
          res.setHeader("Cache-Control", "private, max-age=5");
          return res.json({ source: "mysql", ...sqlResult });
        }
      }

      const store = await loadCachedPartitionStore(bType, tenantId);
      let list: any[] = Array.isArray(store.logs) ? [...store.logs] : [];
      if (type && type !== "ALL") list = list.filter((l) => String(l.type || "").toUpperCase() === type);

      const total = list.length;
      const start = (page - 1) * limit;
      const items = list.slice(start, start + limit);

      res.json({
        source: "cache",
        items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to query paginated logs" });
    }
  });

  // Non-destructive Background Archive Job (strictly scoped by tenantId + businessType)
  app.post("/api/database/archive", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType || req.body?.businessType, "RETAIL");
      const retentionDays = Math.max(30, Math.min(3650, Number(req.body?.retentionDays) || 365));

      const job = backgroundQueue.enqueue({
        name: `archive_${tenantId}_${bType}`,
        dedupeKey: `archive_${tenantId}_${bType}`,
        maxRetries: 1,
        handler: async () => {
          const result = await archiveOldRecords(bType, retentionDays, tenantId);
          storeCache.invalidate(`store:${tenantId}:${bType}`);
          dbStatusCache.clear();
          return result;
        },
      });

      res.status(202).json({
        success: true,
        message: "Archive job queued in background.",
        job,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to queue archive job" });
    }
  });

  // Async Background SQL Export Job (strictly scoped by tenantId + businessType)
  app.post("/api/jobs/sql-export", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const bType = validateBusinessType(req.query.bType || req.body?.businessType, "RETAIL");
      const job = backgroundQueue.enqueue({
        name: `sql_export_${tenantId}_${bType}`,
        dedupeKey: `sql_export_${tenantId}_${bType}`,
        maxRetries: 1,
        handler: async () => {
          const currentData = await loadCachedPartitionStore(bType, tenantId);
          const sqlContent = generateSQLDump(currentData, bType, tenantId);
          const fileName = `nexus_pos_${tenantId}_${bType.toLowerCase()}_export_${Date.now()}.sql`;
          const targetPath = resolveConfinedFilePath(REPORTS_DIR, fileName);
          await fs.promises.writeFile(targetPath, sqlContent, "utf-8");
          return {
            fileName,
            downloadUrl: `/reports/${fileName}`,
            sizeKb: Math.round((Buffer.byteLength(sqlContent, "utf-8") / 1024) * 100) / 100,
          };
        },
      });

      res.status(202).json({
        success: true,
        message: "SQL export queued in background.",
        job,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to queue SQL export" });
    }
  });

  // Background Job Queue Inspection Endpoints (Vendor only)
  app.get("/api/jobs", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    res.json({
      stats: backgroundQueue.stats(),
      jobs: backgroundQueue.listJobs(30),
    });
  });

  app.get("/api/jobs/:id", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireAuth(req, res)) return;
    const job = backgroundQueue.getJob(req.params.id);
    if (!job) return res.status(404).json({ error: "Job not found" });
    return res.json(job);
  });

  // ==========================================
  // Core Store & Settings Endpoints (Strict BusinessType Isolation & Global Settings Synchronization)
  // ==========================================

  const SETTINGS_FILE = path.join(process.cwd(), "nexus_settings.json");

  // Helper to validate & sanitize global vendor marquee announcement
  function sanitizePlatformAnnouncement(raw: any, stampUpdatedAt = false) {
    const allowedThemes = new Set(["INFO", "SUCCESS", "WARNING", "URGENT"]);
    const allowedUnits = new Set(["SECONDS", "MINUTES", "HOURS"]);
    const allowedSpeeds = new Set(["SLOW", "NORMAL", "FAST"]);

    const cleanPlainText = (val: unknown, maxLen: number): string => {
      if (typeof val !== "string") return "";
      return val
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
        .replace(/\r?\n+/g, " • ")
        .replace(/\s{2,}/g, " ")
        .trim()
        .slice(0, maxLen);
    };

    const enabled = Boolean(raw?.enabled);
    const title = cleanPlainText(raw?.title, 80);
    const message = cleanPlainText(raw?.message, 1000);
    const theme = allowedThemes.has(String(raw?.theme || "").toUpperCase())
      ? (String(raw.theme).toUpperCase() as "INFO" | "SUCCESS" | "WARNING" | "URGENT")
      : "INFO";
    const intervalUnit = allowedUnits.has(String(raw?.intervalUnit || "").toUpperCase())
      ? (String(raw.intervalUnit).toUpperCase() as "SECONDS" | "MINUTES" | "HOURS")
      : "MINUTES";
    const rawInterval = Number(raw?.intervalValue);
    const intervalValue = Number.isFinite(rawInterval)
      ? Math.max(0, Math.min(1440, Math.round(rawInterval)))
      : 0;
    const rawDisplaySecs = Number(raw?.displayDurationSeconds);
    const displayDurationSeconds = Number.isFinite(rawDisplaySecs)
      ? Math.max(10, Math.min(600, Math.round(rawDisplaySecs)))
      : 30;
    const scrollSpeed = allowedSpeeds.has(String(raw?.scrollSpeed || "").toUpperCase())
      ? (String(raw.scrollSpeed).toUpperCase() as "SLOW" | "NORMAL" | "FAST")
      : "NORMAL";
    const existingUpdatedAt =
      typeof raw?.updatedAt === "string" && raw.updatedAt.trim() ? raw.updatedAt.trim() : undefined;

    return {
      enabled,
      title,
      message,
      theme,
      intervalValue,
      intervalUnit,
      displayDurationSeconds,
      scrollSpeed,
      updatedAt: stampUpdatedAt ? new Date().toISOString() : existingUpdatedAt || new Date().toISOString(),
    };
  }

  // Helper to read latest global settings (cached in memory for 30s to prevent repeated disk/DB hits)
  async function getGlobalServerSettings(): Promise<any | null> {
    const cached = settingsCache.get("global");
    if (cached) return cached.value;

    let result: any | null = null;

    // 1. Try MySQL first if pool is active
    if (isMySQLConnected()) {
      try {
        const pool = await getMySQLPool();
        if (pool) {
          const [rows]: any = await pool.query(
            "SELECT settings_json FROM nexus_settings WHERE id = 'global_config' LIMIT 1"
          );
          if (rows && rows.length > 0 && rows[0].settings_json) {
            result = typeof rows[0].settings_json === 'string'
              ? JSON.parse(rows[0].settings_json)
              : rows[0].settings_json;
          }
        }
      } catch (e) {}
    }

    // 2. Try nexus_settings.json file
    if (!result && fs.existsSync(SETTINGS_FILE)) {
      try {
        const content = await fs.promises.readFile(SETTINGS_FILE, "utf-8");
        if (content.trim()) result = JSON.parse(content);
      } catch (e) {}
    }

    if (!result) {
      result = {
        storeName: "NEXUS POS",
        defaultTrialDays: 14,
        subscriptionPricing: {
          monthlyFeeTZS: 30000,
          quarterlyFeeTZS: 80000,
          semiAnnualFeeTZS: 150000,
          annualFeeTZS: 280000,
          trialDurationDays: 14,
        },
      };
    }

    // Ensure platform settings NEVER leak a tenant's storeName or personal license
    const resolvedTrialDays = Math.min(
      365,
      Math.max(1, Math.round(Number(result.defaultTrialDays ?? result.subscriptionPricing?.trialDurationDays ?? 14) || 14))
    );
    const cleanPlatform = {
      storeName: "NEXUS POS",
      defaultTrialDays: resolvedTrialDays,
      requireRegistrationOtp: result.requireRegistrationOtp !== false,
      subscriptionPricing: sanitizeSubscriptionPricing(result.subscriptionPricing, undefined, resolvedTrialDays),
      platformSiteInfo: sanitizePlatformSiteInfo(result.platformSiteInfo),
      ...(result.platformAnnouncement && typeof result.platformAnnouncement === "object"
        ? { platformAnnouncement: sanitizePlatformAnnouncement(result.platformAnnouncement, false) }
        : {}),
      ...(result.daliPayConfig ? { daliPayConfig: result.daliPayConfig } : {}),
      ...(result.emailConfig ? { emailConfig: result.emailConfig } : {}),
      ...(result.emailJSConfig ? { emailJSConfig: result.emailJSConfig } : {}),
      ...(result.language ? { language: result.language } : {}),
    };

    settingsCache.set("global", cleanPlatform, 30000);
    return cleanPlatform;
  }

  function sanitizeSafeUrl(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const trimmed = raw.trim().slice(0, 500);
    if (!trimmed) return "";
    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.toString();
      }
    } catch {}
    return "";
  }

  function sanitizePackageLimits(rawPkg: any, existingPkg?: any): any {
    const base = existingPkg && typeof existingPkg === "object" ? existingPkg : {};
    const src = rawPkg && typeof rawPkg === "object" ? rawPkg : {};
    const parseLimit = (val: unknown, fallback: number | null): number | null => {
      if (val === undefined) return fallback;
      if (val === null || val === "") return 0;
      const n = Math.round(Number(val));
      if (!Number.isFinite(n) || n <= 0) return 0;
      return Math.min(10000000, n);
    };
    const rawFeatures = src.features !== undefined ? src.features : base.features;
    const cleanFeatures = Array.isArray(rawFeatures)
      ? rawFeatures
          .map((item: unknown) => String(item ?? "").trim().slice(0, 220))
          .filter(Boolean)
          .slice(0, 20)
      : undefined;

    const clean: any = {
      maxUsers: parseLimit(src.maxUsers, base.maxUsers ?? 0),
      maxBranches: parseLimit(src.maxBranches, base.maxBranches ?? 0),
      maxItems: parseLimit(src.maxItems, base.maxItems ?? 0),
      tagline: typeof (src.tagline ?? base.tagline) === "string"
        ? String(src.tagline ?? base.tagline).trim().slice(0, 240)
        : "",
      showOnLanding: src.showOnLanding !== undefined
        ? Boolean(src.showOnLanding)
        : (base.showOnLanding !== undefined ? Boolean(base.showOnLanding) : true),
    };
    if (cleanFeatures !== undefined) {
      clean.features = cleanFeatures;
    }
    return clean;
  }

  function sanitizeSubscriptionPricing(rawPricing: any, existingPricing?: any, forcedTrialDays?: number): any {
    const prev = existingPricing && typeof existingPricing === "object" ? existingPricing : {};
    const next = rawPricing && typeof rawPricing === "object" ? rawPricing : {};
    const trialDays = forcedTrialDays ?? Math.min(365, Math.max(1, Math.round(Number(next.trialDurationDays ?? prev.trialDurationDays ?? 14) || 14)));
    const planKeys = ["TRIAL", "MONTHLY", "QUARTERLY", "SEMI_ANNUAL", "ANNUAL"] as const;
    const prevPkgs = prev.packages && typeof prev.packages === "object" ? prev.packages : {};
    const nextPkgs = next.packages && typeof next.packages === "object" ? next.packages : {};
    const mergedPackages: Record<string, any> = {};
    for (const key of planKeys) {
      if (prevPkgs[key] || nextPkgs[key]) {
        mergedPackages[key] = sanitizePackageLimits(nextPkgs[key], prevPkgs[key]);
      }
    }
    return {
      monthlyFeeTZS: Number(next.monthlyFeeTZS ?? prev.monthlyFeeTZS ?? 30000) || 30000,
      quarterlyFeeTZS: Number(next.quarterlyFeeTZS ?? prev.quarterlyFeeTZS ?? 80000) || 80000,
      semiAnnualFeeTZS: Number(next.semiAnnualFeeTZS ?? prev.semiAnnualFeeTZS ?? 150000) || 150000,
      annualFeeTZS: Number(next.annualFeeTZS ?? prev.annualFeeTZS ?? 280000) || 280000,
      trialDurationDays: trialDays,
      ...(Object.keys(mergedPackages).length > 0 ? { packages: mergedPackages } : {}),
    };
  }

  function sanitizePlatformSiteInfo(rawInfo: any, existingInfo?: any): any {
    const prev = existingInfo && typeof existingInfo === "object" ? existingInfo : {};
    const src = rawInfo && typeof rawInfo === "object" ? rawInfo : {};
    const str = (key: string, maxLen: number, fallback: string): string => {
      const val = src[key] !== undefined ? src[key] : prev[key];
      if (typeof val !== "string") return fallback;
      return val.trim().slice(0, maxLen);
    };
    const rawHighlights = src.aboutHighlights !== undefined ? src.aboutHighlights : prev.aboutHighlights;
    const aboutHighlights = Array.isArray(rawHighlights)
      ? rawHighlights.map((h: unknown) => String(h ?? "").trim().slice(0, 220)).filter(Boolean).slice(0, 12)
      : [
          "Inafanya kazi mtandaoni (Online) na bila intaneti (Offline Auto-Sync)",
          "Usimamizi wa matawi mengi na wafanyakazi kutoka akaunti moja",
          "Msaada wa haraka wa kiufundi ndani ya Tanzania",
        ];

    return {
      aboutBadge: str("aboutBadge", 60, "Kuhusu Sisi") || "Kuhusu Sisi",
      aboutTitle: str("aboutTitle", 180, "Tunajenga Mfumo wa Kisasa wa Kuendesha Biashara Tanzania") || "Tunajenga Mfumo wa Kisasa wa Kuendesha Biashara Tanzania",
      aboutDescription: str("aboutDescription", 1200, "NEXUS POS ni jukwaa la kidijitali lililobuniwa kusaidia wamiliki wa maduka, famasi, migahawa, vituo vya kuoshea magari (Car Wash) na taasisi ndogo za mikopo kusimamia mauzo, stoo, matawi na faida halisi kwa urahisi."),
      aboutMission: str("aboutMission", 800, "Lengo letu ni kuondoa upotevu wa hesabu, kuleta uwazi kwa mmiliki akiwa popote duniani, na kurahisisha malipo ya kidijitali hata mtandao unapokatika (Offline Sync)."),
      aboutHighlights,
      contactPhone: str("contactPhone", 60, "+255 656 040 073"),
      contactWhatsApp: str("contactWhatsApp", 60, "+255 656 040 073"),
      contactEmail: str("contactEmail", 120, "customercare@nexuspos.co.tz"),
      workingHours: str("workingHours", 160, "Jumatatu - Jumamosi: 8:00 Asubuhi - 11:00 Jioni"),
      weekendHours: str("weekendHours", 160, "Jumapili: Usaidizi wa dharura kwa wateja"),
      locationTitle: str("locationTitle", 120, "Ofisi Zetu Kuu") || "Ofisi Zetu Kuu",
      locationAddress: str("locationAddress", 200, "Sinza Kumekucha / Sinza Palestina"),
      locationCity: str("locationCity", 120, "Dar es Salaam, Tanzania"),
      mapUrl: src.mapUrl !== undefined ? sanitizeSafeUrl(src.mapUrl) : sanitizeSafeUrl(prev.mapUrl || ""),
    };
  }

  function mergeGlobalEmailConfig(existingCfg: any, nextCfg: any): any {
    if (!nextCfg || typeof nextCfg !== "object") return existingCfg || undefined;
    const prev = existingCfg && typeof existingCfg === "object" ? existingCfg : {};
    const incomingPass = typeof nextCfg.password === "string" ? nextCfg.password.trim() : "";
    const incomingPrivate = typeof nextCfg.privateKey === "string" ? nextCfg.privateKey.trim() : "";
    return {
      ...prev,
      ...nextCfg,
      password: incomingPass ? incomingPass : (prev.password || ""),
      privateKey: incomingPrivate ? incomingPrivate : (prev.privateKey || ""),
    };
  }

  const AUTOFILL_VENDOR_PASSWORD_MARKERS = new Set(["vendor_access"]);
  function isBrowserAutofilledVendorPassword(value: unknown): boolean {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (AUTOFILL_VENDOR_PASSWORD_MARKERS.has(trimmed)) return true;
    const envVendorPass = String(process.env.VENDOR_PASSWORD || "").trim();
    if (envVendorPass && trimmed === envVendorPass) return true;
    return false;
  }

  function mergeVendorEmailJSConfig(existingCfg: any, nextCfg: any): any {
    if (!nextCfg || typeof nextCfg !== "object") return existingCfg || undefined;
    const prev = existingCfg && typeof existingCfg === "object" ? existingCfg : {};
    const rawIncomingPrivate = typeof nextCfg.privateKey === "string" ? nextCfg.privateKey.trim() : "";
    const incomingPrivate = isBrowserAutofilledVendorPassword(rawIncomingPrivate) ? "" : rawIncomingPrivate;
    const rawPrevPrivate = typeof prev.privateKey === "string" ? prev.privateKey.trim() : "";
    const prevPrivate = isBrowserAutofilledVendorPassword(rawPrevPrivate) ? "" : rawPrevPrivate;
    return {
      enabled: nextCfg.enabled !== undefined ? Boolean(nextCfg.enabled) : (prev.enabled ?? true),
      serviceId: (typeof nextCfg.serviceId === "string" ? nextCfg.serviceId.trim() : undefined) ?? (prev.serviceId || ""),
      templateId: (typeof nextCfg.templateId === "string" ? nextCfg.templateId.trim() : undefined) ?? (prev.templateId || ""),
      publicKey: (typeof nextCfg.publicKey === "string" ? nextCfg.publicKey.trim() : undefined) ?? (prev.publicKey || ""),
      privateKey: incomingPrivate ? incomingPrivate : prevPrivate,
      fromName: (typeof nextCfg.fromName === "string" ? nextCfg.fromName.trim() : undefined) ?? (prev.fromName || "Nexus POS"),
    };
  }

  function getResolvedVendorEmailJSConfig(platformSettings: any): {
    enabled: boolean;
    serviceId: string;
    templateId: string;
    publicKey: string;
    privateKey: string;
    fromName: string;
    configuredViaEnv: boolean;
    isConfigured: boolean;
  } {
    const primaryStored = platformSettings?.emailJSConfig;
    const fallbackStored = platformSettings?.emailConfig?.provider === "EmailJS" ? platformSettings.emailConfig : undefined;
    const stored = (primaryStored && String(primaryStored.serviceId || "").trim())
      ? primaryStored
      : (fallbackStored || primaryStored || {});
    const envServiceId = String(process.env.EMAILJS_SERVICE_ID || "").trim();
    const envTemplateId = String(process.env.EMAILJS_TEMPLATE_ID || "").trim();
    const envPublicKey = String(process.env.EMAILJS_PUBLIC_KEY || "").trim();
    const envPrivateKey = String(process.env.EMAILJS_PRIVATE_KEY || "").trim();

    const serviceId = envServiceId || String(stored.serviceId || "").trim();
    const templateId = envTemplateId || String(stored.templateId || "").trim();
    const publicKey = envPublicKey || String(stored.publicKey || "").trim();
    const rawStoredPrivate = String(stored.privateKey || "").trim();
    const privateKey = envPrivateKey || (isBrowserAutofilledVendorPassword(rawStoredPrivate) ? "" : rawStoredPrivate);
    const enabled = stored.enabled !== undefined ? Boolean(stored.enabled) : true;
    const fromName = String(stored.fromName || "Nexus POS").trim() || "Nexus POS";
    const configuredViaEnv = Boolean(envServiceId && envTemplateId && envPublicKey);
    const isConfigured = Boolean(serviceId && templateId && publicKey);

    return {
      enabled,
      serviceId,
      templateId,
      publicKey,
      privateKey,
      fromName,
      configuredViaEnv,
      isConfigured,
    };
  }

  function sanitizeEmailJSConfigForClient(platformSettings: any): any {
    const cfg = getResolvedVendorEmailJSConfig(platformSettings);
    return {
      enabled: cfg.enabled,
      serviceId: cfg.serviceId,
      templateId: cfg.templateId,
      publicKey: cfg.publicKey,
      fromName: cfg.fromName,
      privateKey: "",
      hasPrivateKey: Boolean(cfg.privateKey),
      configuredViaEnv: cfg.configuredViaEnv,
      isConfigured: cfg.isConfigured,
    };
  }

  // Helper to persist ONLY platform-wide vendor settings (trial policy, pricing, DaliPay, EmailJS/SMTP)
  // NEVER overwrites tenant storeName, customer subscription, or license across partitions!
  async function saveGlobalServerSettings(newSettings: any): Promise<any> {
    if (!newSettings || typeof newSettings !== 'object') return null;

    const existing = await getGlobalServerSettings();
    const rawTrialDays =
      newSettings.defaultTrialDays ??
      newSettings.subscriptionPricing?.trialDurationDays ??
      existing?.defaultTrialDays ??
      14;
    const clampedTrialDays = Math.min(365, Math.max(1, Math.round(Number(rawTrialDays) || 14)));

    const mergedDaliPay = mergeDaliPayConfig(existing?.daliPayConfig, newSettings.daliPayConfig);
    const mergedEmailConfig = mergeGlobalEmailConfig(existing?.emailConfig, newSettings.emailConfig);
    const mergedEmailJSConfig = mergeVendorEmailJSConfig(existing?.emailJSConfig, newSettings.emailJSConfig);
    const mergedPricing = sanitizeSubscriptionPricing(newSettings.subscriptionPricing, existing?.subscriptionPricing, clampedTrialDays);
    const mergedSiteInfo = sanitizePlatformSiteInfo(newSettings.platformSiteInfo, existing?.platformSiteInfo);
    const mergedAnnouncement =
      newSettings.platformAnnouncement && typeof newSettings.platformAnnouncement === "object"
        ? sanitizePlatformAnnouncement(newSettings.platformAnnouncement, true)
        : existing?.platformAnnouncement && typeof existing.platformAnnouncement === "object"
          ? sanitizePlatformAnnouncement(existing.platformAnnouncement, false)
          : undefined;
    const resolvedRequireRegistrationOtp =
      typeof newSettings.requireRegistrationOtp === "boolean"
        ? newSettings.requireRegistrationOtp
        : existing?.requireRegistrationOtp !== false;
    const platformOnlySettings = {
      storeName: "NEXUS POS",
      defaultTrialDays: clampedTrialDays,
      requireRegistrationOtp: resolvedRequireRegistrationOtp,
      subscriptionPricing: mergedPricing,
      platformSiteInfo: mergedSiteInfo,
      ...(mergedAnnouncement ? { platformAnnouncement: mergedAnnouncement } : {}),
      ...(mergedDaliPay ? { daliPayConfig: mergedDaliPay } : {}),
      ...(mergedEmailConfig ? { emailConfig: mergedEmailConfig } : {}),
      ...(mergedEmailJSConfig ? { emailJSConfig: mergedEmailJSConfig } : {}),
      ...(newSettings.language || existing?.language ? { language: newSettings.language || existing.language } : {}),
    };

    // Immediately update in-memory cache and nexus_settings.json atomically
    settingsCache.set("global", platformOnlySettings, 30000);
    storeCache.clear();
    try {
      await writeJsonAtomic(SETTINGS_FILE, platformOnlySettings);
    } catch (e) {
      console.warn("Failed to write nexus_settings.json:", e);
    }

    // Offload platform policy sync (pricing/trial/DaliPay/EmailJS ONLY) to MySQL
    backgroundQueue.enqueue({
      name: "sync_global_settings",
      dedupeKey: "sync_global_settings",
      maxRetries: 2,
      handler: async () => {
        try {
          const pool = await getMySQLPool();
          if (pool) {
            await pool.query(
              `INSERT INTO nexus_settings (id, settings_json) VALUES (?, ?)
               ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json), updated_at = NOW()`,
              ["global_config", JSON.stringify(platformOnlySettings)]
            );
          }
        } catch (e: any) {
          console.warn("[MySQL Settings Sync] Warning:", e.message);
        }
      },
    });

    return platformOnlySettings;
  }

  function sanitizePlatformSettingsForClient(platformSettings: any): any {
    if (!platformSettings || typeof platformSettings !== "object") return platformSettings;
    const safeEmailCfg = platformSettings.emailConfig && typeof platformSettings.emailConfig === "object"
      ? {
          ...platformSettings.emailConfig,
          password: "",
          privateKey: "",
          hasPassword: Boolean(platformSettings.emailConfig.password),
          hasPrivateKey: Boolean(platformSettings.emailConfig.privateKey),
        }
      : undefined;
    return {
      ...platformSettings,
      ...(platformSettings.daliPayConfig
        ? { daliPayConfig: sanitizeDaliPayConfigForClient(platformSettings.daliPayConfig) }
        : {}),
      ...(safeEmailCfg ? { emailConfig: safeEmailCfg } : {}),
      emailJSConfig: sanitizeEmailJSConfigForClient(platformSettings),
    };
  }

  // Global Platform Settings retrieval endpoint (with ETag + 304 support, secrets stripped)
  app.get("/api/settings", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const s = await getGlobalServerSettings();
      const safeSettings = sanitizePlatformSettingsForClient(s);
      const cached = settingsCache.get("global");
      if (cached) {
        res.setHeader("ETag", cached.etag);
        res.setHeader("Cache-Control", "private, max-age=10");
        if (req.headers["if-none-match"] === cached.etag) {
          return res.status(304).end();
        }
      }
      res.json({ success: true, settings: safeSettings });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Global Platform Settings update endpoint (Vendor ONLY)
  app.post("/api/settings", apiWriteLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const newSettings = req.body;
      if (!newSettings || typeof newSettings !== 'object') {
        return res.status(400).json({ error: "Invalid settings payload" });
      }

      const savedPlatform = await saveGlobalServerSettings(newSettings);
      const safePlatform = sanitizePlatformSettingsForClient(savedPlatform);
      const sourceClientId = typeof req.headers["x-client-id"] === "string" ? req.headers["x-client-id"] : undefined;

      broadcastUpdate({
        type: "store_updated",
        subType: "settings_updated",
        sourceClientId,
        settings: safePlatform,
      });

      res.json({ success: true, settings: safePlatform });
    } catch (e: any) {
      console.error("Error saving settings:", e);
      res.status(500).json({ error: e.message });
    }
  });

  // Dedicated Vendor Trial & Subscription Policy Endpoint (Vendor ONLY)
  app.post("/api/vendor/trial-config", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { trialDurationDays, subscriptionPricing, daliPayConfig } = req.body || {};
      const parsedDays = Math.round(Number(trialDurationDays ?? subscriptionPricing?.trialDurationDays));
      if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 365) {
        return res.status(400).json({ error: "Trial duration must be between 1 and 365 days." });
      }

      const savedPlatform = await saveGlobalServerSettings({
        defaultTrialDays: parsedDays,
        subscriptionPricing: {
          ...(subscriptionPricing || {}),
          trialDurationDays: parsedDays,
        },
        ...(daliPayConfig ? { daliPayConfig } : {}),
      });
      const safePlatform = sanitizePlatformSettingsForClient(savedPlatform);

      broadcastUpdate({
        type: "store_updated",
        subType: "settings_updated",
        settings: safePlatform,
      });

      res.json({
        success: true,
        defaultTrialDays: safePlatform.defaultTrialDays,
        settings: safePlatform,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Failed to update vendor trial policy" });
    }
  });

  // Fetch global vendor announcement (consumed by business owners' header marquee & vendor portal)
  app.get("/api/announcement", async (_req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    try {
      const s = await getGlobalServerSettings();
      res.json({
        success: true,
        announcement: s?.platformAnnouncement || null,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Failed to load announcement" });
    }
  });

  // Update global vendor announcement (Vendor ONLY)
  app.post("/api/vendor/announcement", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      if (!req.body || typeof req.body !== "object") {
        return res.status(400).json({ error: "Invalid announcement payload" });
      }
      const announcement = sanitizePlatformAnnouncement(req.body, true);
      if (announcement.enabled && !announcement.message) {
        return res.status(400).json({
          error: "Tafadhali andika ujumbe wa tangazo kabla ya kuliwasha (Announcement message is required when enabled).",
        });
      }

      const savedPlatform = await saveGlobalServerSettings({
        platformAnnouncement: announcement,
      });
      const persistedAnnouncement = savedPlatform?.platformAnnouncement || announcement;

      broadcastUpdate({
        type: "announcement_updated",
        announcement: persistedAnnouncement,
      });

      res.json({
        success: true,
        announcement: persistedAnnouncement,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Failed to save announcement" });
    }
  });

  // Vendor System Health: Database Diagnostics, Storage Capacity & Server Resources (Vendor ONLY)
  app.get("/api/vendor/system-health", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (!requireVendor(req, res)) return;

    const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    const cwd = process.cwd();

    const getDirectoryStats = async (dirPath: string, maxDepth = 4): Promise<{ exists: boolean; fileCount: number; totalBytes: number }> => {
      if (!fs.existsSync(dirPath)) return { exists: false, fileCount: 0, totalBytes: 0 };
      let fileCount = 0;
      let totalBytes = 0;
      const walk = async (target: string, depth: number) => {
        if (depth > maxDepth) return;
        let entries: fs.Dirent[];
        try {
          entries = await fs.promises.readdir(target, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          const full = path.join(target, entry.name);
          if (entry.isDirectory()) {
            await walk(full, depth + 1);
          } else if (entry.isFile()) {
            try {
              const st = await fs.promises.stat(full);
              fileCount += 1;
              totalBytes += st.size || 0;
            } catch {
              // ignore vanished file
            }
          }
        }
      };
      await walk(dirPath, 0);
      return { exists: true, fileCount, totalBytes };
    };

    const readRecentDbErrors = async (): Promise<string[]> => {
      const errLogPath = resolveConfinedFilePath(path.join(cwd, "logs"), "err.log");
      if (!fs.existsSync(errLogPath)) return [];
      try {
        const st = await fs.promises.stat(errLogPath);
        if (!st.size) return [];
        const readSize = Math.min(st.size, 32 * 1024);
        const startOffset = Math.max(0, st.size - readSize);
        const handle = await fs.promises.open(errLogPath, "r");
        try {
          const buf = Buffer.alloc(readSize);
          await handle.read(buf, 0, readSize, startOffset);
          const lines = buf.toString("utf-8").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          const matched = lines.filter(l =>
            /mysql|transaction rolled back|er_|econnrefused|etimedout|access denied|protocol_connection_lost|pool/i.test(l)
          );
          const sanitized = matched.slice(-10).map(l =>
            l
              .replace(/(password|secret|token|authorization)\s*[:=]\s*\S+/gi, "$1=***")
              .slice(0, 220)
          );
          return Array.from(new Set(sanitized)).slice(-6);
        } finally {
          await handle.close();
        }
      } catch {
        return [];
      }
    };

    try {
      const [
        mysqlStatus,
        uploadsStats,
        backupsStats,
        tenantsStats,
        logsStats,
        recentDbErrors,
      ] = await Promise.all([
        getMySQLStatus(),
        getDirectoryStats(path.join(cwd, "public", "uploads")),
        getDirectoryStats(path.join(cwd, "backups")),
        getDirectoryStats(path.join(cwd, "tenants")),
        getDirectoryStats(path.join(cwd, "logs")),
        readRecentDbErrors(),
      ]);

      // Disk storage capacity via fs.promises.statfs
      let disk: {
        available: boolean;
        mountPath: string;
        totalBytes: number;
        usedBytes: number;
        freeBytes: number;
        usedPercent: number;
      } = {
        available: false,
        mountPath: cwd,
        totalBytes: 0,
        usedBytes: 0,
        freeBytes: 0,
        usedPercent: 0,
      };
      try {
        if (typeof (fs.promises as any).statfs === "function") {
          const st = await (fs.promises as any).statfs(cwd);
          const bsize = Number(st.bsize || 0);
          const blocks = Number(st.blocks || 0);
          const bfree = Number(st.bfree || 0);
          const bavail = Number(st.bavail || bfree);
          const totalBytes = blocks * bsize;
          const freeBytes = bavail * bsize;
          const usedBytes = Math.max(0, (blocks - bfree) * bsize);
          const usedPercent = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 1000) / 10 : 0;
          disk = {
            available: totalBytes > 0,
            mountPath: cwd,
            totalBytes,
            usedBytes,
            freeBytes,
            usedPercent,
          };
        }
      } catch {
        // leave disk.available = false
      }

      // Live MySQL deep diagnostics
      let dbLatencyMs: number | null = null;
      let mysqlVersion: string | null = null;
      let dbUptimeSeconds: number | null = null;
      let threadsConnected = 0;
      let maxConnections = 0;
      let abortedConnects = 0;
      let slowQueries = 0;
      let totalDbBytes = 0;
      let tables: Array<{ name: string; rows: number; totalBytes: number }> = [];
      let queryCheckError: string | null = null;

      try {
        const activePool = await getMySQLPool();
        if (activePool) {
          const t0 = Date.now();
          const [verRows]: any = await activePool.query("SELECT VERSION() AS version");
          dbLatencyMs = Date.now() - t0;
          mysqlVersion = verRows?.[0]?.version ? String(verRows[0].version) : null;

          const [statusRows]: any = await activePool.query(
            "SHOW GLOBAL STATUS WHERE Variable_name IN ('Uptime', 'Threads_connected', 'Aborted_connects', 'Slow_queries')"
          );
          if (Array.isArray(statusRows)) {
            for (const row of statusRows) {
              const name = String(row.Variable_name || "");
              const val = Number(row.Value || 0);
              if (name === "Uptime") dbUptimeSeconds = val;
              else if (name === "Threads_connected") threadsConnected = val;
              else if (name === "Aborted_connects") abortedConnects = val;
              else if (name === "Slow_queries") slowQueries = val;
            }
          }

          const [varRows]: any = await activePool.query(
            "SHOW VARIABLES WHERE Variable_name IN ('max_connections')"
          );
          if (Array.isArray(varRows)) {
            for (const row of varRows) {
              if (String(row.Variable_name || "") === "max_connections") {
                maxConnections = Number(row.Value || 0);
              }
            }
          }

          const [tableRows]: any = await activePool.query(
            `SELECT table_name AS tableName,
                    COALESCE(table_rows, 0) AS tableRows,
                    COALESCE(data_length, 0) + COALESCE(index_length, 0) AS totalBytes
             FROM information_schema.TABLES
             WHERE table_schema = ?
             ORDER BY totalBytes DESC`,
            [mysqlStatus.database]
          );
          if (Array.isArray(tableRows)) {
            tables = tableRows.map((r: any) => ({
              name: String(r.tableName || ""),
              rows: Number(r.tableRows || 0),
              totalBytes: Number(r.totalBytes || 0),
            }));
            totalDbBytes = tables.reduce((acc, t) => acc + t.totalBytes, 0);
          }
        }
      } catch (dbCheckErr: any) {
        queryCheckError = String(dbCheckErr?.message || "MySQL check error").slice(0, 180);
      }

      const totalMemBytes = os.totalmem();
      const freeMemBytes = os.freemem();
      const usedMemBytes = Math.max(0, totalMemBytes - freeMemBytes);
      const memUsedPercent = totalMemBytes > 0 ? Math.round((usedMemBytes / totalMemBytes) * 1000) / 10 : 0;
      const procMem = process.memoryUsage();

      const alerts: Array<{
        level: "critical" | "warning" | "info";
        code: string;
        titleSw: string;
        titleEn: string;
        detailSw: string;
        detailEn: string;
      }> = [];

      if (!mysqlStatus.connected || queryCheckError) {
        alerts.push({
          level: "critical",
          code: "MYSQL_DOWN",
          titleSw: "Muunganisho wa MySQL Una Changamoto",
          titleEn: "MySQL Database Connection Issue",
          detailSw: queryCheckError || mysqlStatus.error || "Seva haiwezi kuwasiliana na MySQL kwa sasa.",
          detailEn: queryCheckError || mysqlStatus.error || "Server cannot reach MySQL right now.",
        });
      }

      if (dbLatencyMs !== null && dbLatencyMs > 500) {
        alerts.push({
          level: "warning",
          code: "MYSQL_SLOW",
          titleSw: `Mwitikio wa Database ni Mzito (${dbLatencyMs} ms)`,
          titleEn: `High MySQL Latency (${dbLatencyMs} ms)`,
          detailSw: "Kasi ya kujibu ya MySQL iko juu ya 500ms. Kagua mzigo wa CPU/Diski.",
          detailEn: "MySQL ping latency exceeded 500ms. Check CPU/Disk load.",
        });
      }

      if (maxConnections > 0 && threadsConnected / maxConnections >= 0.8) {
        alerts.push({
          level: "warning",
          code: "MYSQL_THREADS_HIGH",
          titleSw: `Miunganisho ya Database Inakaribia Kujaa (${threadsConnected}/${maxConnections})`,
          titleEn: `High MySQL Connection Usage (${threadsConnected}/${maxConnections})`,
          detailSw: "Idadi ya miunganisho hai ya MySQL inakaribia kikomo cha max_connections.",
          detailEn: "Active MySQL connections are approaching max_connections.",
        });
      }

      if (disk.available && disk.usedPercent >= 90) {
        alerts.push({
          level: "critical",
          code: "DISK_CRITICAL",
          titleSw: `Nafasi ya Seva Imekaribia Kujaa (${disk.usedPercent}%)`,
          titleEn: `Server Disk Critically Full (${disk.usedPercent}%)`,
          detailSw: "Futa backups za zamani au ongeza nafasi ya diski mapema kuepuka mfumo kukwama.",
          detailEn: "Clean old backups or expand disk space soon to avoid downtime.",
        });
      } else if (disk.available && disk.usedPercent >= 75) {
        alerts.push({
          level: "warning",
          code: "DISK_WARNING",
          titleSw: `Matumizi ya Diski Yamefika ${disk.usedPercent}%`,
          titleEn: `Disk Usage Reached ${disk.usedPercent}%`,
          detailSw: "Endelea kufuatilia ukubwa wa backups na picha zinazopakiwa.",
          detailEn: "Monitor backup archives and uploaded image storage.",
        });
      }

      if (memUsedPercent >= 90) {
        alerts.push({
          level: "warning",
          code: "RAM_HIGH",
          titleSw: `RAM ya Seva Iko Juu (${memUsedPercent}%)`,
          titleEn: `High Server RAM Usage (${memUsedPercent}%)`,
          detailSw: "Matumizi ya kumbukumbu (RAM) yamezidi 90%.",
          detailEn: "Server memory usage is above 90%.",
        });
      }

      if (recentDbErrors.length > 0) {
        alerts.push({
          level: "warning",
          code: "RECENT_DB_ERRORS",
          titleSw: `Kuna Kumbukumbu ${recentDbErrors.length} za Hitilafu Kwenye Log`,
          titleEn: `${recentDbErrors.length} Recent DB Error Entries in Log`,
          detailSw: "Kagua sehemu ya 'Makosa ya Hivi Karibuni' hapa chini kuona kama ni ya zamani au ya sasa.",
          detailEn: "Review the 'Recent Errors' log section below to check timestamps.",
        });
      }

      const overallStatus = alerts.some(a => a.level === "critical")
        ? "CRITICAL"
        : alerts.some(a => a.level === "warning")
          ? "WARNING"
          : "HEALTHY";

      res.json({
        checkedAt: new Date().toISOString(),
        overallStatus,
        alerts,
        database: {
          connected: Boolean(mysqlStatus.connected && !queryCheckError),
          host: mysqlStatus.host,
          port: mysqlStatus.port,
          database: mysqlStatus.database,
          version: mysqlVersion,
          latencyMs: dbLatencyMs,
          uptimeSeconds: dbUptimeSeconds,
          tableCount: mysqlStatus.tableCount,
          totalDbBytes,
          threadsConnected,
          maxConnections,
          abortedConnects,
          slowQueries,
          lastSync: mysqlStatus.lastSync,
          recordCounts: mysqlStatus.recordCounts,
          tables: tables.slice(0, 12),
          error: queryCheckError || mysqlStatus.error || null,
          recentLogErrors: recentDbErrors,
        },
        storage: {
          disk,
          folders: {
            uploads: uploadsStats,
            backups: backupsStats,
            tenants: tenantsStats,
            logs: logsStats,
          },
          imageUploadPolicy: {
            maxUploadMb: 5,
            maxUploadBytes: MAX_IMAGE_BYTES,
            recommendedMaxDimensionPx: 800,
            jpegQuality: 0.85,
          },
        },
        server: {
          platform: os.platform(),
          nodeVersion: process.version,
          cpuCount: os.cpus().length,
          loadAvg1m: Math.round((os.loadavg()[0] || 0) * 100) / 100,
          totalMemBytes,
          usedMemBytes,
          freeMemBytes,
          memUsedPercent,
          processRssBytes: procMem.rss,
          processHeapUsedBytes: procMem.heapUsed,
          appUptimeSeconds: Math.floor(process.uptime()),
          osUptimeSeconds: Math.floor(os.uptime()),
          sseClients: clients.length,
        },
      });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Failed to inspect system health" });
    }
  });

  // Vendor Directory: List all registered Business Owners across ALL isolated tenants & partitions (Vendor ONLY)
  app.get("/api/vendor/business-owners", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const [transactions, platformSettings, partitions] = await Promise.all([
        getDaliPayTransactions(),
        getGlobalServerSettings(),
        listAllTenantPartitions(),
      ]);
      const defaultTrialDays = Number(platformSettings?.defaultTrialDays ?? platformSettings?.subscriptionPricing?.trialDurationDays ?? 14) || 14;
      const nowMs = Date.now();
      const owners: any[] = [];
      const seenKeys = new Set<string>();

      for (const part of partitions) {
        let pData: any = null;
        try {
          const content = await fs.promises.readFile(part.filePath, "utf-8");
          if (content.trim()) pData = JSON.parse(content);
        } catch {
          continue;
        }
        if (!pData || typeof pData !== "object") continue;

        const bType = part.businessType;
        const tenantId = part.tenantId;
        const pUsers: any[] = Array.isArray(pData.users) ? pData.users : [];
        const pSettings = pData.settings || {};
        const staffCount = pUsers.filter((u: any) => u?.role !== "VENDOR" && u?.username !== "vendor").length;

        const adminCandidates = pUsers.filter((u: any) => {
          if (!u || u.role !== "ADMIN" || u.username === "vendor") return false;
          const isUnconfiguredDefaultTemplate =
            String(u.id) === "1" &&
            String(u.username || "").toLowerCase() === "admin" &&
            !u.businessName &&
            !u.userSubscription &&
            tenantId === DEFAULT_TENANT_ID;
          return !isUnconfiguredDefaultTemplate;
        });

        for (const u of adminCandidates) {
          const dedupeKey = `${tenantId}:${bType}:${String(u.id || u.username).toLowerCase()}`;
          if (seenKeys.has(dedupeKey)) continue;
          seenKeys.add(dedupeKey);

          const sub = u.userSubscription || pSettings.subscription || null;
          const lic = u.userLicense || pSettings.license || null;
          const ownerBusinessName = (u.businessName || sub?.businessName || pSettings.storeName || `${u.name || u.username}'s Business`).trim();

          const isLifetime = Boolean(
            lic?.type === "PRO" &&
            (
              String(lic?.licenseKey || "").includes("LIFE") ||
              (!sub?.expiryDate && (!lic?.trialDurationDays || lic.trialDurationDays >= 3650))
            )
          );

          const startDate = sub?.startDate || lic?.startDate || null;
          let expiryDate: string | null = sub?.expiryDate || null;
          if (!expiryDate && startDate && !isLifetime) {
            const trialDays = Number(sub?.trialDurationDays || lic?.trialDurationDays || defaultTrialDays) || defaultTrialDays;
            const startMs = new Date(startDate).getTime();
            if (!Number.isNaN(startMs)) {
              expiryDate = new Date(startMs + trialDays * 86400000).toISOString();
            }
          }

          let daysRemaining: number | null = null;
          if (isLifetime) {
            daysRemaining = null;
          } else if (expiryDate) {
            const expMs = new Date(expiryDate).getTime();
            if (!Number.isNaN(expMs)) {
              daysRemaining = Math.ceil((expMs - nowMs) / 86400000);
            }
          }

          const rawPlan = String(sub?.plan || (isLifetime ? "LIFETIME" : "TRIAL")).toUpperCase();
          const rawStatus = String(sub?.status || (lic?.type === "PRO" ? "ACTIVE" : "TRIAL")).toUpperCase();

          let effectiveStatus: "ACTIVE" | "TRIAL" | "EXPIRED" = "TRIAL";
          if (isLifetime) {
            effectiveStatus = "ACTIVE";
          } else if (daysRemaining !== null && daysRemaining <= 0) {
            effectiveStatus = "EXPIRED";
          } else if (rawStatus === "ACTIVE" || (lic?.type === "PRO" && rawPlan !== "TRIAL")) {
            effectiveStatus = "ACTIVE";
          } else if (rawStatus === "EXPIRED") {
            effectiveStatus = "EXPIRED";
          } else {
            effectiveStatus = "TRIAL";
          }

          const cleanUser = String(u.username || "").toLowerCase().trim();
          const cleanBiz = ownerBusinessName.toLowerCase().trim();
          const ownerTxs = transactions.filter((tx: any) => {
            if (tx?.status !== "COMPLETED") return false;
            if (tx.tenantId && tx.tenantId !== tenantId) return false;
            const matchByTenant = tx.tenantId && tx.tenantId === tenantId;
            const matchByUserId = tx.userId && u.id && String(tx.userId) === String(u.id);
            const matchByUsername = tx.username && cleanUser && String(tx.username).toLowerCase().trim() === cleanUser;
            const matchByBiz = tx.businessName && cleanBiz && String(tx.businessName).toLowerCase().trim() === cleanBiz && (!tx.businessType || tx.businessType === bType);
            return Boolean(matchByTenant || matchByUserId || matchByUsername || matchByBiz);
          });

          const totalPaidTZS = ownerTxs.reduce((sum: number, tx: any) => sum + (Number(tx.amount) || 0), 0);
          const latestTx = ownerTxs.length > 0 ? ownerTxs[0] : null;

          owners.push({
            id: String(u.id),
            tenantId,
            username: String(u.username || ""),
            ownerName: String(u.name || u.username || "Business Owner"),
            businessName: ownerBusinessName,
            businessType: bType,
            phone: String(u.phone || sub?.customerPhone || pSettings.storePhone || ""),
            email: String(u.email || sub?.customerEmail || pSettings.storeEmail || ""),
            address: String(u.address || pSettings.storeAddress || ""),
            plan: isLifetime ? "LIFETIME" : rawPlan,
            status: effectiveStatus,
            rawStatus,
            isLifetime,
            startDate,
            expiryDate,
            daysRemaining,
            licenseKey: lic?.licenseKey || sub?.licenseKey || "",
            totalPaidTZS,
            paymentsCount: ownerTxs.length,
            lastPaymentDate: latestTx?.completedAt || latestTx?.createdAt || sub?.lastPaymentDate || null,
            lastPaymentReference: latestTx?.externalId || latestTx?.reference || sub?.lastPaymentReference || null,
            staffCount,
            recordCounts: {
              products: Array.isArray(pData.products) ? pData.products.length : 0,
              sales: Array.isArray(pData.sales) ? pData.sales.length : 0,
              customers: Array.isArray(pData.customers) ? pData.customers.length : 0,
              expenses: Array.isArray(pData.expenses) ? pData.expenses.length : 0,
            },
          });
        }
      }

      owners.sort((a, b) => {
        const aTime = a.startDate ? new Date(a.startDate).getTime() : 0;
        const bTime = b.startDate ? new Date(b.startDate).getTime() : 0;
        return bTime - aTime;
      });

      const summary = {
        total: owners.length,
        active: owners.filter((o) => o.status === "ACTIVE").length,
        trial: owners.filter((o) => o.status === "TRIAL").length,
        expired: owners.filter((o) => o.status === "EXPIRED").length,
      };

      res.json({ owners, summary });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Failed to load business owners" });
    }
  });

  // Vendor Action: Import a single owner's desktop XAMPP (.sql / .json) backup into an isolated tenant partition
  app.post("/api/vendor/import-owner-database", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const {
        mode,
        targetTenantId: rawTargetTenantId,
        businessType: rawBusinessType,
        format,
        sql,
        json,
        preserveExistingOwner,
        newOwner,
      } = req.body || {};

      const safeBType = validateBusinessType(rawBusinessType, "RETAIL");
      let rawStoreData: any = null;
      let parsedStatements = 1;

      if (format === "sql" || (typeof sql === "string" && sql.trim())) {
        if (!sql || typeof sql !== "string" || !sql.trim()) {
          return res.status(400).json({ error: "Faili la .sql halina maudhui yoyote." });
        }
        const parsed = parseNexusSQLDumpToStore(sql, safeBType);
        if (!parsed.store) {
          return res.status(400).json({
            error: "Hakuna data ya Nexus POS iliyopatikana kwenye faili hili la .sql (hakikisha ni dump ya phpMyAdmin/Nexus POS).",
          });
        }
        rawStoreData = parsed.store;
        parsedStatements = parsed.statementCount || 1;
      } else if (json && typeof json === "object") {
        rawStoreData = json;
      } else if (typeof json === "string" && json.trim()) {
        rawStoreData = JSON.parse(json);
      } else {
        return res.status(400).json({ error: "Tafadhali chagua faili halali la .sql au .json." });
      }

      if (mode === "NEW_OWNER") {
        const cleanBizName = String(newOwner?.businessName || "").trim();
        const cleanOwnerName = String(newOwner?.ownerName || cleanBizName).trim();
        const cleanUsername = String(newOwner?.username || "").toLowerCase().trim();
        const cleanPassword = String(newOwner?.password || "");
        const cleanPhone = String(newOwner?.phone || "").trim();
        const cleanEmail = String(newOwner?.email || "").toLowerCase().trim();

        if (!cleanBizName || !cleanUsername || !cleanPassword) {
          return res.status(400).json({
            error: "Weka Jina la Biashara, Username, na Neno la Siri kwa mmiliki mpya.",
          });
        }
        if (cleanUsername === "vendor") {
          return res.status(400).json({ error: 'Jina "vendor" limehifadhiwa kwa ajili ya mtoa mfumo.' });
        }
        const pwdCheck = validateStrongPassword(cleanPassword, "sw");
        if (!pwdCheck.valid) {
          return res.status(400).json({ error: pwdCheck.error });
        }

        // Check username collision across all tenants
        const existingParts = await listAllTenantPartitions();
        for (const ep of existingParts) {
          try {
            const raw = await fs.promises.readFile(ep.filePath, "utf-8");
            const pJson = JSON.parse(raw || "{}");
            const usersList: any[] = Array.isArray(pJson.users) ? pJson.users : [];
            if (usersList.some((u: any) => String(u?.username || "").toLowerCase().trim() === cleanUsername)) {
              return res.status(400).json({
                error: `Username "${cleanUsername}" tayari inatumika kwenye biashara nyingine. Chagua jina jingine.`,
              });
            }
          } catch {}
        }

        const newTenantId = createUniqueTenantId("ten");
        const platformSettings = await getGlobalServerSettings();
        const defaultTrialDays = Number(platformSettings?.defaultTrialDays ?? 14) || 14;
        const plan = String(newOwner?.plan || "MONTHLY").toUpperCase();
        const nowIso = new Date().toISOString();
        const days =
          plan === "ANNUAL" ? 365 :
          plan === "SEMI_ANNUAL" ? 180 :
          plan === "QUARTERLY" ? 90 :
          plan === "MONTHLY" ? 30 :
          plan === "LIFETIME" ? 36500 : defaultTrialDays;
        const isTrial = plan === "TRIAL";

        const ownerSub = {
          plan: plan === "LIFETIME" ? "CUSTOM" : plan,
          status: isTrial ? "TRIAL" : "ACTIVE",
          startDate: nowIso,
          expiryDate: new Date(Date.now() + days * 86400000).toISOString(),
          trialDurationDays: days,
          customerPhone: cleanPhone,
          customerEmail: cleanEmail,
          businessName: cleanBizName,
          autoRenew: true,
          licenseKey: `VENDOR-IMPORT-${plan}-${Date.now().toString().slice(-4)}`,
        };
        const ownerLic = {
          type: isTrial ? "TRIAL" : "PRO",
          startDate: nowIso,
          trialDurationDays: days,
          licenseKey: ownerSub.licenseKey,
        };

        const imported = await importOfflineDatabaseForTenant({
          rawStoreData,
          targetBType: safeBType,
          targetTenantId: newTenantId,
          preserveExistingOwner: false,
          ownerAccountOverride: {
            username: cleanUsername,
            passwordHash: hashPassword(cleanPassword),
            name: cleanOwnerName,
            phone: cleanPhone,
            email: cleanEmail,
            businessName: cleanBizName,
            subscription: ownerSub,
            license: ownerLic,
            permissions: getDefaultAdminPermissionsForBusinessType(safeBType as any),
          },
        });

        return res.json({
          success: true,
          tenantId: newTenantId,
          businessType: safeBType,
          executedCount: parsedStatements,
          summary: imported.summary,
          message: `Biashara mpya "${cleanBizName}" (${newTenantId}) imeundwa na database ya XAMPP imeingizwa bila kugusa wamiliki wengine!`,
        });
      }

      // EXISTING_OWNER mode
      const targetTenantId = validateTenantId(rawTargetTenantId, DEFAULT_TENANT_ID);
      const imported = await importOfflineDatabaseForTenant({
        rawStoreData,
        targetBType: safeBType,
        targetTenantId,
        preserveExistingOwner: preserveExistingOwner !== false,
      });

      return res.json({
        success: true,
        tenantId: targetTenantId,
        businessType: safeBType,
        executedCount: parsedStatements,
        summary: imported.summary,
        message: `Database ya XAMPP imeingizwa kikamilifu kwa mmiliki (${targetTenantId}) bila kugusa biashara nyingine!`,
      });
    } catch (e: any) {
      console.error("[Vendor Import Owner DB] Error:", e);
      res.status(500).json({ error: e.message || "Imeshindwa kuingiza database ya mmiliki." });
    }
  });

  // Vendor Action: Manually extend or activate a specific Business Owner's subscription (Vendor ONLY)
  app.post("/api/vendor/business-owners/update-subscription", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { userId, username, businessType, tenantId: rawTenantId, action, customDays } = req.body || {};
      if (!businessType || (!userId && !username)) {
        return res.status(400).json({ error: "Taarifa za mmiliki wa biashara zinahitajika." });
      }
      const safeBType = validateBusinessType(businessType, "RETAIL");
      const targetTenantId = validateTenantId(rawTenantId, DEFAULT_TENANT_ID);
      const pData = await loadAuthoritativePartitionStoreForWrite(safeBType, targetTenantId);
      if (!pData) {
        return res.status(404).json({ error: "Faili la biashara halijapatikana." });
      }
      const pUsers: any[] = Array.isArray(pData.users) ? pData.users : [];
      const idx = pUsers.findIndex(
        (u: any) =>
          (userId && String(u?.id) === String(userId)) ||
          (username && String(u?.username || "").toLowerCase() === String(username).toLowerCase())
      );

      if (idx < 0) {
        return res.status(404).json({ error: "Akaunti ya mmiliki wa biashara haijapatikana." });
      }

      const targetUser = pUsers[idx];
      const existingSub = targetUser.userSubscription || pData.settings?.subscription || {};
      const now = Date.now();
      const existingExp = existingSub.expiryDate ? new Date(existingSub.expiryDate).getTime() : 0;
      const baseTime = !Number.isNaN(existingExp) && existingExp > now ? existingExp : now;

      let newSub: any;
      let newLicense: any;

      if (action === "LIFETIME") {
        newSub = {
          ...existingSub,
          plan: "CUSTOM",
          status: "ACTIVE",
          startDate: existingSub.startDate || new Date(now).toISOString(),
          expiryDate: new Date(now + 36500 * 86400000).toISOString(),
          lastPaymentDate: new Date(now).toISOString(),
          lastPaymentProvider: "MANUAL",
          licenseKey: `NEXUS-PRO-LIFE-VENDOR-${Date.now().toString().slice(-4)}`,
        };
        newLicense = {
          type: "PRO",
          startDate: new Date(now).toISOString(),
          trialDurationDays: 36500,
          licenseKey: newSub.licenseKey,
        };
      } else if (action === "EXPIRE") {
        const yesterdayIso = new Date(now - 86400000).toISOString();
        newSub = {
          ...existingSub,
          status: "EXPIRED",
          expiryDate: yesterdayIso,
        };
        newLicense = {
          ...(targetUser.userLicense || pData.settings?.license || {}),
          type: "TRIAL",
          startDate: new Date(now - 30 * 86400000).toISOString(),
          trialDurationDays: 1,
        };
      } else {
        const planMap: Record<string, { days: number; plan: string; status: "ACTIVE" | "TRIAL"; licType: "PRO" | "TRIAL" }> = {
          TRIAL_14: { days: 14, plan: "TRIAL", status: "TRIAL", licType: "TRIAL" },
          MONTHLY: { days: 30, plan: "MONTHLY", status: "ACTIVE", licType: "PRO" },
          QUARTERLY: { days: 90, plan: "QUARTERLY", status: "ACTIVE", licType: "PRO" },
          SEMI_ANNUAL: { days: 180, plan: "SEMI_ANNUAL", status: "ACTIVE", licType: "PRO" },
          ANNUAL: { days: 365, plan: "ANNUAL", status: "ACTIVE", licType: "PRO" },
          CUSTOM: {
            days: Math.min(3650, Math.max(1, Math.round(Number(customDays) || 30))),
            plan: "CUSTOM",
            status: "ACTIVE",
            licType: "PRO",
          },
        };
        const chosen = planMap[String(action || "MONTHLY")] || planMap.MONTHLY;
        const newExpiryIso = new Date(baseTime + chosen.days * 86400000).toISOString();
        newSub = {
          ...existingSub,
          plan: chosen.plan,
          status: chosen.status,
          startDate: existingSub.startDate || new Date(now).toISOString(),
          expiryDate: newExpiryIso,
          trialDurationDays: chosen.days,
          lastPaymentDate: chosen.status === "ACTIVE" ? new Date(now).toISOString() : existingSub.lastPaymentDate,
          lastPaymentProvider: chosen.status === "ACTIVE" ? "MANUAL" : existingSub.lastPaymentProvider,
          licenseKey: `VENDOR-${chosen.plan}-${Date.now().toString().slice(-4)}`,
        };
        newLicense = {
          type: chosen.licType,
          startDate: new Date(now).toISOString(),
          trialDurationDays: chosen.days,
          licenseKey: newSub.licenseKey,
        };
      }

      pUsers[idx] = {
        ...targetUser,
        userSubscription: newSub,
        userLicense: newLicense,
      };
      // Keep staff/cashier accounts in this tenant synced without losing any user or branch data
      pData.users = pUsers.map((u: any, i: number) => {
        if (i === idx || !u || typeof u !== "object") return u;
        if (String(u.role || "").toUpperCase() === "VENDOR") return u;
        if (u.userSubscription || u.userLicense) {
          return { ...u, userSubscription: newSub, userLicense: newLicense };
        }
        return u;
      });
      if (
        !pData.settings?.storeName ||
        String(pData.settings.storeName).toLowerCase() === String(targetUser.businessName || "").toLowerCase()
      ) {
        pData.settings = {
          ...(pData.settings || {}),
          subscription: newSub,
          license: newLicense,
        };
      }

      await writePartitionFileAtomic(safeBType, targetTenantId, pData);
      if (isMySQLConnected()) {
        await saveStoreSnapshotToMySQL(pData, safeBType, targetTenantId).catch(() => {});
      }
      storeCache.invalidate(`store:${targetTenantId}:${safeBType}`);

      broadcastUpdate({
        type: "store_updated",
        subType: "subscription_renewed",
        tenantId: targetTenantId,
        businessType: safeBType,
        userId: targetUser.id,
        username: targetUser.username,
        subscription: newSub,
      });

      res.json({ success: true, subscription: newSub });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kusasisha subscription ya mteja." });
    }
  });

  // Vendor Action: Edit / Reset a specific Business Owner's password (Vendor ONLY)
  app.post("/api/vendor/business-owners/update-password", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { userId, username, businessType, tenantId: rawTenantId, newPassword, requireChangeOnLogin } = req.body || {};
      if (!businessType || (!userId && !username)) {
        return res.status(400).json({ error: "Taarifa za mmiliki wa biashara zinahitajika." });
      }
      const cleanPassword = typeof newPassword === "string" ? newPassword.trim() : "";
      const pwdCheck = validateStrongPassword(cleanPassword, "sw");
      if (!pwdCheck.valid) {
        return res.status(400).json({ error: pwdCheck.error });
      }

      const safeBType = validateBusinessType(businessType, "RETAIL");
      const targetTenantId = validateTenantId(rawTenantId, DEFAULT_TENANT_ID);
      const pData = await loadAuthoritativePartitionStoreForWrite(safeBType, targetTenantId);
      if (!pData) {
        return res.status(404).json({ error: "Faili la biashara halijapatikana." });
      }

      const pUsers: any[] = Array.isArray(pData.users) ? pData.users : [];
      const idx = pUsers.findIndex(
        (u: any) =>
          (userId && String(u?.id) === String(userId)) ||
          (username && String(u?.username || "").toLowerCase() === String(username).toLowerCase())
      );

      if (idx < 0) {
        return res.status(404).json({ error: "Akaunti ya mmiliki wa biashara haijapatikana." });
      }

      const targetUser = pUsers[idx];
      if (String(targetUser?.role || "").toUpperCase() === "VENDOR" || String(targetUser?.username || "").toLowerCase() === "vendor") {
        return res.status(403).json({ error: "Huwezi kubadilisha neno la siri la akaunti ya Vendor kupitia sehemu hii." });
      }

      const hashedNewPassword = hashPassword(cleanPassword);
      const mustChange = Boolean(requireChangeOnLogin);

      pUsers[idx] = {
        ...targetUser,
        password: hashedNewPassword,
        requiresPasswordChange: mustChange,
      };
      pData.users = pUsers;

      await writePartitionFileAtomic(safeBType, targetTenantId, pData);
      if (isMySQLConnected()) {
        await Promise.all([
          saveStoreSnapshotToMySQL(pData, safeBType, targetTenantId).catch(() => {}),
          updateBusinessOwnerPasswordInMySQL(targetTenantId, safeBType, String(targetUser.id), hashedNewPassword, mustChange).catch(() => {}),
        ]);
      }
      storeCache.invalidate(`store:${targetTenantId}:${safeBType}`);

      broadcastUpdate({
        type: "store_updated",
        subType: "owner_password_updated",
        tenantId: targetTenantId,
        businessType: safeBType,
        userId: targetUser.id,
      });

      res.json({
        success: true,
        message: `Neno la siri la "${targetUser.name || targetUser.username}" limebadilishwa kikamilifu!`,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kubadilisha neno la siri la mmiliki." });
    }
  });

  // Vendor Action: Delete a specific Business Owner and their isolated tenant data (Vendor ONLY)
  async function handleDeleteBusinessOwner(req: express.Request, res: express.Response) {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { userId, username, businessType, tenantId: rawTenantId } = req.body || {};
      if (!businessType || (!userId && !username)) {
        return res.status(400).json({ error: "Taarifa za mmiliki wa biashara zinahitajika." });
      }

      const safeBType = validateBusinessType(businessType, "RETAIL");
      const targetTenantId = validateTenantId(rawTenantId, DEFAULT_TENANT_ID);
      const pData = await loadAuthoritativePartitionStoreForWrite(safeBType, targetTenantId);
      if (!pData) {
        return res.status(404).json({ error: "Faili la biashara halijapatikana." });
      }

      const pUsers: any[] = Array.isArray(pData.users) ? pData.users : [];
      const idx = pUsers.findIndex(
        (u: any) =>
          (userId && String(u?.id) === String(userId)) ||
          (username && String(u?.username || "").toLowerCase() === String(username).toLowerCase())
      );

      if (idx < 0) {
        return res.status(404).json({ error: "Akaunti ya mmiliki wa biashara haijapatikana." });
      }

      const targetUser = pUsers[idx];
      if (String(targetUser?.role || "").toUpperCase() === "VENDOR" || String(targetUser?.username || "").toLowerCase() === "vendor") {
        return res.status(403).json({ error: "Huwezi kufuta akaunti kuu ya Vendor." });
      }

      const remainingUsers = pUsers.filter((_, i) => i !== idx);
      const remainingOtherAdmins = remainingUsers.filter(
        (u: any) =>
          u &&
          String(u.role || "").toUpperCase() === "ADMIN" &&
          String(u.username || "").toLowerCase() !== "vendor"
      );

      let purgedTenant = false;
      if (targetTenantId !== DEFAULT_TENANT_ID && remainingOtherAdmins.length === 0) {
        // Isolated business tenant with no other admins: delete partition file and tenant directory cleanly
        const partitionFile = getPartitionFilePath(safeBType, targetTenantId);
        if (fs.existsSync(partitionFile)) {
          await fs.promises.unlink(partitionFile).catch(() => {});
        }
        // Check if tenant directory has any other partition files remaining
        const tenantDir = resolveConfinedTenantDir(targetTenantId);
        if (fs.existsSync(tenantDir)) {
          const remainingFiles = await fs.promises.readdir(tenantDir).catch(() => []);
          const hasOtherPartitions = remainingFiles.some((f) => f.startsWith("db_") && f.endsWith(".json"));
          if (!hasOtherPartitions) {
            await fs.promises.rm(tenantDir, { recursive: true, force: true }).catch(() => {});
            purgedTenant = true;
          }
        }
        if (isMySQLConnected()) {
          if (purgedTenant) {
            await deleteBusinessOwnerUserFromMySQL(targetTenantId, safeBType, String(targetUser.id), true).catch(() => {});
          } else {
            await resetMySQLDatabase(safeBType, targetTenantId).catch(() => {});
            await deleteBusinessOwnerUserFromMySQL(targetTenantId, safeBType, String(targetUser.id), false).catch(() => {});
          }
        }
      } else {
        // Default tenant or shared partition: remove only this owner record while keeping remaining data intact
        pData.users = remainingUsers;
        await writePartitionFileAtomic(safeBType, targetTenantId, pData);
        if (isMySQLConnected()) {
          await Promise.all([
            saveStoreSnapshotToMySQL(pData, safeBType, targetTenantId).catch(() => {}),
            deleteBusinessOwnerUserFromMySQL(targetTenantId, safeBType, String(targetUser.id), false).catch(() => {}),
          ]);
        }
      }

      storeCache.invalidate(`store:${targetTenantId}:${safeBType}`);
      dbStatusCache.clear();

      broadcastUpdate({
        type: "store_updated",
        subType: "owner_deleted",
        tenantId: targetTenantId,
        businessType: safeBType,
        userId: targetUser.id,
      });

      res.json({
        success: true,
        purgedTenant,
        message: `Mmiliki "${targetUser.businessName || targetUser.name || targetUser.username}" amefutwa kikamilifu kwenye mfumo.`,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kufuta mmiliki wa biashara." });
    }
  }

  app.post("/api/vendor/business-owners/delete", apiSensitiveLimiter, handleDeleteBusinessOwner);
  app.delete("/api/vendor/business-owners", apiSensitiveLimiter, handleDeleteBusinessOwner);

  // ==========================================
  // Platform Visitor Analytics (Continents & Tanzania 31 Regions / Mikoa)
  // ==========================================
  const VISITOR_LOGS_FILE = path.join(process.cwd(), "visitor_analytics.json");
  const ipGeoCache = new MemoryCache<{
    continent: string;
    countryCode: string;
    countryName: string;
    region: string;
    city: string;
  }>(2000);
  const recentVisitDedupeCache = new MemoryCache<boolean>(3000);

  const TANZANIA_OFFICIAL_REGIONS = [
    "Arusha",
    "Dar es Salaam",
    "Dodoma",
    "Geita",
    "Iringa",
    "Kagera",
    "Katavi",
    "Kigoma",
    "Kilimanjaro",
    "Lindi",
    "Manyara",
    "Mara",
    "Mbeya",
    "Mjini Magharibi (Zanzibar)",
    "Morogoro",
    "Mtwara",
    "Mwanza",
    "Njombe",
    "Pemba Kaskazini",
    "Pemba Kusini",
    "Pwani",
    "Rukwa",
    "Ruvuma",
    "Shinyanga",
    "Simiyu",
    "Singida",
    "Songwe",
    "Tabora",
    "Tanga",
    "Unguja Kaskazini",
    "Unguja Kusini",
  ] as const;

  const CONTINENT_META: Record<string, { labelSw: string; labelEn: string }> = {
    Africa: { labelSw: "Afrika", labelEn: "Africa" },
    Europe: { labelSw: "Ulaya", labelEn: "Europe" },
    Asia: { labelSw: "Asia", labelEn: "Asia" },
    "North America": { labelSw: "Amerika ya Kaskazini", labelEn: "North America" },
    "South America": { labelSw: "Amerika ya Kusini", labelEn: "South America" },
    Oceania: { labelSw: "Oceania / Australia", labelEn: "Oceania" },
  };

  const COUNTRY_TO_CONTINENT: Record<string, { continent: string; name: string }> = {
    TZ: { continent: "Africa", name: "Tanzania" },
    KE: { continent: "Africa", name: "Kenya" },
    UG: { continent: "Africa", name: "Uganda" },
    RW: { continent: "Africa", name: "Rwanda" },
    BI: { continent: "Africa", name: "Burundi" },
    CD: { continent: "Africa", name: "DR Congo" },
    ZM: { continent: "Africa", name: "Zambia" },
    MW: { continent: "Africa", name: "Malawi" },
    MZ: { continent: "Africa", name: "Mozambique" },
    ZA: { continent: "Africa", name: "South Africa" },
    NG: { continent: "Africa", name: "Nigeria" },
    GH: { continent: "Africa", name: "Ghana" },
    ET: { continent: "Africa", name: "Ethiopia" },
    EG: { continent: "Africa", name: "Egypt" },
    MA: { continent: "Africa", name: "Morocco" },
    SS: { continent: "Africa", name: "South Sudan" },
    SO: { continent: "Africa", name: "Somalia" },
    GB: { continent: "Europe", name: "United Kingdom" },
    DE: { continent: "Europe", name: "Germany" },
    FR: { continent: "Europe", name: "France" },
    NL: { continent: "Europe", name: "Netherlands" },
    IT: { continent: "Europe", name: "Italy" },
    ES: { continent: "Europe", name: "Spain" },
    SE: { continent: "Europe", name: "Sweden" },
    NO: { continent: "Europe", name: "Norway" },
    CH: { continent: "Europe", name: "Switzerland" },
    PL: { continent: "Europe", name: "Poland" },
    IE: { continent: "Europe", name: "Ireland" },
    BE: { continent: "Europe", name: "Belgium" },
    PT: { continent: "Europe", name: "Portugal" },
    US: { continent: "North America", name: "United States" },
    CA: { continent: "North America", name: "Canada" },
    MX: { continent: "North America", name: "Mexico" },
    BR: { continent: "South America", name: "Brazil" },
    AR: { continent: "South America", name: "Argentina" },
    CO: { continent: "South America", name: "Colombia" },
    CL: { continent: "South America", name: "Chile" },
    PE: { continent: "South America", name: "Peru" },
    CN: { continent: "Asia", name: "China" },
    IN: { continent: "Asia", name: "India" },
    AE: { continent: "Asia", name: "United Arab Emirates" },
    SA: { continent: "Asia", name: "Saudi Arabia" },
    OM: { continent: "Asia", name: "Oman" },
    QA: { continent: "Asia", name: "Qatar" },
    TR: { continent: "Asia", name: "Turkey" },
    JP: { continent: "Asia", name: "Japan" },
    KR: { continent: "Asia", name: "South Korea" },
    SG: { continent: "Asia", name: "Singapore" },
    MY: { continent: "Asia", name: "Malaysia" },
    ID: { continent: "Asia", name: "Indonesia" },
    PK: { continent: "Asia", name: "Pakistan" },
    AU: { continent: "Oceania", name: "Australia" },
    NZ: { continent: "Oceania", name: "New Zealand" },
  };

  function normalizeTanzaniaRegion(rawRegion?: string, rawCity?: string): string {
    const combined = `${rawRegion || ""} ${rawCity || ""}`.toLowerCase().trim();
    if (!combined) return "Dar es Salaam";

    const rules: Array<[RegExp, string]> = [
      [/dar\s*es\s*salaam|dsm|kinondoni|ilala|temeke|ubungo|kigamboni|kariakoo|sinza|mwenge|mikocheni|msasani|masaki|posta|tegeta|mbezi/i, "Dar es Salaam"],
      [/arusha|meru|monduli|karatu|ngorongoro|longido/i, "Arusha"],
      [/mwanza|nyamagana|ilemela|sengerema|magu|ukerewe|misungwi|kwimba/i, "Mwanza"],
      [/dodoma|kondoa|mpwapwa|kongwa|chamwino|bahi|chemba/i, "Dodoma"],
      [/mbeya|kyela|rungwe|tukuyu|chunya|mbarali/i, "Mbeya"],
      [/kilimanjaro|moshi|hai|rombo|same|mwanga|siha/i, "Kilimanjaro"],
      [/tanga|korogwe|lushoto|muheza|pangani|handeni|kilindi|mkinga/i, "Tanga"],
      [/morogoro|ifakara|kilombero|kilosa|mvomero|ulanga|gairo|malinyi/i, "Morogoro"],
      [/mjini\s*magharibi|zanzibar\s*urban|zanzibar\s*west|stone\s*town|zanzibar\s*city|\bzanzibar\b/i, "Mjini Magharibi (Zanzibar)"],
      [/unguja\s*kaskazini|zanzibar\s*north|nungwi|kendwa/i, "Unguja Kaskazini"],
      [/unguja\s*kusini|zanzibar\s*south|zanzibar\s*central|paje|jambiani/i, "Unguja Kusini"],
      [/pemba\s*kaskazini|pemba\s*north|wete|micheweni/i, "Pemba Kaskazini"],
      [/pemba\s*kusini|pemba\s*south|chake\s*chake|mkoani/i, "Pemba Kusini"],
      [/kagera|bukoba|muleba|karagwe|biharamulo|ngara|missenyi|kyerwa/i, "Kagera"],
      [/mara|musoma|tarime|bunda|serengeti|rorya|butiama/i, "Mara"],
      [/tabora|nzega|igunga|uyui|urambo|sikonge|kaliua/i, "Tabora"],
      [/shinyanga|kahama|kishapu/i, "Shinyanga"],
      [/iringa|mafinga|mufindi|kilolo/i, "Iringa"],
      [/njombe|makambako|ludewa|makete|wanging'?ombe/i, "Njombe"],
      [/ruvuma|songea|tunduru|mbinga|namtumbo|nyasa/i, "Ruvuma"],
      [/mtwara|masasi|newala|tandahimba|nanyumbu/i, "Mtwara"],
      [/lindi|kilwa|nachingwea|ruangwa|liwale/i, "Lindi"],
      [/pwani|coast|kibaha|bagamoyo|mkuranga|kisarawe|rufiji|mafia|chalinze/i, "Pwani"],
      [/kigoma|kasulu|kibondo|kakonko|uvinza|buhigwe/i, "Kigoma"],
      [/geita|chato|bukombe|mbogwe|nyang'?hwale/i, "Geita"],
      [/simiyu|bariadi|maswa|meatu|itilima|busega/i, "Simiyu"],
      [/manyara|babati|hanang|mbulu|kiteto|simanjiro/i, "Manyara"],
      [/singida|manyoni|iramba|ikungi|mkalama/i, "Singida"],
      [/rukwa|sumbawanga|nkasi|kalambo/i, "Rukwa"],
      [/katavi|mpanda|mlele|tanganyika/i, "Katavi"],
      [/songwe|vwawa|mbozi|tunduma|ileje|momba/i, "Songwe"],
    ];

    for (const [regex, canonical] of rules) {
      if (regex.test(combined)) return canonical;
    }

    // Match direct region name prefix if provided
    const cleanRaw = String(rawRegion || "").trim();
    if (cleanRaw) {
      const matched = TANZANIA_OFFICIAL_REGIONS.find(
        (r) => r.toLowerCase().includes(cleanRaw.toLowerCase()) || cleanRaw.toLowerCase().includes(r.toLowerCase())
      );
      if (matched) return matched;
    }

    return "Dar es Salaam";
  }

  function extractClientIp(req: express.Request): string {
    const cfIp = String(req.headers["cf-connecting-ip"] || "").trim();
    const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const realIp = String(req.headers["x-real-ip"] || "").trim();
    const raw = cfIp || xff || realIp || req.ip || req.socket?.remoteAddress || "";
    return raw.replace(/^::ffff:/i, "").trim();
  }

  function isPublicRoutableIp(ip: string): boolean {
    if (!ip) return false;
    // Strict IPv4 validation
    const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (ipv4Match) {
      const [a, b, c, d] = ipv4Match.slice(1).map(Number);
      if ([a, b, c, d].some((n) => n < 0 || n > 255)) return false;
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
      if (a === 192 && b === 168) return false;
      if (a === 100 && b >= 64 && b <= 127) return false;
      if (a >= 224) return false;
      return true;
    }
    // Strict IPv6 validation (exclude loopback, link-local, unique local)
    if (/^[0-9a-fA-F:]{2,45}$/.test(ip) && ip.includes(":")) {
      const lower = ip.toLowerCase();
      if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
        return false;
      }
      return true;
    }
    return false;
  }

  function inferGeoFromTimezoneAndLanguage(timezone?: string, language?: string) {
    const tz = String(timezone || "").trim();
    const lang = String(language || "").toLowerCase();
    if (tz === "Africa/Dar_es_Salaam" || lang.startsWith("sw-tz") || lang === "sw") {
      return {
        continent: "Africa",
        countryCode: "TZ",
        countryName: "Tanzania",
        region: "Dar es Salaam",
        city: "Dar es Salaam",
      };
    }
    if (tz === "Africa/Nairobi") {
      return { continent: "Africa", countryCode: "KE", countryName: "Kenya", region: "Nairobi", city: "Nairobi" };
    }
    if (tz === "Africa/Kampala") {
      return { continent: "Africa", countryCode: "UG", countryName: "Uganda", region: "Central", city: "Kampala" };
    }
    if (tz.startsWith("Africa/")) {
      return { continent: "Africa", countryCode: "TZ", countryName: "Tanzania", region: "Dar es Salaam", city: tz.split("/")[1]?.replace(/_/g, " ") || "" };
    }
    if (tz.startsWith("Europe/")) {
      return { continent: "Europe", countryCode: "EU", countryName: "Europe", region: "", city: tz.split("/")[1]?.replace(/_/g, " ") || "" };
    }
    if (tz.startsWith("Asia/")) {
      return { continent: "Asia", countryCode: "AS", countryName: "Asia", region: "", city: tz.split("/")[1]?.replace(/_/g, " ") || "" };
    }
    if (tz.startsWith("America/")) {
      const southCities = ["Sao_Paulo", "Buenos_Aires", "Bogota", "Lima", "Santiago", "Caracas", "Montevideo", "La_Paz", "Quito"];
      const isSouth = southCities.some((c) => tz.includes(c));
      return {
        continent: isSouth ? "South America" : "North America",
        countryCode: isSouth ? "BR" : "US",
        countryName: isSouth ? "South America" : "United States",
        region: "",
        city: tz.split("/")[1]?.replace(/_/g, " ") || "",
      };
    }
    if (tz.startsWith("Australia/") || tz.startsWith("Pacific/")) {
      return { continent: "Oceania", countryCode: "AU", countryName: "Australia", region: "", city: tz.split("/")[1]?.replace(/_/g, " ") || "" };
    }
    return { continent: "Africa", countryCode: "TZ", countryName: "Tanzania", region: "Dar es Salaam", city: "Dar es Salaam" };
  }

  async function resolveVisitorGeo(req: express.Request, timezone?: string, language?: string) {
    // 1. Check trusted CDN/Reverse-Proxy geo headers first (Cloudflare, GCP/AppEngine, Vercel, Nginx GeoIP)
    const headerCountry = String(
      req.headers["cf-ipcountry"] ||
      req.headers["x-appengine-country"] ||
      req.headers["x-vercel-ip-country"] ||
      req.headers["x-geo-country"] ||
      ""
    ).trim().toUpperCase();
    const headerRegion = String(
      req.headers["cf-region"] ||
      req.headers["x-appengine-region"] ||
      req.headers["x-vercel-ip-country-region"] ||
      req.headers["x-geo-region"] ||
      ""
    ).trim();
    const headerCity = String(
      req.headers["cf-ipcity"] ||
      req.headers["x-appengine-city"] ||
      req.headers["x-vercel-ip-city"] ||
      req.headers["x-geo-city"] ||
      ""
    ).trim();

    const ip = extractClientIp(req);

    // 2. If we have a valid public IP, check cache or query allowlisted ipwho.is API (strictly validated IP only)
    if (isPublicRoutableIp(ip)) {
      const cached = ipGeoCache.get(ip);
      if (cached) {
        return cached.value;
      }
      try {
        const lookupUrl = `https://ipwho.is/${encodeURIComponent(ip)}`;
        const geoRes = await fetchWithTimeout(lookupUrl, {
          method: "GET",
          headers: { Accept: "application/json" },
        }, 3000);
        if (geoRes.ok) {
          const geoJson: any = await geoRes.json().catch(() => null);
          if (geoJson && geoJson.success !== false && geoJson.country) {
            const rawContinent = String(geoJson.continent || "").trim();
            const normalizedContinent = CONTINENT_META[rawContinent]
              ? rawContinent
              : (COUNTRY_TO_CONTINENT[String(geoJson.country_code || "").toUpperCase()]?.continent || "Africa");
            const resolved = {
              continent: normalizedContinent,
              countryCode: String(geoJson.country_code || headerCountry || "").toUpperCase().slice(0, 10),
              countryName: String(geoJson.country || "").trim().slice(0, 100),
              region: String(geoJson.region || headerRegion || "").trim().slice(0, 100),
              city: String(geoJson.city || headerCity || "").trim().slice(0, 100),
            };
            ipGeoCache.set(ip, resolved, 24 * 60 * 60 * 1000);
            return resolved;
          }
        }
      } catch {
        // Silent graceful fallback to headers / timezone
      }
    }

    // 3. Fallback to reverse-proxy headers if valid 2-letter country code was provided
    if (headerCountry && /^[A-Z]{2}$/.test(headerCountry) && headerCountry !== "XX" && headerCountry !== "ZZ") {
      const mapped = COUNTRY_TO_CONTINENT[headerCountry];
      return {
        continent: mapped?.continent || "Africa",
        countryCode: headerCountry,
        countryName: mapped?.name || headerCountry,
        region: headerRegion,
        city: headerCity,
      };
    }

    // 4. Local/LAN fallback using browser timezone & language
    return inferGeoFromTimezoneAndLanguage(timezone, language);
  }

  async function readVisitorLogsFromFile(): Promise<VisitorLogRow[]> {
    try {
      if (fs.existsSync(VISITOR_LOGS_FILE)) {
        const raw = await fs.promises.readFile(VISITOR_LOGS_FILE, "utf-8");
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return parsed;
        }
      }
    } catch {}
    return [];
  }

  async function appendVisitorLogToFile(row: VisitorLogRow): Promise<void> {
    try {
      const list = await readVisitorLogsFromFile();
      list.unshift(row);
      await writeJsonAtomic(VISITOR_LOGS_FILE, list.slice(0, 15000));
    } catch (e) {
      console.warn("[Visitor Analytics] Failed to write visitor_analytics.json:", e);
    }
  }

  function detectDeviceType(userAgent: string, screenWidth?: number): "desktop" | "mobile" | "tablet" {
    const ua = String(userAgent || "").toLowerCase();
    if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) return "tablet";
    if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) return "mobile";
    if (typeof screenWidth === "number" && screenWidth > 0) {
      if (screenWidth < 768) return "mobile";
      if (screenWidth < 1024) return "tablet";
    }
    return "desktop";
  }

  // Public lightweight visit tracker (called once per browser session when opening Landing / App)
  app.post("/api/analytics/visit", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const pagePath = String(body.path || "/").slice(0, 180).replace(/[^\w\-\/\.\?\=\&]/g, "") || "/";
      const timezone = String(body.timezone || "").slice(0, 64);
      const language = String(body.language || req.headers["accept-language"] || "").split(",")[0].trim().slice(0, 24);
      const referrer = String(body.referrer || req.headers.referer || "").slice(0, 200);
      const screenWidth = Number(body.screenWidth || 0) || 0;
      const ua = String(req.headers["user-agent"] || "");
      const ip = extractClientIp(req);
      const clientKey = String(body.sessionKey || "").slice(0, 64);

      const visitorHash = crypto
        .createHash("sha256")
        .update(`${ip || "local"}|${ua.slice(0, 80)}|${clientKey || "anon"}`)
        .digest("hex")
        .slice(0, 24);

      // Deduplicate identical visitor + path hits within 10 minutes
      const dedupeKey = `${visitorHash}:${pagePath}`;
      if (recentVisitDedupeCache.get(dedupeKey)) {
        return res.json({ tracked: false, deduplicated: true });
      }
      recentVisitDedupeCache.set(dedupeKey, true, 10 * 60 * 1000);

      const geo = await resolveVisitorGeo(req, timezone, language);
      const isTanzania = geo.countryCode === "TZ" || geo.countryName.toLowerCase().includes("tanzania");
      const tanzaniaRegion = isTanzania ? normalizeTanzaniaRegion(geo.region, geo.city) : null;

      const row: VisitorLogRow = {
        id: `vis_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`,
        visitorHash,
        visitedAt: new Date().toISOString(),
        continent: geo.continent || "Africa",
        countryCode: geo.countryCode || (isTanzania ? "TZ" : ""),
        countryName: geo.countryName || (isTanzania ? "Tanzania" : "Unknown"),
        region: geo.region || (tanzaniaRegion || ""),
        city: geo.city || "",
        isTanzania,
        tanzaniaRegion,
        pagePath,
        deviceType: detectDeviceType(ua, screenWidth),
        referrer: referrer || undefined,
        timezone: timezone || undefined,
        language: language || undefined,
      };

      await appendVisitorLogToFile(row);
      if (isMySQLConnected()) {
        insertVisitorLogToMySQL(row).catch(() => {});
      }

      res.json({ tracked: true, continent: row.continent, country: row.countryName, tanzaniaRegion: row.tanzaniaRegion });
    } catch (e: any) {
      res.status(200).json({ tracked: false });
    }
  });

  // Vendor-only Visitor Analytics Dashboard endpoint (Continents + Tanzania Regions / Mikoa + Date Range)
  app.get("/api/vendor/visitor-analytics", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const rawStart = typeof req.query.startDate === "string" ? req.query.startDate.trim() : "";
      const rawEnd = typeof req.query.endDate === "string" ? req.query.endDate.trim() : "";
      const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : undefined;
      const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : undefined;

      let rows: VisitorLogRow[] | null = null;
      if (isMySQLConnected()) {
        rows = await queryVisitorLogsFromMySQL(startDate, endDate, 15000);
      }
      if (!rows || rows.length === 0) {
        const fileRows = await readVisitorLogsFromFile();
        const startMs = startDate ? new Date(`${startDate}T00:00:00.000Z`).getTime() : null;
        const endMs = endDate ? new Date(`${endDate}T23:59:59.999Z`).getTime() : null;
        rows = fileRows.filter((r) => {
          const ts = new Date(r.visitedAt).getTime();
          if (Number.isNaN(ts)) return false;
          if (startMs !== null && ts < startMs) return false;
          if (endMs !== null && ts > endMs) return false;
          return true;
        });
      }

      const uniqueAll = new Set<string>();
      const continentMap = new Map<string, { visits: number; unique: Set<string> }>();
      for (const cKey of Object.keys(CONTINENT_META)) {
        continentMap.set(cKey, { visits: 0, unique: new Set() });
      }
      const countryMap = new Map<string, { countryCode: string; countryName: string; continent: string; visits: number; unique: Set<string> }>();
      const tzRegionMap = new Map<string, { visits: number; unique: Set<string>; cities: Set<string> }>();
      for (const reg of TANZANIA_OFFICIAL_REGIONS) {
        tzRegionMap.set(reg, { visits: 0, unique: new Set(), cities: new Set() });
      }
      const dailyMap = new Map<string, { date: string; total: number; tanzania: number; international: number }>();
      const byDevice = { desktop: 0, mobile: 0, tablet: 0 };

      let tanzaniaVisits = 0;
      let internationalVisits = 0;

      for (const r of rows) {
        const vHash = r.visitorHash || r.id;
        uniqueAll.add(vHash);

        const cont = CONTINENT_META[r.continent] ? r.continent : "Africa";
        const cEntry = continentMap.get(cont) || { visits: 0, unique: new Set<string>() };
        cEntry.visits += 1;
        cEntry.unique.add(vHash);
        continentMap.set(cont, cEntry);

        const cCode = (r.countryCode || (r.isTanzania ? "TZ" : "UN")).toUpperCase();
        const cName = r.countryName || (r.isTanzania ? "Tanzania" : "Unknown");
        const countryEntry = countryMap.get(cCode) || {
          countryCode: cCode,
          countryName: cName,
          continent: cont,
          visits: 0,
          unique: new Set<string>(),
        };
        countryEntry.visits += 1;
        countryEntry.unique.add(vHash);
        countryMap.set(cCode, countryEntry);

        const isTz = Boolean(r.isTanzania || cCode === "TZ" || cName.toLowerCase().includes("tanzania"));
        if (isTz) {
          tanzaniaVisits += 1;
          const tzReg = r.tanzaniaRegion && tzRegionMap.has(r.tanzaniaRegion)
            ? r.tanzaniaRegion
            : normalizeTanzaniaRegion(r.region, r.city);
          const regEntry = tzRegionMap.get(tzReg) || { visits: 0, unique: new Set<string>(), cities: new Set<string>() };
          regEntry.visits += 1;
          regEntry.unique.add(vHash);
          if (r.city) regEntry.cities.add(r.city);
          tzRegionMap.set(tzReg, regEntry);
        } else {
          internationalVisits += 1;
        }

        const dateKey = String(r.visitedAt || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
        const dEntry = dailyMap.get(dateKey) || { date: dateKey, total: 0, tanzania: 0, international: 0 };
        dEntry.total += 1;
        if (isTz) dEntry.tanzania += 1;
        else dEntry.international += 1;
        dailyMap.set(dateKey, dEntry);

        if (r.deviceType === "mobile") byDevice.mobile += 1;
        else if (r.deviceType === "tablet") byDevice.tablet += 1;
        else byDevice.desktop += 1;
      }

      const totalVisits = rows.length;
      const byContinent = Array.from(continentMap.entries())
        .map(([continent, info]) => ({
          continent,
          labelSw: CONTINENT_META[continent]?.labelSw || continent,
          labelEn: CONTINENT_META[continent]?.labelEn || continent,
          visits: info.visits,
          uniqueVisitors: info.unique.size,
          percentage: totalVisits > 0 ? Math.round((info.visits / totalVisits) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.visits - a.visits);

      const topCountries = Array.from(countryMap.values())
        .map((c) => ({
          countryCode: c.countryCode,
          countryName: c.countryName,
          continent: c.continent,
          visits: c.visits,
          uniqueVisitors: c.unique.size,
          percentage: totalVisits > 0 ? Math.round((c.visits / totalVisits) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.visits - a.visits)
        .slice(0, 25);

      const allTanzaniaRegions = Array.from(tzRegionMap.entries())
        .map(([region, info]) => ({
          region,
          visits: info.visits,
          uniqueVisitors: info.unique.size,
          percentage: tanzaniaVisits > 0 ? Math.round((info.visits / tanzaniaVisits) * 1000) / 10 : 0,
          cities: Array.from(info.cities).slice(0, 5),
        }))
        .sort((a, b) => b.visits - a.visits || a.region.localeCompare(b.region));

      const visitedTanzaniaRegions = allTanzaniaRegions.filter((r) => r.visits > 0);

      const dailyTrend = Array.from(dailyMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-60);

      const recentVisits = rows.slice(0, 50).map((r) => ({
        id: r.id,
        visitorId: r.visitorHash.slice(0, 8),
        visitedAt: r.visitedAt,
        continent: r.continent,
        countryCode: r.countryCode,
        countryName: r.countryName,
        region: r.isTanzania ? (r.tanzaniaRegion || r.region || "Dar es Salaam") : r.region,
        city: r.city,
        isTanzania: r.isTanzania,
        pagePath: r.pagePath,
        deviceType: r.deviceType,
      }));

      res.json({
        summary: {
          totalVisits,
          uniqueVisitors: uniqueAll.size,
          tanzaniaVisits,
          internationalVisits,
          activeContinents: byContinent.filter((c) => c.visits > 0).length,
          activeTanzaniaRegions: visitedTanzaniaRegions.length,
          totalTanzaniaRegions: TANZANIA_OFFICIAL_REGIONS.length,
        },
        byContinent,
        topCountries,
        tanzaniaRegions: visitedTanzaniaRegions,
        allTanzaniaRegions,
        dailyTrend,
        byDevice,
        recentVisits,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kupakia takwimu za watembeleaji." });
    }
  });

  // Load store data with strict tenantId + businessType partitioning, in-memory cache, ETag 304, and optional field projection
  app.get("/api/store", async (req, res) => {
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
    if (!tenantId) return;
    const bType = validateBusinessType(req.query.bType, 'RETAIL');
    const fieldsParam = typeof req.query.fields === "string" ? req.query.fields : undefined;
    const liteMode = req.query.lite === "true";
    res.setHeader("Content-Type", "application/json");

    try {
      const fullStore = await loadCachedPartitionStore(bType, tenantId);
      const cacheEntry = storeCache.get(`store:${tenantId}:${bType}`);

      if (!fieldsParam && !liteMode && cacheEntry) {
        res.setHeader("ETag", cacheEntry.etag);
        res.setHeader("Cache-Control", "no-cache");
        if (req.headers["if-none-match"] === cacheEntry.etag) {
          return res.status(304).end();
        }
      }

      const payload = (fieldsParam || liteMode)
        ? projectStoreResponse(fullStore, fieldsParam, liteMode)
        : fullStore;

      return res.json(payload);
    } catch (error: any) {
      console.error("Error reading store from server storage:", error);
      return res.status(500).json({ error: "Failed to read database from server" });
    }
  });

  // Save/Update store data strictly scoped to authorized tenantId + businessType
  app.post("/api/store", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: false });
    if (!tenantId) return;
    const bType = validateBusinessType(req.query.bType || req.body?.settings?.businessType, 'RETAIL');
    const sourceClientId = typeof req.headers["x-client-id"] === "string" ? req.headers["x-client-id"] : undefined;
    res.setHeader("Content-Type", "application/json");
    try {
      const data = req.body;
      if (!data || typeof data !== "object") {
        return res.status(400).json({ error: "Invalid store payload" });
      }

      // Cross-tenant contamination guard: reject payloads carrying a different tenantId in settings
      const payloadSettingsTenant =
        data.settings && typeof data.settings === "object" && typeof data.settings.tenantId === "string"
          ? data.settings.tenantId.trim()
          : "";
      if (payloadSettingsTenant && payloadSettingsTenant !== tenantId && !isVendorSession(authUser)) {
        return res.status(403).json({ error: "Cross-tenant store payload rejected." });
      }

      const vendorCaller = isVendorSession(authUser);
      const deletedUserIdsHeader = typeof req.headers["x-deleted-user-ids"] === "string" ? req.headers["x-deleted-user-ids"] : "";
      const deletedUserIds = new Set(
        deletedUserIdsHeader
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      );
      const branchExplicitlyEdited = req.headers["x-branch-edited"] === "1";

      // When writing to the default partition, strip any user explicitly stamped with a foreign ten_* tenantId
      const cleanedIncomingUsers = Array.isArray(data.users)
        ? data.users.filter((u: any) => {
            if (!u || typeof u !== "object") return false;
            if (tenantId === DEFAULT_TENANT_ID && typeof u.tenantId === "string" && u.tenantId.trim() && u.tenantId.trim() !== DEFAULT_TENANT_ID) {
              return false;
            }
            return true;
          })
        : data.users;

      const existingStore = await loadAuthoritativePartitionStoreForWrite(bType, tenantId);
      let mergedInput = { ...data, users: cleanedIncomingUsers };

      if (existingStore && typeof existingStore === "object") {
        const mergedUsers = mergeUsersPreservingExisting(
          existingStore.users,
          cleanedIncomingUsers,
          deletedUserIds,
          vendorCaller
        );
        const existingSettings = existingStore.settings && typeof existingStore.settings === "object" ? existingStore.settings : {};
        const incomingSettings = data.settings && typeof data.settings === "object" ? data.settings : {};
        // Strictly reject foreign or untagged leaked branches before merging
        const foreignBranchIds = Array.isArray(incomingSettings.branches)
          ? await collectForeignBranchIds(tenantId)
          : new Set<string>();
        const cleanedIncomingBranches = filterIncomingBranchesForTenant(
          incomingSettings.branches,
          tenantId,
          existingSettings.branches,
          foreignBranchIds
        );
        const safeBranches = pickRicherBranches(
          existingSettings.branches,
          cleanedIncomingBranches,
          branchExplicitlyEdited
        );
        const safeActiveBranchId =
          safeBranches && safeBranches.length > 0
            ? (safeBranches.some((b: any) => b?.id === incomingSettings.activeBranchId)
                ? incomingSettings.activeBranchId
                : (safeBranches.some((b: any) => b?.id === existingSettings.activeBranchId)
                    ? existingSettings.activeBranchId
                    : safeBranches[0].id))
            : (incomingSettings.activeBranchId || existingSettings.activeBranchId);
        const safeSubscription = pickAuthoritativeSubscription(
          existingSettings.subscription,
          incomingSettings.subscription,
          vendorCaller
        );
        const keepExistingLicense =
          !vendorCaller &&
          isNewerActiveSubscription(existingSettings.subscription, incomingSettings.subscription) &&
          existingSettings.license;

        mergedInput = {
          ...data,
          users: mergedUsers,
          settings: {
            ...existingSettings,
            ...incomingSettings,
            tenantId,
            ...(safeBranches ? { branches: safeBranches } : {}),
            ...(safeActiveBranchId ? { activeBranchId: safeActiveBranchId } : {}),
            ...(safeSubscription ? { subscription: safeSubscription } : {}),
            ...(keepExistingLicense ? { license: existingSettings.license } : {}),
          },
        };
      }

      const sanitized = sanitizeServerStore(mergedInput, bType, tenantId);
      const cacheEntry = storeCache.set(`store:${tenantId}:${bType}`, sanitized, 30000);
      dbStatusCache.clear();

      const [, savedSnapshot] = await Promise.all([
        writePartitionFileAtomic(bType, tenantId, sanitized),
        isMySQLConnected() ? saveStoreSnapshotToMySQL(sanitized, bType, tenantId) : Promise.resolve(false),
      ]);

      if (isMySQLConnected()) {
        backgroundQueue.enqueue({
          name: `mysql_relational_sync_${tenantId}_${bType}`,
          dedupeKey: `mysql_relational_sync_${tenantId}_${bType}`,
          maxRetries: 2,
          handler: async () => {
            await syncRelationalTablesOnly(sanitized, bType, tenantId);
            dbStatusCache.clear();
            return { tenantId, businessType: bType, syncedAt: new Date().toISOString() };
          },
        });
      }

      res.setHeader("ETag", cacheEntry.etag);
      res.json({ success: true, mysql: savedSnapshot, tenantId, businessType: bType, etag: cacheEntry.etag });

      broadcastUpdate({
        type: "store_updated",
        tenantId,
        businessType: bType,
        sourceClientId,
        etag: cacheEntry.etag,
      });

      if (existingStore && typeof existingStore === "object") {
        detectAndBroadcastNewSales({
          prevSales: existingStore.sales,
          nextSales: sanitized.sales,
          tenantId,
          businessType: bType,
          currency: sanitized.settings?.currency || "TZS",
          sourceClientId,
        });
      }
    } catch (error: any) {
      console.error("Error writing database storage:", error);
      res.status(500).json({ error: "Failed to save database on server" });
    }
  });

  // Reconcile & merge offline client mutations safely with current server partition + MySQL
  app.post("/api/store/sync-offline", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: false });
    if (!tenantId) return;
    const bodyObj = req.body && typeof req.body === "object" ? req.body : {};
    const incomingData =
      bodyObj.data && typeof bodyObj.data === "object"
        ? bodyObj.data
        : bodyObj.clientData && typeof bodyObj.clientData === "object"
          ? bodyObj.clientData
          : bodyObj;

    if (!incomingData || typeof incomingData !== "object") {
      return res.status(400).json({ error: "Invalid offline sync payload" });
    }

    const incomingSettingsTenant =
      incomingData.settings && typeof incomingData.settings === "object" && typeof incomingData.settings.tenantId === "string"
        ? incomingData.settings.tenantId.trim()
        : "";
    if (incomingSettingsTenant && incomingSettingsTenant !== tenantId && !isVendorSession(authUser)) {
      return res.status(403).json({ error: "Cross-tenant offline sync payload rejected." });
    }

    const bType = validateBusinessType(
      req.query.bType || bodyObj.bType || bodyObj.businessType || incomingData?.settings?.businessType,
      "RETAIL"
    );
    const deletedIds: Record<string, string[]> =
      bodyObj.deletedIds && typeof bodyObj.deletedIds === "object" ? bodyObj.deletedIds : {};
    const sourceClientId = typeof req.headers["x-client-id"] === "string" ? req.headers["x-client-id"] : undefined;
    const vendorCaller = isVendorSession(authUser);

    res.setHeader("Content-Type", "application/json");
    try {
      const serverStore = await loadCachedPartitionStore(bType, tenantId);

      const mergeEntityArrays = (serverArr: any, clientArr: any, deletedList?: string[], sortByDateField?: string) => {
        const sList = Array.isArray(serverArr) ? serverArr : [];
        const cList = Array.isArray(clientArr) ? clientArr : [];
        const deletedSet = new Set((Array.isArray(deletedList) ? deletedList : []).map((x) => String(x)));
        const mergedMap = new Map<string, any>();
        const unkeyed: any[] = [];

        for (const item of sList) {
          if (!item || typeof item !== "object") continue;
          const id = item.id !== undefined && item.id !== null ? String(item.id) : "";
          if (id) {
            if (!deletedSet.has(id)) {
              mergedMap.set(id, item);
            }
          } else {
            unkeyed.push(item);
          }
        }

        for (const item of cList) {
          if (!item || typeof item !== "object") continue;
          const id = item.id !== undefined && item.id !== null ? String(item.id) : "";
          if (id) {
            if (!deletedSet.has(id)) {
              const existing = mergedMap.get(id);
              mergedMap.set(id, existing ? { ...existing, ...item } : item);
            }
          } else {
            unkeyed.push(item);
          }
        }

        const result = [...Array.from(mergedMap.values()), ...unkeyed];
        if (sortByDateField) {
          result.sort((a, b) => {
            const ta = a?.[sortByDateField] ? new Date(a[sortByDateField]).getTime() : 0;
            const tb = b?.[sortByDateField] ? new Date(b[sortByDateField]).getTime() : 0;
            return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
          });
        }
        return result;
      };

      // Protect server password hashes, subscriptions, licenses, and VENDOR isolation when merging users
      const serverUsers: any[] = Array.isArray(serverStore?.users) ? serverStore.users : [];
      const clientUsers: any[] = Array.isArray(incomingData.users) ? incomingData.users : [];
      const deletedUserIds = new Set((Array.isArray(deletedIds.users) ? deletedIds.users : []).map((x) => String(x)));
      const mergedUsersMap = new Map<string, any>();

      for (const su of serverUsers) {
        if (!su || typeof su !== "object") continue;
        const id = String(su.id || "");
        if (!id || deletedUserIds.has(id)) continue;
        mergedUsersMap.set(id, { ...su, tenantId });
      }

      for (const cu of clientUsers) {
        if (!cu || typeof cu !== "object") continue;
        const cuId = String(cu.id || "");
        const cuUsername = String(cu.username || "").toLowerCase().trim();
        const isVendorTarget = String(cu.role || "").toUpperCase() === "VENDOR" || cuUsername === "vendor";
        if (isVendorTarget && (tenantId !== DEFAULT_TENANT_ID || !vendorCaller)) {
          continue;
        }
        if (!cuId || deletedUserIds.has(cuId)) continue;

        const existingById = mergedUsersMap.get(cuId);
        const existingByName =
          existingById ||
          Array.from(mergedUsersMap.values()).find(
            (u) => String(u?.username || "").toLowerCase().trim() === cuUsername && cuUsername !== ""
          );

        if (existingByName) {
          const targetId = String(existingByName.id || cuId);
          const incomingPass = typeof cu.password === "string" ? cu.password : "";
          const hasRealNewPassword =
            incomingPass.length > 0 &&
            incomingPass !== "__OFFLINE_VERIFIED__" &&
            incomingPass !== existingByName.password;
          const nextPassword = hasRealNewPassword
            ? incomingPass.startsWith("scrypt$")
              ? incomingPass
              : hashPassword(incomingPass)
            : existingByName.password;

          mergedUsersMap.set(targetId, {
            ...existingByName,
            ...cu,
            id: targetId,
            tenantId,
            password: nextPassword,
            ...(vendorCaller
              ? {}
              : {
                  userSubscription: existingByName.userSubscription ?? cu.userSubscription,
                  userLicense: existingByName.userLicense ?? cu.userLicense,
                }),
          });
        } else {
          const rawPass = typeof cu.password === "string" && cu.password !== "__OFFLINE_VERIFIED__" ? cu.password : "";
          const safePass = rawPass
            ? rawPass.startsWith("scrypt$")
              ? rawPass
              : hashPassword(rawPass)
            : hashPassword("1234");
          mergedUsersMap.set(cuId, {
            ...cu,
            id: cuId,
            tenantId,
            password: safePass,
          });
        }
      }

      const serverSettings = serverStore?.settings && typeof serverStore.settings === "object" ? serverStore.settings : {};
      const clientSettings = incomingData.settings && typeof incomingData.settings === "object" ? incomingData.settings : {};
      const foreignOfflineBranchIds = Array.isArray(clientSettings.branches)
        ? await collectForeignBranchIds(tenantId)
        : new Set<string>();
      const cleanedClientBranches = filterIncomingBranchesForTenant(
        clientSettings.branches,
        tenantId,
        serverSettings.branches,
        foreignOfflineBranchIds
      );
      const safeOfflineBranches = pickRicherBranches(
        serverSettings.branches,
        cleanedClientBranches,
        req.headers["x-branch-edited"] === "1"
      );
      const safeOfflineActiveBranchId =
        safeOfflineBranches && safeOfflineBranches.length > 0
          ? (safeOfflineBranches.some((b: any) => b?.id === clientSettings.activeBranchId)
              ? clientSettings.activeBranchId
              : (safeOfflineBranches.some((b: any) => b?.id === serverSettings.activeBranchId)
                  ? serverSettings.activeBranchId
                  : safeOfflineBranches[0].id))
          : (serverSettings.activeBranchId || clientSettings.activeBranchId);
      const mergedSettings: Record<string, any> = {
        ...serverSettings,
        ...clientSettings,
        ...(safeOfflineBranches ? { branches: safeOfflineBranches } : {}),
        ...(safeOfflineActiveBranchId ? { activeBranchId: safeOfflineActiveBranchId } : {}),
        tenantId,
        businessType: bType,
      };
      if (!(vendorCaller && tenantId === DEFAULT_TENANT_ID)) {
        if (serverSettings.subscription) mergedSettings.subscription = serverSettings.subscription;
        if (serverSettings.license) mergedSettings.license = serverSettings.license;
        if (serverSettings.daliPayConfig) mergedSettings.daliPayConfig = serverSettings.daliPayConfig;
        if (serverSettings.subscriptionPricing) mergedSettings.subscriptionPricing = serverSettings.subscriptionPricing;
        if (serverSettings.defaultTrialDays !== undefined) mergedSettings.defaultTrialDays = serverSettings.defaultTrialDays;
      }

      const mergedRaw = {
        ...serverStore,
        ...incomingData,
        users: Array.from(mergedUsersMap.values()),
        products: mergeEntityArrays(serverStore?.products, incomingData.products, deletedIds.products),
        categories: mergeEntityArrays(serverStore?.categories, incomingData.categories, deletedIds.categories),
        units: mergeEntityArrays(serverStore?.units, incomingData.units, deletedIds.units),
        sales: mergeEntityArrays(serverStore?.sales, incomingData.sales, deletedIds.sales, "date"),
        customers: mergeEntityArrays(serverStore?.customers, incomingData.customers, deletedIds.customers),
        expenses: mergeEntityArrays(serverStore?.expenses, incomingData.expenses, deletedIds.expenses, "date"),
        expenseCategories: mergeEntityArrays(serverStore?.expenseCategories, incomingData.expenseCategories, deletedIds.expenseCategories),
        returns: mergeEntityArrays(serverStore?.returns, incomingData.returns, deletedIds.returns, "date"),
        suppliers: mergeEntityArrays(serverStore?.suppliers, incomingData.suppliers, deletedIds.suppliers),
        purchaseOrders: mergeEntityArrays(serverStore?.purchaseOrders, incomingData.purchaseOrders, deletedIds.purchaseOrders, "date"),
        returnPurchaseOrders: mergeEntityArrays(serverStore?.returnPurchaseOrders, incomingData.returnPurchaseOrders, deletedIds.returnPurchaseOrders, "date"),
        employees: mergeEntityArrays(serverStore?.employees, incomingData.employees, deletedIds.employees),
        payrollRecords: mergeEntityArrays(serverStore?.payrollRecords, incomingData.payrollRecords, deletedIds.payrollRecords),
        attendanceRecords: mergeEntityArrays(serverStore?.attendanceRecords, incomingData.attendanceRecords, deletedIds.attendanceRecords),
        customerComplaints: mergeEntityArrays(serverStore?.customerComplaints, incomingData.customerComplaints, deletedIds.customerComplaints, "dateTime"),
        stockAdjustments: mergeEntityArrays(serverStore?.stockAdjustments, incomingData.stockAdjustments, deletedIds.stockAdjustments, "date"),
        branchTransfers: mergeEntityArrays(serverStore?.branchTransfers, incomingData.branchTransfers, deletedIds.branchTransfers, "date"),
        logs: mergeEntityArrays(serverStore?.logs, incomingData.logs, deletedIds.logs, "timestamp").slice(0, 1000),
        settings: mergedSettings,
      };

      const sanitized = sanitizeServerStore(mergedRaw, bType, tenantId);
      const cacheEntry = storeCache.set(`store:${tenantId}:${bType}`, sanitized, 30000);
      dbStatusCache.clear();

      const [, savedSnapshot] = await Promise.all([
        writePartitionFileAtomic(bType, tenantId, sanitized),
        isMySQLConnected() ? saveStoreSnapshotToMySQL(sanitized, bType, tenantId) : Promise.resolve(false),
      ]);

      if (isMySQLConnected()) {
        backgroundQueue.enqueue({
          name: `mysql_relational_sync_${tenantId}_${bType}`,
          dedupeKey: `mysql_relational_sync_${tenantId}_${bType}`,
          maxRetries: 2,
          handler: async () => {
            await syncRelationalTablesOnly(sanitized, bType, tenantId);
            dbStatusCache.clear();
            return { tenantId, businessType: bType, syncedAt: new Date().toISOString() };
          },
        });
      }

      const syncedAt = new Date().toISOString();
      res.setHeader("ETag", cacheEntry.etag);
      res.json({
        success: true,
        mysql: savedSnapshot,
        tenantId,
        businessType: bType,
        etag: cacheEntry.etag,
        syncedAt,
        mergedStore: sanitized,
      });

      broadcastUpdate({
        type: "store_updated",
        subType: "offline_sync",
        tenantId,
        businessType: bType,
        sourceClientId,
        etag: cacheEntry.etag,
      });

      detectAndBroadcastNewSales({
        prevSales: serverStore?.sales,
        nextSales: sanitized.sales,
        tenantId,
        businessType: bType,
        currency: sanitized.settings?.currency || "TZS",
        sourceClientId,
      });
    } catch (error: any) {
      console.error("Error merging offline store sync:", error);
      res.status(500).json({ error: "Imeshindwa kusawazisha data za offline kwenda server." });
    }
  });

  // Atomic, server-verified cross-branch item/stock transfer endpoint
  app.post("/api/branches/transfer", apiWriteLimiter, async (req, res) => {
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: false });
    if (!tenantId) return;
    const bType = validateBusinessType(req.query.bType || req.body?.bType, "RETAIL");
    const sourceClientId = typeof req.headers["x-client-id"] === "string" ? req.headers["x-client-id"] : undefined;
    res.setHeader("Content-Type", "application/json");

    try {
      const { fromBranchId, toBranchId, items, notes, transferId, transferNumber } = req.body || {};
      if (typeof fromBranchId !== "string" || typeof toBranchId !== "string" || !fromBranchId.trim() || !toBranchId.trim()) {
        return res.status(400).json({ error: "fromBranchId and toBranchId are required." });
      }
      if (fromBranchId === toBranchId) {
        return res.status(400).json({ error: "Source and destination branches must be different." });
      }
      if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
        return res.status(400).json({ error: "Provide between 1 and 200 valid items to transfer." });
      }

      const existingStore = await loadAuthoritativePartitionStoreForWrite(bType, tenantId);
      if (!existingStore || typeof existingStore !== "object") {
        return res.status(404).json({ error: "Store data not found for this business partition." });
      }

      const storeUsers: any[] = Array.isArray(existingStore.users) ? existingStore.users : [];
      const callerRecord = storeUsers.find(
        (u: any) =>
          (authUser.userId && u?.id === authUser.userId) ||
          (authUser.username && String(u?.username || "").toLowerCase().trim() === String(authUser.username).toLowerCase().trim())
      );

      if (!isVendorSession(authUser)) {
        const role = String(callerRecord?.role || authUser.role || "").toUpperCase();
        const perms: string[] = Array.isArray(callerRecord?.permissions) ? callerRecord.permissions : [];
        if (role !== "ADMIN" && !perms.includes("manage_inventory") && !perms.includes("manage_settings")) {
          return res.status(403).json({ error: "You do not have permission to transfer stock between branches." });
        }
        const explicitBranchIds: string[] =
          Array.isArray(callerRecord?.allowedBranchIds) && callerRecord.allowedBranchIds.length > 0
            ? callerRecord.allowedBranchIds
            : callerRecord?.branchId
            ? [callerRecord.branchId]
            : [];
        if (explicitBranchIds.length > 0 && !explicitBranchIds.includes(fromBranchId)) {
          return res.status(403).json({ error: "You do not have access to transfer stock from this branch." });
        }
      }

      const rawStoreBranches: any[] =
        Array.isArray(existingStore.settings?.branches) && existingStore.settings.branches.length > 0
          ? existingStore.settings.branches.filter((b: any) => {
              if (!b || typeof b !== "object" || !b.id) return false;
              const bt = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
              if (bt && bt !== tenantId) return false;
              return true;
            })
          : [];
      const fallbackMainId = getDefaultMainBranchId(tenantId);
      const storeBranches: any[] =
        rawStoreBranches.length > 0
          ? rawStoreBranches
          : createDefaultTenantBranches({
              tenantId,
              storeName: existingStore.settings?.storeName,
              phone: existingStore.settings?.storePhone,
              email: existingStore.settings?.storeEmail,
              address: existingStore.settings?.storeAddress,
            });

      const fromBranch = storeBranches.find((b: any) => b?.id === fromBranchId);
      const toBranch = storeBranches.find((b: any) => b?.id === toBranchId);
      if (!fromBranch || !toBranch) {
        return res.status(404).json({ error: "Source or destination branch does not exist." });
      }

      const mainBranch = storeBranches.find((b: any) => b?.isMain) || storeBranches[0];
      const mainBranchId = mainBranch?.id || fallbackMainId;
      const belongsToBranchServer = (itemBranchId: any, targetId: string) =>
        itemBranchId ? itemBranchId === targetId : targetId === mainBranchId;

      const existingTransfers: any[] = Array.isArray(existingStore.branchTransfers) ? [...existingStore.branchTransfers] : [];
      const cleanTransferId = typeof transferId === "string" && transferId.trim()
        ? transferId.trim().slice(0, 80)
        : `trf_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

      // Idempotency: if this transferId was already committed, return success cleanly without double-deducting
      const duplicateTransfer = existingTransfers.find((t: any) => t?.id === cleanTransferId);
      if (duplicateTransfer) {
        const sanitizedExisting = sanitizeServerStore(existingStore, bType, tenantId);
        return res.json({ success: true, duplicate: true, transfer: duplicateTransfer, store: sanitizedExisting });
      }

      // Aggregate and validate requested items
      const aggregated = new Map<string, number>();
      for (const rawItem of items) {
        const pid = typeof rawItem?.productId === "string" ? rawItem.productId.trim() : "";
        const qty = Number(rawItem?.quantity);
        if (!pid || !Number.isFinite(qty) || qty <= 0 || qty > 1_000_000) {
          return res.status(400).json({ error: "Each transfer item must have a valid productId and positive quantity." });
        }
        aggregated.set(pid, (aggregated.get(pid) || 0) + qty);
      }

      const nextProducts: any[] = Array.isArray(existingStore.products)
        ? existingStore.products.map((p: any) =>
            p && !p.branchId ? { ...p, branchId: mainBranchId, branchName: mainBranch?.name || "Tawi Kuu" } : { ...p }
          )
        : [];
      const nextCategories: any[] = Array.isArray(existingStore.categories)
        ? existingStore.categories.map((c: any) => (c && !c.branchId ? { ...c, branchId: mainBranchId } : { ...c }))
        : [];
      const nextAdjustments: any[] = Array.isArray(existingStore.stockAdjustments) ? [...existingStore.stockAdjustments] : [];
      const nextLogs: any[] = Array.isArray(existingStore.logs) ? [...existingStore.logs] : [];

      // Validate all items exist in source branch and have sufficient stock BEFORE mutating
      const validated: Array<{ idx: number; product: any; quantity: number }> = [];
      for (const [productId, quantity] of aggregated.entries()) {
        const idx = nextProducts.findIndex((p: any) => p?.id === productId && belongsToBranchServer(p?.branchId, fromBranchId));
        if (idx === -1) {
          return res.status(400).json({ error: `Product ${productId} was not found in source branch "${fromBranch.name}".` });
        }
        const prod = nextProducts[idx];
        if (prod.trackStock !== false && quantity > Number(prod.stock || 0)) {
          return res.status(400).json({
            error: `Insufficient stock for "${prod.name}" in "${fromBranch.name}" (available: ${prod.stock}, requested: ${quantity}).`,
          });
        }
        validated.push({ idx, product: prod, quantity });
      }

      const nowIso = new Date().toISOString();
      const safeTransferNumber =
        typeof transferNumber === "string" && transferNumber.trim()
          ? transferNumber.trim().slice(0, 40)
          : `TRF-${nowIso.slice(0, 10).replace(/-/g, "")}-${Math.floor(1000 + Math.random() * 9000)}`;
      const safeNotes = typeof notes === "string" ? notes.trim().slice(0, 500) : "";
      const actorName = String(callerRecord?.name || authUser?.username || "Admin");
      const actorId = String(callerRecord?.id || authUser?.userId || "system");
      const transferItems: any[] = [];

      for (const { idx, product: srcProd, quantity } of validated) {
        const prevSrcStock = Number(srcProd.stock || 0);
        let updatedBatches = Array.isArray(srcProd.batches) ? srcProd.batches.map((b: any) => ({ ...b })) : [];
        if (srcProd.trackStock !== false && updatedBatches.length > 0) {
          let rem = quantity;
          updatedBatches.sort((a: any, b: any) => {
            const da = a?.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
            const db = b?.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
            return da - db;
          });
          updatedBatches = updatedBatches.map((batch: any) => {
            if (rem <= 0) return batch;
            const d = Math.min(Number(batch.stock || 0), rem);
            rem -= d;
            return { ...batch, stock: Number(batch.stock || 0) - d };
          });
        }
        const newSrcStock = srcProd.trackStock === false ? prevSrcStock : Math.max(0, prevSrcStock - quantity);
        nextProducts[idx] = {
          ...srcProd,
          stock: newSrcStock,
          batches: updatedBatches.length > 0 ? updatedBatches : undefined,
          branchId: fromBranchId,
          branchName: fromBranch.name,
        };

        nextAdjustments.unshift({
          id: `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          productId: srcProd.id,
          productName: srcProd.name,
          sku: srcProd.sku || "",
          type: "CUSTOM",
          customReason: `Transfer Out to ${toBranch.name}`,
          direction: "DECREASE",
          quantity,
          previousStock: prevSrcStock,
          newStock: newSrcStock,
          date: nowIso,
          adjustedBy: actorName,
          notes: `${safeTransferNumber}${safeNotes ? ` - ${safeNotes}` : ""}`,
          costImpact: quantity * Number(srcProd.buyingPrice || 0),
          branchId: fromBranchId,
          branchName: fromBranch.name,
          businessType: bType,
        });

        // Match or create category in destination branch
        const sourceCat = nextCategories.find((c: any) => c?.id === srcProd.categoryId);
        let destCategoryId = srcProd.categoryId;
        if (sourceCat) {
          const existingDestCat = nextCategories.find(
            (c: any) =>
              belongsToBranchServer(c?.branchId, toBranchId) &&
              String(c?.name || "").trim().toLowerCase() === String(sourceCat.name || "").trim().toLowerCase()
          );
          if (existingDestCat) {
            destCategoryId = existingDestCat.id;
          } else {
            const createdCat = {
              id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              name: sourceCat.name,
              businessType: bType,
              tenantId,
              branchId: toBranchId,
              branchName: toBranch.name,
            };
            nextCategories.push(createdCat);
            destCategoryId = createdCat.id;
          }
        }

        // Match or create product in destination branch
        const normSku = String(srcProd.sku || "").trim().toLowerCase();
        const normName = String(srcProd.name || "").trim().toLowerCase();
        const destIdx = nextProducts.findIndex(
          (p: any) =>
            belongsToBranchServer(p?.branchId, toBranchId) &&
            ((normSku && String(p?.sku || "").trim().toLowerCase() === normSku) ||
              String(p?.name || "").trim().toLowerCase() === normName)
        );

        let destinationProductId: string;
        let prevDestStock = 0;
        let newDestStock = quantity;

        if (destIdx >= 0) {
          const destProd = nextProducts[destIdx];
          destinationProductId = destProd.id;
          prevDestStock = Number(destProd.stock || 0);
          newDestStock = destProd.trackStock === false ? prevDestStock : prevDestStock + quantity;
          nextProducts[destIdx] = {
            ...destProd,
            stock: newDestStock,
            branchId: toBranchId,
            branchName: toBranch.name,
          };
        } else {
          destinationProductId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const cloned = {
            ...srcProd,
            id: destinationProductId,
            categoryId: destCategoryId,
            stock: srcProd.trackStock === false ? Number(srcProd.stock || 0) : quantity,
            openBalance: srcProd.trackStock === false ? Number(srcProd.openBalance || 0) : quantity,
            batches: undefined,
            businessType: bType,
            tenantId,
            branchId: toBranchId,
            branchName: toBranch.name,
          };
          nextProducts.push(cloned);
          prevDestStock = 0;
          newDestStock = cloned.stock;
        }

        nextAdjustments.unshift({
          id: `ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          productId: destinationProductId,
          productName: srcProd.name,
          sku: srcProd.sku || "",
          type: "CUSTOM",
          customReason: `Transfer In from ${fromBranch.name}`,
          direction: "INCREASE",
          quantity,
          previousStock: prevDestStock,
          newStock: newDestStock,
          date: nowIso,
          adjustedBy: actorName,
          notes: `${safeTransferNumber}${safeNotes ? ` - ${safeNotes}` : ""}`,
          costImpact: quantity * Number(srcProd.buyingPrice || 0),
          branchId: toBranchId,
          branchName: toBranch.name,
          businessType: bType,
        });

        transferItems.push({
          sourceProductId: srcProd.id,
          destinationProductId,
          productName: srcProd.name,
          sku: srcProd.sku || "",
          unit: srcProd.unit,
          quantity,
          buyingPrice: Number(srcProd.buyingPrice || 0),
          sellingPrice: Number(srcProd.price || 0),
        });
      }

      const totalQuantity = transferItems.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
      const totalValue = transferItems.reduce(
        (sum, it) => sum + Number(it.quantity || 0) * Number(it.buyingPrice || it.sellingPrice || 0),
        0
      );

      const transferRecord = {
        id: cleanTransferId,
        transferNumber: safeTransferNumber,
        fromBranchId,
        fromBranchName: fromBranch.name,
        toBranchId,
        toBranchName: toBranch.name,
        items: transferItems,
        totalItemsCount: transferItems.length,
        totalQuantity,
        totalValue,
        notes: safeNotes || undefined,
        status: "COMPLETED",
        transferredBy: actorName,
        transferredById: actorId,
        date: nowIso,
        businessType: bType,
        tenantId,
      };

      existingTransfers.unshift(transferRecord);

      nextLogs.unshift(
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowIso,
          userId: actorId,
          userName: actorName,
          type: "INVENTORY",
          description: `Transfer ${safeTransferNumber}: Received ${transferItems.length} item(s) (${totalQuantity} units) from ${fromBranch.name}`,
          branchId: toBranchId,
          branchName: toBranch.name,
        },
        {
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowIso,
          userId: actorId,
          userName: actorName,
          type: "INVENTORY",
          description: `Transfer ${safeTransferNumber}: Sent ${transferItems.length} item(s) (${totalQuantity} units) to ${toBranch.name}`,
          branchId: fromBranchId,
          branchName: fromBranch.name,
        }
      );

      const updatedRaw = {
        ...existingStore,
        products: nextProducts,
        categories: nextCategories,
        stockAdjustments: nextAdjustments,
        branchTransfers: existingTransfers,
        logs: nextLogs.slice(0, 1000),
      };

      const sanitized = sanitizeServerStore(updatedRaw, bType, tenantId);
      const cacheEntry = storeCache.set(`store:${tenantId}:${bType}`, sanitized, 30000);
      dbStatusCache.clear();

      await Promise.all([
        writePartitionFileAtomic(bType, tenantId, sanitized),
        isMySQLConnected() ? saveStoreSnapshotToMySQL(sanitized, bType, tenantId) : Promise.resolve(false),
      ]);

      if (isMySQLConnected()) {
        backgroundQueue.enqueue({
          name: `mysql_relational_sync_${tenantId}_${bType}`,
          dedupeKey: `mysql_relational_sync_${tenantId}_${bType}`,
          maxRetries: 2,
          handler: async () => {
            await syncRelationalTablesOnly(sanitized, bType, tenantId);
            dbStatusCache.clear();
            return { tenantId, businessType: bType, syncedAt: new Date().toISOString() };
          },
        });
      }

      res.setHeader("ETag", cacheEntry.etag);
      res.json({
        success: true,
        transfer: transferRecord,
        etag: cacheEntry.etag,
        store: sanitized,
      });

      broadcastUpdate({
        type: "store_updated",
        subType: "branch_transfer",
        tenantId,
        businessType: bType,
        sourceClientId,
        etag: cacheEntry.etag,
      });
    } catch (error: any) {
      console.error("Error transferring items between branches:", error);
      res.status(500).json({ error: "Imeshindwa kuhamisha bidhaa kati ya matawi." });
    }
  });

  // Ensure public reports and uploads directories exist
  const REPORTS_DIR = path.join(process.cwd(), "public", "reports");
  const UPLOADS_DIR = path.join(process.cwd(), "public", "uploads");
  fs.promises.mkdir(REPORTS_DIR, { recursive: true }).catch(console.error);
  fs.promises.mkdir(UPLOADS_DIR, { recursive: true }).catch(console.error);

  // Serve static files from the reports & uploads directories
  app.use("/reports", express.static(REPORTS_DIR));
  app.use("/uploads", express.static(UPLOADS_DIR));
  app.use("/images", express.static(path.join(process.cwd(), "public", "images")));

  // Upload image endpoint (enforces Max 5MB limit & saves file + records in MySQL nexus_images scoped by tenant_id)
  app.post("/api/images/upload", express.json({ limit: "8mb" }), async (req, res) => {
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: true });
      if (!tenantId) return;
      const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
      const { title, entityType, entityId, fileName, base64Data, mimeType, dimensions } = req.body || {};
      if (!base64Data || typeof base64Data !== "string") {
        return res.status(400).json({ error: "base64Data is required" });
      }
      if (base64Data.length > 7.5 * 1024 * 1024) {
        return res.status(413).json({ error: "Picha ni kubwa sana. Kiwango cha juu kinachoruhusiwa ni 5MB." });
      }

      const dataPrefixMatch = base64Data.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
      const effectiveMime = String(dataPrefixMatch?.[1] || mimeType || "image/jpeg").toLowerCase();
      const allowedMimes = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
      if (!allowedMimes.includes(effectiveMime)) {
        return res.status(400).json({ error: "Aina ya faili haikubaliki. Pakia JPG, PNG, au WEBP pekee." });
      }

      const cleanBase64 = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
      const buffer = Buffer.from(cleanBase64, "base64");
      if (!buffer.length) {
        return res.status(400).json({ error: "Picha haina data sahihi." });
      }
      if (buffer.length > MAX_IMAGE_BYTES) {
        return res.status(413).json({ error: "Picha imezidi kiwango cha juu cha 5MB." });
      }
      const fileSizeKb = Math.round((buffer.length / 1024) * 100) / 100;
      
      const allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
      const rawExt = String(effectiveMime.split('/')[1] || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
      const fileExt = allowedExts.includes(rawExt) ? rawExt : 'jpg';
      const safeEntity = String(entityType || 'img').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'img';
      const safeName = `${safeEntity}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`;
      const filePath = resolveConfinedFilePath(UPLOADS_DIR, safeName);
      await fs.promises.writeFile(filePath, buffer);

      const imageUrl = `/uploads/${safeName}`;
      const imageId = `img_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      try {
        const pool = await getMySQLPool();
        if (pool) {
          const imageBType = validateBusinessType(req.body?.businessType || req.query?.bType, 'RETAIL');
          await pool.query(
            `INSERT INTO nexus_images (tenant_id, business_type, id, title, entity_type, entity_id, file_name, mime_type, file_size_kb, dimensions, image_data)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE 
               title = VALUES(title),
               file_size_kb = VALUES(file_size_kb),
               dimensions = VALUES(dimensions),
               image_data = VALUES(image_data)`,
            [
              normalizeTenantId(tenantId),
              imageBType,
              imageId,
              title || fileName || 'Uploaded Image',
              entityType || 'GENERAL',
              entityId || null,
              safeName,
              mimeType || 'image/jpeg',
              fileSizeKb,
              dimensions || null,
              imageUrl,
            ]
          );
        }
      } catch (dbErr: any) {
        console.warn("[Images API] MySQL save warning:", dbErr.message);
      }

      res.json({
        success: true,
        id: imageId,
        url: imageUrl,
        fileName: safeName,
        fileSizeKb,
        dimensions: dimensions || null,
        mimeType: mimeType || 'image/jpeg'
      });
    } catch (e: any) {
      console.error("Failed to upload image:", e);
      res.status(500).json({ error: e.message || "Failed to upload image" });
    }
  });

  // Upload report PDF as base64 (path-confined to REPORTS_DIR)
  app.post("/api/upload-report", apiWriteLimiter, express.json({ limit: "150mb" }), async (req, res) => {
    try {
      const { filename, base64Data } = req.body;
      if (!filename || !base64Data) {
        return res.status(400).json({ error: "Filename and base64Data are required" });
      }
      const buffer = Buffer.from(base64Data, "base64");
      const filePath = resolveConfinedFilePath(REPORTS_DIR, filename);
      const safeFilename = path.basename(filePath);
      await fs.promises.writeFile(filePath, buffer);
      
      res.json({ success: true, url: `/reports/${safeFilename}` });
    } catch (e: any) {
      console.error("Failed to upload report PDF", e);
      res.status(500).json({ error: e.message || "Failed to upload report" });
    }
  });

  // Tenant-Scoped User Sync Endpoint (never touches users of other tenants!)
  app.post("/api/admin/users/sync", apiWriteLimiter, async (req, res) => {
    try {
      const authUser = requireAuth(req, res);
      if (!authUser) return;
      const tenantId = resolveAuthorizedTenantId(req, res, req.body?.tenantId || req.body?.user?.tenantId, { allowUnauthDefault: false });
      if (!tenantId) return;
      const { action, user } = req.body;
      if (!user || !user.id) return res.status(400).json({ error: "Invalid user" });

      if (!isVendorSession(authUser)) {
        const isSelfUpdate = action === "UPDATE" && String(user.id) === String(authUser.userId);
        const callerRole = String(authUser.role || "").toUpperCase();
        if (!isSelfUpdate && callerRole !== "ADMIN") {
          const primaryBType =
            Array.isArray(authUser.allowedBusinessTypes) && authUser.allowedBusinessTypes.length > 0
              ? validateBusinessType(authUser.allowedBusinessTypes[0], "RETAIL")
              : "RETAIL";
          const callerStore = await loadCachedPartitionStore(primaryBType, tenantId);
          const callerRecord = Array.isArray(callerStore?.users)
            ? callerStore.users.find((u: any) => String(u?.id || "") === String(authUser.userId))
            : null;
          const callerPerms: string[] = Array.isArray(callerRecord?.permissions) ? callerRecord.permissions : [];
          if (!callerPerms.includes("manage_users")) {
            return res.status(403).json({ error: "Huna ruhusa ya kusimamia akaunti za watumiaji." });
          }
        }
      }

      const stampedUser = { ...user, tenantId };
      const allBTypes = ['RETAIL', 'RESTAURANT', 'PHARMACY', 'STATIONERY', 'MICROFINANCE', 'CAR_WASH'];
      const allowed = stampedUser.allowedBusinessTypes || [];
      
      for (const bType of allBTypes) {
         const existingData = await loadAuthoritativePartitionStoreForWrite(bType, tenantId);
         const file = getPartitionFilePath(bType, tenantId);
         if (existingData || fs.existsSync(file)) {
            let data: any = existingData || {};
            if (!existingData && fs.existsSync(file)) {
              const fileContent = await fs.promises.readFile(file, 'utf-8');
              try { data = JSON.parse(fileContent); } catch(e) {}
            }
            if (!Array.isArray(data.users)) data.users = [];
            
            if (action === 'DELETE' || (allowed.length > 0 && !allowed.includes(bType))) {
               data.users = data.users.filter((u: any) => u.id !== stampedUser.id);
            } else if (allowed.length === 0 || allowed.includes(bType)) {
               const existingIdx = data.users.findIndex((u: any) => u.id === stampedUser.id);
               if (existingIdx >= 0) {
                   data.users[existingIdx] = { ...data.users[existingIdx], ...stampedUser };
               } else {
                   data.users.push(stampedUser);
               }
            }
            
            await writePartitionFileAtomic(bType, tenantId, data);
            if (isMySQLConnected()) {
               await saveStoreSnapshotToMySQL(data, bType, tenantId).catch(() => {});
            }
            storeCache.invalidate(`store:${tenantId}:${bType}`);
         }
      }

      try {
        const pool = await getMySQLPool();
        const mysqlTenant = normalizeTenantId(tenantId);
        if (pool) {
           if (action === 'DELETE') {
               await pool.query(`DELETE FROM nexus_users WHERE tenant_id = ? AND id = ?`, [mysqlTenant, stampedUser.id]);
           } else {
               if (allowed.length > 0) {
                   await pool.query(`DELETE FROM nexus_users WHERE tenant_id = ? AND id = ? AND business_type NOT IN (?)`, [mysqlTenant, stampedUser.id, allowed]);
               } else {
                   await pool.query(`DELETE FROM nexus_users WHERE tenant_id = ? AND id = ?`, [mysqlTenant, stampedUser.id]);
               }

               for (const bType of allowed) {
                   const perms = JSON.stringify(stampedUser.permissions || []);
                   await pool.query(
                       `INSERT INTO nexus_users (tenant_id, business_type, id, username, name, role, pin, password, active, requires_password_change, permissions_json, profile_image)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE 
                            username = VALUES(username),
                            name = VALUES(name),
                            role = VALUES(role),
                            pin = VALUES(pin),
                            password = VALUES(password),
                            active = VALUES(active),
                            requires_password_change = VALUES(requires_password_change),
                            permissions_json = VALUES(permissions_json),
                            profile_image = VALUES(profile_image)`,
                       [
                           mysqlTenant, bType, stampedUser.id, stampedUser.username, stampedUser.name || stampedUser.username, stampedUser.role || 'CASHIER', stampedUser.pin || null, 
                           stampedUser.password || null, stampedUser.active !== false ? 1 : 0, stampedUser.requiresPasswordChange ? 1 : 0, 
                           perms, stampedUser.profileImage || null
                       ]
                   );
               }
           }
        }
      } catch (dbErr: any) {
         console.warn("[Users Sync API] MySQL sync warning:", dbErr.message);
      }

      res.json({ success: true, tenantId });
    } catch (error: any) {
      console.error("Error syncing users:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // ==========================================
  // DaliPay API v1 & Subscription Payment Endpoints
  // Official Base URL: https://app.dalipay.co.tz
  // Collections: POST /api/v1/collections
  // Status: GET /api/v1/collections/{uuid}/status | ?external_id=...
  // Webhooks: POST /api/v1/payments/webhook (HMAC-SHA256 verified)
  // ==========================================

  const TRANSACTIONS_FILE = path.join(process.cwd(), "dalipay_transactions.json");
  const DALIPAY_DEFAULT_BASE_URL = "https://app.dalipay.co.tz";
  const ALLOWED_DALIPAY_PROVIDERS = ["Mpesa", "Tigo", "Airtel", "Halopesa", "Azampesa"] as const;
  type DaliPayProviderName = typeof ALLOWED_DALIPAY_PROVIDERS[number];

  function assertSafeDaliPayBaseUrl(rawUrl?: string): string {
    const candidate = (rawUrl || DALIPAY_DEFAULT_BASE_URL).trim().replace(/\/+$/, "").replace(/\/api\/v1$/i, "");
    const parsed = assertSafeExternalUrl(candidate);
    if (parsed.protocol !== "https:") {
      throw new Error("DaliPay Base URL must use HTTPS.");
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "app.dalipay.co.tz" && !host.endsWith(".dalipay.co.tz") && host !== "dalipay.co.tz") {
      throw new Error("DaliPay Base URL must point to an official dalipay.co.tz host.");
    }
    return parsed.origin;
  }

  function mergeDaliPayConfig(existingCfg: any, incomingCfg: any): any {
    if (!incomingCfg && !existingCfg) return undefined;
    const prev = existingCfg && typeof existingCfg === "object" ? existingCfg : {};
    const next = incomingCfg && typeof incomingCfg === "object" ? incomingCfg : {};

    const rawIncomingSecret = typeof next.secretKey === "string" && next.secretKey.trim()
      ? next.secretKey.trim()
      : (typeof next.apiKey === "string" && next.apiKey.trim() ? next.apiKey.trim() : "");
    const incomingSecret = isBrowserAutofilledVendorPassword(rawIncomingSecret) ? "" : rawIncomingSecret;
    const rawExistingSecret = (prev.secretKey || prev.apiKey || "").trim();
    const existingSecret = isBrowserAutofilledVendorPassword(rawExistingSecret) ? "" : rawExistingSecret;
    const resolvedSecret = incomingSecret || existingSecret;

    const rawIncomingWebhookSecret = typeof next.webhookSecret === "string" && next.webhookSecret.trim()
      ? next.webhookSecret.trim()
      : "";
    const incomingWebhookSecret = isBrowserAutofilledVendorPassword(rawIncomingWebhookSecret) ? "" : rawIncomingWebhookSecret;
    const rawExistingWebhookSecret = (prev.webhookSecret || "").trim();
    const existingWebhookSecret = isBrowserAutofilledVendorPassword(rawExistingWebhookSecret) ? "" : rawExistingWebhookSecret;
    const resolvedWebhookSecret = incomingWebhookSecret || existingWebhookSecret;

    let safeBaseUrl = DALIPAY_DEFAULT_BASE_URL;
    try {
      safeBaseUrl = assertSafeDaliPayBaseUrl(next.apiUrl || prev.apiUrl || DALIPAY_DEFAULT_BASE_URL);
    } catch {
      safeBaseUrl = DALIPAY_DEFAULT_BASE_URL;
    }

    const rawNextPublicKey = typeof next.publicKey === "string" ? next.publicKey.trim() : undefined;
    const rawPrevPublicKey = typeof prev.publicKey === "string" ? prev.publicKey.trim() : "";
    const cleanPrevPublicKey = rawPrevPublicKey.toLowerCase() === "vendor" ? "" : rawPrevPublicKey;
    const publicKey =
      rawNextPublicKey !== undefined
        ? (rawNextPublicKey.toLowerCase() === "vendor" ? cleanPrevPublicKey : rawNextPublicKey)
        : cleanPrevPublicKey;
    const environment: "sandbox" | "live" =
      next.environment === "live" || next.environment === "sandbox"
        ? next.environment
        : (publicKey.startsWith("gw_pk_production_") || resolvedSecret.startsWith("gw_sk_production_")
            ? "live"
            : (prev.environment || "sandbox"));

    const rawCallbackUrl =
      typeof next.callbackUrl === "string"
        ? next.callbackUrl.trim()
        : (typeof next.webhookUrl === "string" ? next.webhookUrl.trim() : undefined);
    const resolvedCallbackUrl =
      rawCallbackUrl !== undefined
        ? sanitizeCustomCallbackUrl(rawCallbackUrl)
        : (prev.callbackUrl || "");

    return {
      enabled: next.enabled !== undefined ? Boolean(next.enabled) : (prev.enabled ?? true),
      environment,
      publicKey,
      secretKey: resolvedSecret,
      apiKey: resolvedSecret,
      keyId: (typeof next.keyId === "string" ? next.keyId.trim() : undefined) ?? (prev.keyId || ""),
      merchantId: (typeof next.merchantId === "string" ? next.merchantId.trim() : undefined) ?? (prev.merchantId || ""),
      webhookSecret: resolvedWebhookSecret,
      currency: "TZS",
      apiUrl: safeBaseUrl,
      callbackUrl: resolvedCallbackUrl,
      vendorEmail: (typeof next.vendorEmail === "string" ? next.vendorEmail.trim() : undefined) ?? (prev.vendorEmail || ""),
    };
  }

  function sanitizeCustomCallbackUrl(raw: string): string {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    // If vendor enters bare domain like "pos.example.com", default to https://
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(withScheme);
    } catch {
      throw new Error("Webhook URL si sahihi. Tumia mfano: https://domainyako.com/api/v1/payments/webhook");
    }
    const isLocalDev = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
    if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalDev)) {
      throw new Error("Webhook URL lazima ianze na https:// (mfano: https://domainyako.com/api/v1/payments/webhook).");
    }
    if (!parsed.hostname || !parsed.hostname.includes(".") && !isLocalDev) {
      throw new Error("Weka jina sahihi la domain kwenye Webhook URL (mfano: https://domainyako.com/api/v1/payments/webhook).");
    }
    // If vendor only entered the root domain (e.g. https://domainyako.com), automatically append the webhook route
    if (!parsed.pathname || parsed.pathname === "/") {
      parsed.pathname = "/api/v1/payments/webhook";
    }
    return parsed.toString().replace(/\/+$/, "");
  }

  function resolveDaliPayRuntimeCredentials(savedCfg?: any) {
    const cfg = savedCfg && typeof savedCfg === "object" ? savedCfg : {};
    const envPublic = (process.env.DALIPAY_PUBLIC_KEY || "").trim();
    const envSecret = (process.env.DALIPAY_SECRET_KEY || "").trim();
    const envKeyId = (process.env.DALIPAY_KEY_ID || "").trim();
    const envWebhook = (process.env.DALIPAY_WEBHOOK_SECRET || "").trim();
    const envBase = (process.env.DALIPAY_BASE_URL || "").trim();

    const rawSavedPublic = (cfg.publicKey || "").trim();
    const rawSavedSecret = (cfg.secretKey || cfg.apiKey || "").trim();
    const rawSavedWebhook = (cfg.webhookSecret || "").trim();
    const publicKey = envPublic || (rawSavedPublic.toLowerCase() === "vendor" ? "" : rawSavedPublic);
    const secretKey = envSecret || (isBrowserAutofilledVendorPassword(rawSavedSecret) ? "" : rawSavedSecret);
    const keyId = envKeyId || (cfg.keyId || "").trim();
    const webhookSecret = envWebhook || (isBrowserAutofilledVendorPassword(rawSavedWebhook) ? "" : rawSavedWebhook);
    let baseUrl = DALIPAY_DEFAULT_BASE_URL;
    try {
      baseUrl = assertSafeDaliPayBaseUrl(envBase || cfg.apiUrl || DALIPAY_DEFAULT_BASE_URL);
    } catch {
      baseUrl = DALIPAY_DEFAULT_BASE_URL;
    }

    const environment: "sandbox" | "live" =
      publicKey.startsWith("gw_pk_production_") || secretKey.startsWith("gw_sk_production_")
        ? "live"
        : (cfg.environment === "live" ? "live" : "sandbox");

    return {
      baseUrl,
      publicKey,
      secretKey,
      keyId,
      webhookSecret,
      environment,
      configuredViaEnv: Boolean(envPublic && envSecret),
      isConfigured: Boolean(publicKey && secretKey),
    };
  }

  function sanitizeDaliPayConfigForClient(savedCfg?: any) {
    const cfg = savedCfg && typeof savedCfg === "object" ? savedCfg : {};
    const runtime = resolveDaliPayRuntimeCredentials(cfg);
    return {
      enabled: cfg.enabled ?? true,
      environment: runtime.environment,
      publicKey: runtime.publicKey,
      secretKey: "",
      apiKey: "",
      keyId: runtime.keyId,
      merchantId: cfg.merchantId || "",
      webhookSecret: "",
      currency: "TZS" as const,
      apiUrl: runtime.baseUrl,
      callbackUrl: cfg.callbackUrl || "",
      vendorEmail: cfg.vendorEmail || "",
      hasSecretKey: Boolean(runtime.secretKey),
      hasWebhookSecret: Boolean(runtime.webhookSecret),
      isConfigured: runtime.isConfigured,
      configuredViaEnv: runtime.configuredViaEnv,
    };
  }

  function buildDaliPayHeaders(creds: { publicKey: string; secretKey: string; keyId?: string }): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "X-Public-Key": creds.publicKey,
      "X-Secret-Key": creds.secretKey,
    };
    if (creds.keyId) {
      headers["X-Key-Id"] = creds.keyId;
    }
    return headers;
  }

  // DaliPay requires Tanzania 10-digit local format starting with 0 (e.g. 0754123456, NOT 255...)
  function formatTanzaniaAccountNumber(phone: string): string | null {
    const digits = String(phone || "").replace(/[^0-9]/g, "");
    let local = "";
    if (digits.startsWith("255") && digits.length === 12) {
      local = "0" + digits.substring(3);
    } else if (digits.startsWith("0") && digits.length === 10) {
      local = digits;
    } else if (digits.length === 9 && (digits.startsWith("6") || digits.startsWith("7"))) {
      local = "0" + digits;
    }
    if (!/^0[67]\d{8}$/.test(local)) {
      return null;
    }
    return local;
  }

  function resolveDaliPayProvider(accountNumber: string, requestedProvider?: string): DaliPayProviderName {
    if (requestedProvider) {
      const normalized = requestedProvider.trim().toLowerCase();
      if (normalized === "mpesa" || normalized === "m-pesa" || normalized === "vodacom_mpesa") return "Mpesa";
      if (normalized === "tigo" || normalized === "tigopesa" || normalized === "tigo_pesa" || normalized === "yas") return "Tigo";
      if (normalized === "airtel" || normalized === "airtel_money" || normalized === "airtelmoney") return "Airtel";
      if (normalized === "halopesa" || normalized === "halotel") return "Halopesa";
      if (normalized === "azampesa" || normalized === "azam" || normalized === "azam_pesa") return "Azampesa";
    }
    const prefix = accountNumber.substring(1, 3);
    if (["74", "75", "76"].includes(prefix)) return "Mpesa";
    if (["71", "65", "67", "77"].includes(prefix)) return "Tigo";
    if (["78", "79", "68", "69"].includes(prefix)) return "Airtel";
    if (["62", "61"].includes(prefix)) return "Halopesa";
    return "Mpesa";
  }

  function mapProviderToChannel(provider: DaliPayProviderName): "MPESA" | "TIGOPESA" | "AIRTEL" | "HALOPESA" | "AZAMPESA" {
    switch (provider) {
      case "Mpesa": return "MPESA";
      case "Tigo": return "TIGOPESA";
      case "Airtel": return "AIRTEL";
      case "Halopesa": return "HALOPESA";
      case "Azampesa": return "AZAMPESA";
    }
  }

  // Unique external_id strictly <= 30 characters (e.g. NXS-261130-A1B2C3D4 = 19 chars)
  function generateDaliPayExternalId(): string {
    const now = new Date();
    const yy = String(now.getUTCFullYear()).slice(-2);
    const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(now.getUTCDate()).padStart(2, "0");
    const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
    return `NXS-${yy}${mm}${dd}-${rand}`;
  }

  function normalizeDaliPayStatus(rawStatus?: string, eventName?: string): "PENDING" | "COMPLETED" | "FAILED" | "CANCELLED" {
    const evt = String(eventName || "").trim().toLowerCase();
    if (evt === "collection.success" || evt === "collection.completed" || evt === "payment.success") {
      return "COMPLETED";
    }
    if (evt === "collection.failed") {
      return "FAILED";
    }
    const st = String(rawStatus || "").trim().toUpperCase();
    if (["SUCCESS", "COMPLETED", "PAID", "SUCCESSFUL"].includes(st)) return "COMPLETED";
    if (["CANCELLED", "CANCELED"].includes(st)) return "CANCELLED";
    if (["FAILED", "REJECTED", "EXPIRED"].includes(st)) return "FAILED";
    return "PENDING";
  }

  function getPlanPriceAndDays(plan: string, pricing?: any): { amount: number; days: number; normalizedPlan: string } {
    const monthly = Number(pricing?.monthlyFeeTZS) || 30000;
    const quarterly = Number(pricing?.quarterlyFeeTZS) || 80000;
    const semiAnnual = Number(pricing?.semiAnnualFeeTZS) || 150000;
    const annual = Number(pricing?.annualFeeTZS) || 280000;

    switch (String(plan || "MONTHLY").toUpperCase()) {
      case "QUARTERLY":
        return { amount: quarterly, days: 90, normalizedPlan: "QUARTERLY" };
      case "SEMI_ANNUAL":
        return { amount: semiAnnual, days: 180, normalizedPlan: "SEMI_ANNUAL" };
      case "ANNUAL":
        return { amount: annual, days: 365, normalizedPlan: "ANNUAL" };
      case "MONTHLY":
      default:
        return { amount: monthly, days: 30, normalizedPlan: "MONTHLY" };
    }
  }

  function buildCallbackUrl(req: express.Request, customCallbackUrl?: string): string {
    const envWebhook = (process.env.DALIPAY_WEBHOOK_URL || "").trim();
    const candidate = envWebhook || (customCallbackUrl || "").trim();
    if (candidate) {
      try {
        const normalized = sanitizeCustomCallbackUrl(candidate);
        if (normalized) return normalized;
      } catch {
        // Fallback to auto-detected origin below
      }
    }
    const forwardedProto = typeof req.headers["x-forwarded-proto"] === "string"
      ? req.headers["x-forwarded-proto"].split(",")[0].trim()
      : req.protocol || "https";
    const proto = forwardedProto === "http" && req.headers.host?.includes("localhost") ? "http" : "https";
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
    return `${proto}://${host}/api/v1/payments/webhook`;
  }

  function verifyDaliPayWebhookSignature(rawBody: Buffer | undefined, signatureHeader: string | undefined, secret: string): boolean {
    if (!secret) return true;
    if (!rawBody || !signatureHeader) return false;
    const cleaned = signatureHeader.trim().replace(/^sha256=/i, "");
    const expectedHex = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    try {
      const a = Buffer.from(cleaned.toLowerCase(), "utf8");
      const b = Buffer.from(expectedHex.toLowerCase(), "utf8");
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  async function getDaliPayTransactions(): Promise<any[]> {
    if (fs.existsSync(TRANSACTIONS_FILE)) {
      try {
        const content = await fs.promises.readFile(TRANSACTIONS_FILE, "utf-8");
        if (content.trim()) return JSON.parse(content);
      } catch (e) {}
    }
    return [];
  }

  async function saveDaliPayTransaction(tx: any): Promise<void> {
    try {
      const list = await getDaliPayTransactions();
      const existingIdx = list.findIndex(
        (item: any) =>
          (tx.reference && item.reference === tx.reference) ||
          (tx.externalId && (item.externalId === tx.externalId || item.reference === tx.externalId)) ||
          (tx.uuid && item.uuid === tx.uuid)
      );
      if (existingIdx >= 0) {
        list[existingIdx] = { ...list[existingIdx], ...tx };
      } else {
        list.unshift(tx);
      }
      await writeJsonAtomic(TRANSACTIONS_FILE, list.slice(0, 5000));
    } catch (e) {
      console.warn("Failed to write dalipay_transactions.json:", e);
    }
  }

  // Helper to apply subscription activation / renewal strictly to the paying business owner's tenant & partition
  async function applySubscriptionRenewal(
    plan: string,
    reference: string,
    amount: number,
    phone: string,
    channel: string,
    tenantTarget?: { tenantId?: string; businessType?: string; userId?: string; username?: string; businessName?: string }
  ) {
    const globalSettings = (await getGlobalServerSettings()) || {};
    const { days: daysToAdd, normalizedPlan } = getPlanPriceAndDays(plan, globalSettings.subscriptionPricing);
    const nowIso = new Date().toISOString();

    const buildUpdatedSub = (existingSub: any = {}) => {
      let baseDate = new Date();
      if (existingSub?.expiryDate) {
        const existingExp = new Date(existingSub.expiryDate);
        if (!isNaN(existingExp.getTime()) && existingExp.getTime() > baseDate.getTime()) {
          baseDate = existingExp;
        }
      }
      const newExpiryDate = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000).toISOString();
      return {
        ...existingSub,
        plan: normalizedPlan,
        status: "ACTIVE",
        startDate: existingSub?.startDate || nowIso,
        expiryDate: newExpiryDate,
        trialDurationDays: daysToAdd,
        monthlyFeeTZS: globalSettings.subscriptionPricing?.monthlyFeeTZS || existingSub?.monthlyFeeTZS || 30000,
        annualFeeTZS: globalSettings.subscriptionPricing?.annualFeeTZS || existingSub?.annualFeeTZS || 280000,
        lastPaymentDate: nowIso,
        lastPaymentReference: reference,
        lastPaymentAmount: amount,
        lastPaymentProvider: "DALIPAY",
        customerPhone: phone,
        autoRenew: true,
        licenseKey: `DALI-PRO-${reference}`,
      };
    };

    const targetBType = tenantTarget?.businessType
      ? validateBusinessType(tenantTarget.businessType, "RETAIL")
      : null;
    const targetTenantId = tenantTarget?.tenantId
      ? validateTenantId(tenantTarget.tenantId, DEFAULT_TENANT_ID)
      : null;

    const allPartitions = await listAllTenantPartitions();
    const filteredPartitions = allPartitions.filter((p) => {
      if (targetTenantId && p.tenantId !== targetTenantId) return false;
      if (targetBType && p.businessType !== targetBType) return false;
      return true;
    });
    const candidatePartitions = filteredPartitions.length > 0 ? filteredPartitions : allPartitions;

    let updatedSubscription: any = null;

    for (const part of candidatePartitions) {
      const bType = part.businessType;
      const partTenantId = part.tenantId;
      try {
        const pData = await loadAuthoritativePartitionStoreForWrite(bType, partTenantId);
        if (!pData || typeof pData !== "object") continue;
        const pUsers: any[] = Array.isArray(pData.users) ? pData.users : [];
        let matchedUserIdx = -1;

        if (tenantTarget?.userId) {
          matchedUserIdx = pUsers.findIndex((u: any) => u?.id === tenantTarget.userId);
        }
        if (matchedUserIdx < 0 && tenantTarget?.username) {
          const cleanU = tenantTarget.username.toLowerCase().trim();
          matchedUserIdx = pUsers.findIndex((u: any) => String(u?.username || "").toLowerCase().trim() === cleanU);
        }
        if (matchedUserIdx < 0 && tenantTarget?.businessName) {
          const cleanB = tenantTarget.businessName.toLowerCase().trim();
          matchedUserIdx = pUsers.findIndex((u: any) => String(u?.businessName || "").toLowerCase().trim() === cleanB);
        }

        const partitionMatchesByTenantAndBType = Boolean(targetTenantId && partTenantId === targetTenantId && targetBType === bType);
        const partitionMatchesByName =
          tenantTarget?.businessName &&
          String(pData.settings?.storeName || "").toLowerCase().trim() === tenantTarget.businessName.toLowerCase().trim();

        if (matchedUserIdx >= 0 || partitionMatchesByTenantAndBType || (!targetTenantId && targetBType === bType) || partitionMatchesByName) {
          const baseSub = matchedUserIdx >= 0
            ? (pUsers[matchedUserIdx].userSubscription || pData.settings?.subscription || {})
            : (pData.settings?.subscription || {});
          const newSub = buildUpdatedSub(baseSub);
          const newLicense = {
            ...(matchedUserIdx >= 0 ? (pUsers[matchedUserIdx].userLicense || {}) : (pData.settings?.license || {})),
            type: "PRO",
            trialDurationDays: daysToAdd,
            licenseKey: `DALI-PRO-${reference}`,
          };

          if (matchedUserIdx >= 0) {
            pUsers[matchedUserIdx] = {
              ...pUsers[matchedUserIdx],
              tenantId: partTenantId,
              userSubscription: newSub,
              userLicense: newLicense,
            };
          }
          // Preserve all cashiers/staff and update any stale per-user subscription copies in this tenant
          pData.users = pUsers.map((u: any, i: number) => {
            if (i === matchedUserIdx || !u || typeof u !== "object") return u;
            if (String(u.role || "").toUpperCase() === "VENDOR") return u;
            if (u.userSubscription || u.userLicense) {
              return { ...u, tenantId: partTenantId, userSubscription: newSub, userLicense: newLicense };
            }
            return u;
          });
          pData.settings = {
            ...(pData.settings || {}),
            tenantId: partTenantId,
            subscription: newSub,
            license: newLicense,
          };

          await writePartitionFileAtomic(bType, partTenantId, pData);
          if (isMySQLConnected()) {
            await saveStoreSnapshotToMySQL(pData, bType, partTenantId).catch(() => {});
          }
          storeCache.invalidate(`store:${partTenantId}:${bType}`);
          updatedSubscription = newSub;

          broadcastUpdate({
            type: "store_updated",
            subType: "subscription_renewed",
            tenantId: partTenantId,
            businessType: bType,
            userId: matchedUserIdx >= 0 ? pUsers[matchedUserIdx].id : tenantTarget?.userId,
            username: matchedUserIdx >= 0 ? pUsers[matchedUserIdx].username : tenantTarget?.username,
            subscription: newSub,
          });
          break;
        }
      } catch (err) {
        console.warn(`[DaliPay Renewal] Failed to update partition ${partTenantId}/${bType}:`, err);
      }
    }

    if (!updatedSubscription) {
      updatedSubscription = buildUpdatedSub({});
      broadcastUpdate({
        type: "store_updated",
        subType: "subscription_renewed",
        tenantId: targetTenantId || undefined,
        businessType: targetBType || undefined,
        userId: tenantTarget?.userId,
        username: tenantTarget?.username,
        subscription: updatedSubscription,
      });
    }

    return updatedSubscription;
  }

  // Get DaliPay config & status (Vendor only — NEVER exposes raw secretKey / webhookSecret to clients)
  app.get("/api/dalipay/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const s = await getGlobalServerSettings();
      res.json(sanitizeDaliPayConfigForClient(s?.daliPayConfig));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Update DaliPay config (Vendor only — merges safely without wiping saved secrets when left blank)
  app.post("/api/dalipay/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const s = await getGlobalServerSettings();
      const rawSubmittedSecret = typeof req.body?.secretKey === "string" ? req.body.secretKey.trim() : "";
      const existingRuntime = resolveDaliPayRuntimeCredentials(s?.daliPayConfig);
      if (isBrowserAutofilledVendorPassword(rawSubmittedSecret) && !existingRuntime.secretKey) {
        return res.status(400).json({
          error: "Kivinjari kiliweka nenosiri la kuingia (vendor_access) badala ya DaliPay Secret Key. Tafadhali weka Secret Key yako halisi ya DaliPay (gw_sk_...) kisha uhifadhi.",
        });
      }
      const merged = mergeDaliPayConfig(s?.daliPayConfig, req.body || {});
      await saveGlobalServerSettings({ ...s, daliPayConfig: merged });
      const sanitized = sanitizeDaliPayConfigForClient(merged);
      res.json({ success: true, config: sanitized, daliPayConfig: sanitized });
    } catch (e: any) {
      res.status(400).json({ error: e.message || "Failed to update DaliPay config" });
    }
  });

  // Test real connectivity & credentials against https://app.dalipay.co.tz (Vendor only)
  app.post("/api/dalipay/test", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const s = await getGlobalServerSettings();
      const candidateCfg = req.body && Object.keys(req.body).length > 0
        ? mergeDaliPayConfig(s?.daliPayConfig, req.body)
        : s?.daliPayConfig;
      const creds = resolveDaliPayRuntimeCredentials(candidateCfg);

      if (!creds.isConfigured) {
        return res.status(400).json({
          success: false,
          message: "Tafadhali weka DaliPay Public Key (X-Public-Key) na Secret Key (X-Secret-Key) zako za akaunti ya Vendor kwanza.",
        });
      }

      const testUrl = `${creds.baseUrl}/api/v1/collections/00000000-0000-0000-0000-000000000000/status`;
      const safeUrl = assertSafeExternalUrl(testUrl);
      const pingRes = await fetchWithTimeout(
        safeUrl.toString(),
        {
          method: "GET",
          headers: buildDaliPayHeaders(creds),
        },
        10000
      );

      if (pingRes.status === 401 || pingRes.status === 403) {
        const errBody: any = await pingRes.json().catch(() => ({}));
        return res.status(401).json({
          success: false,
          message: `DaliPay imekataa funguo (HTTP ${pingRes.status}): ${errBody?.message || errBody?.error || "Hakiki X-Public-Key, X-Secret-Key na X-Key-Id yako."}`,
        });
      }

      // 200 or 404 (collection uuid not found after auth passed) proves DaliPay authenticated the headers!
      if (pingRes.ok || pingRes.status === 404) {
        return res.json({
          success: true,
          environment: creds.environment,
          baseUrl: creds.baseUrl,
          message: `Muunganisho na DaliPay (${creds.baseUrl}) umethibitishwa! Hali: ${creds.environment === "live" ? "PRODUCTION (Live)" : "SANDBOX (Test)"}. Malipo ya wateja yataingia moja kwa moja kwenye akaunti yako ya Vendor.`,
        });
      }

      const rawText = await pingRes.text().catch(() => "");
      return res.status(400).json({
        success: false,
        message: `DaliPay imerudisha HTTP ${pingRes.status}${rawText ? `: ${rawText.slice(0, 140)}` : ""}`,
      });
    } catch (e: any) {
      res.status(400).json({
        success: false,
        message: `Imeshindwa kuwasiliana na DaliPay: ${e.message}`,
      });
    }
  });

  // Initiate DaliPay Payment (Official Collections / USSD STK Push -> Vendor's DaliPay Account)
  // POST https://app.dalipay.co.tz/api/v1/collections
  app.post("/api/dalipay/initiate", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, req.body?.tenantId, { allowUnauthDefault: true });
      if (!tenantId) return;
      const { phone, plan, provider: requestedProvider, businessName, businessType, userId, username, customerName, customerEmail } = req.body || {};
      if (!phone) {
        return res.status(400).json({ error: "Namba ya simu inahitajika (Phone number is required)." });
      }

      const accountNumber = formatTanzaniaAccountNumber(phone);
      if (!accountNumber) {
        return res.status(400).json({
          error: "Namba ya simu si sahihi. Weka namba ya Tanzania yenye tarakimu 10 ikianza na 0 (mfano: 0754123456).",
        });
      }

      const s = await getGlobalServerSettings();
      const creds = resolveDaliPayRuntimeCredentials(s?.daliPayConfig);
      if (!creds.isConfigured) {
        return res.status(503).json({
          error: "Malipo ya simu (DaliPay) bado hayajaunganishwa na Vendor. Tafadhali wasiliana na msimamizi wa mfumo kuweka funguo za DaliPay kwenye Vendor Portal.",
        });
      }

      // Compute authoritative amount on the server from Vendor's subscriptionPricing (never trust client amount)
      const { amount: authoritativeAmount, normalizedPlan } = getPlanPriceAndDays(plan, s?.subscriptionPricing);
      const provider = resolveDaliPayProvider(accountNumber, requestedProvider);
      const channel = mapProviderToChannel(provider);
      const externalId = generateDaliPayExternalId();
      const callbackUrl = buildCallbackUrl(req, s?.daliPayConfig?.callbackUrl);

      const collectionUrl = `${creds.baseUrl}/api/v1/collections`;
      const safeEndpoint = assertSafeExternalUrl(collectionUrl);

      const requestPayload = {
        account_number: accountNumber,
        amount: authoritativeAmount,
        currency: "TZS",
        provider,
        external_id: externalId,
        customer_name: String(customerName || businessName || "Nexus POS Business").slice(0, 80),
        callback_url: callbackUrl,
        webhook_url: callbackUrl,
      };

      const dalipayRes = await fetchWithTimeout(
        safeEndpoint.toString(),
        {
          method: "POST",
          headers: buildDaliPayHeaders(creds),
          body: JSON.stringify(requestPayload),
        },
        15000
      );

      const dalipayData: any = await dalipayRes.json().catch(() => ({}));
      if (!dalipayRes.ok) {
        const errMsg =
          dalipayData?.message ||
          dalipayData?.error ||
          dalipayData?.detail ||
          `DaliPay ilikataa ombi (HTTP ${dalipayRes.status}).`;
        console.warn("[DaliPay Collections] Non-2xx response:", dalipayRes.status, dalipayData);
        return res.status(dalipayRes.status >= 400 && dalipayRes.status < 500 ? 400 : 502).json({
          error: errMsg,
        });
      }

      const d = dalipayData?.data || dalipayData || {};
      const uuid = d.uuid || d.id || "";
      const dalipayReference = d.reference || "";
      const rawStatus = d.status || dalipayData?.status || "PENDING";
      const normalizedStatus = normalizeDaliPayStatus(rawStatus);

      const txRecord = {
        id: `tx_${Date.now()}`,
        reference: externalId,
        externalId,
        uuid,
        dalipayReference,
        amount: authoritativeAmount,
        currency: "TZS",
        phone: accountNumber,
        provider,
        channel,
        status: normalizedStatus,
        rawStatus,
        failureReason: null,
        plan: normalizedPlan,
        tenantId,
        businessName: String(businessName || "Nexus POS Store").slice(0, 100),
        businessType: businessType ? validateBusinessType(businessType, "RETAIL") : undefined,
        userId: userId ? String(userId) : undefined,
        username: username ? String(username) : undefined,
        customerName: String(customerName || businessName || "Business Owner").slice(0, 80),
        customerEmail: String(customerEmail || "").slice(0, 120),
        subscriptionApplied: false,
        createdAt: new Date().toISOString(),
        externalTransactionId: dalipayReference || uuid,
      };

      await saveDaliPayTransaction(txRecord);

      if (normalizedStatus === "COMPLETED") {
        txRecord.subscriptionApplied = true;
        await saveDaliPayTransaction(txRecord);
        await applySubscriptionRenewal(
          txRecord.plan,
          txRecord.reference,
          txRecord.amount,
          txRecord.phone,
          txRecord.channel,
          {
            tenantId: txRecord.tenantId,
            businessType: txRecord.businessType,
            userId: txRecord.userId,
            username: txRecord.username,
            businessName: txRecord.businessName,
          }
        );
      }

      return res.json({
        success: true,
        reference: externalId,
        externalId,
        uuid,
        dalipayReference,
        provider,
        accountNumber,
        amount: authoritativeAmount,
        status: normalizedStatus,
        message: `Ombi la malipo limetumwa kwa ${accountNumber} (${provider}). Tafadhali weka PIN kwenye simu yako kuthibitisha.`,
        ussdPrompt: `Weka PIN yako ya ${provider} kwenye simu (${accountNumber}) ili kukamilisha malipo ya TZS ${authoritativeAmount.toLocaleString()}.`,
        isSimulated: false,
      });
    } catch (e: any) {
      console.error("Error initiating DaliPay payment:", e);
      res.status(502).json({ error: e.message || "Imeshindwa kuanzisha ombi la malipo kwenda DaliPay." });
    }
  });

  // Check DaliPay Payment Status (Live query to DaliPay Check Status API, tenant-scoped)
  app.get("/api/dalipay/status/:reference", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const { reference } = req.params;
      const transactions = await getDaliPayTransactions();
      const tx = transactions.find(
        (t: any) => t.reference === reference || t.externalId === reference || t.uuid === reference
      );

      if (!tx) {
        return res.status(404).json({ error: "Muamala haujapatikana (Transaction not found)." });
      }

      const authUser: AuthTokenPayload | null = (req as any).authUser || null;
      if (tx.tenantId && tx.tenantId !== DEFAULT_TENANT_ID) {
        if (!authUser) {
          return res.status(401).json({ error: "Tafadhali ingia kwenye akaunti yako kwanza." });
        }
        if (!isVendorSession(authUser) && authUser.tenantId !== tx.tenantId) {
          return res.status(403).json({ error: "Huna ruhusa ya kuona muamala huu." });
        }
      }

      if (tx.status === "PENDING") {
        const s = await getGlobalServerSettings();
        const creds = resolveDaliPayRuntimeCredentials(s?.daliPayConfig);

        if (creds.isConfigured) {
          try {
            const statusUrl = tx.uuid
              ? `${creds.baseUrl}/api/v1/collections/${encodeURIComponent(tx.uuid)}/status`
              : `${creds.baseUrl}/api/v1/collections/${encodeURIComponent(tx.externalId || tx.reference)}/status`;
            const safeStatusUrl = assertSafeExternalUrl(statusUrl);

            const statusRes = await fetchWithTimeout(
              safeStatusUrl.toString(),
              {
                method: "GET",
                headers: buildDaliPayHeaders(creds),
              },
              10000
            );

            if (statusRes.ok) {
              const statusPayload: any = await statusRes.json().catch(() => ({}));
              const dataNode = Array.isArray(statusPayload?.data)
                ? statusPayload.data[0]
                : (statusPayload?.data || statusPayload);

              if (dataNode) {
                const rawStatus = dataNode.status || statusPayload?.status || tx.rawStatus;
                const nextStatus = normalizeDaliPayStatus(rawStatus);
                tx.rawStatus = rawStatus;
                if (dataNode.uuid && !tx.uuid) tx.uuid = dataNode.uuid;
                if (dataNode.reference) {
                  tx.dalipayReference = dataNode.reference;
                  tx.externalTransactionId = dataNode.reference;
                }
                if (dataNode.failure_reason) {
                  tx.failureReason = dataNode.failure_reason;
                }

                if (nextStatus !== tx.status) {
                  tx.status = nextStatus;
                  if (nextStatus === "COMPLETED") {
                    tx.completedAt = new Date().toISOString();
                  }
                }

                if (tx.status === "COMPLETED" && !tx.subscriptionApplied) {
                  tx.subscriptionApplied = true;
                  await saveDaliPayTransaction(tx);
                  if (tx.purpose === "SMS_PACKAGE") {
                    await completeSmsPackageOrder(tx.reference, tx);
                  } else {
                    await applySubscriptionRenewal(
                      tx.plan,
                      tx.reference,
                      tx.amount,
                      tx.phone,
                      tx.channel,
                      {
                        tenantId: tx.tenantId,
                        businessType: tx.businessType,
                        userId: tx.userId,
                        username: tx.username,
                        businessName: tx.businessName,
                      }
                    );
                  }
                } else {
                  await saveDaliPayTransaction(tx);
                }
              }
            }
          } catch (pollErr: any) {
            console.warn("[DaliPay Status Poll] Live check warning:", pollErr.message);
          }
        }
      }

      res.json(tx);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // Official DaliPay Webhook Handler (HMAC-SHA256 verified via X-Dalipay-Signature / X-Signature)
  // Mounted on /api/v1/payments/webhook, /api/v1/payment/callback/dalipay, and /api/dalipay/webhook
  async function handleDaliPayWebhook(req: express.Request, res: express.Response) {
    res.setHeader("Content-Type", "application/json");
    try {
      const s = await getGlobalServerSettings();
      const creds = resolveDaliPayRuntimeCredentials(s?.daliPayConfig);
      const signingSecret = creds.webhookSecret || creds.secretKey;

      const sigHeader =
        (req.headers["x-dalipay-signature"] as string | undefined) ||
        (req.headers["x-signature"] as string | undefined);

      if (signingSecret) {
        const rawBody: Buffer | undefined = (req as any).rawBody;
        const isValidSig = verifyDaliPayWebhookSignature(rawBody, sigHeader, signingSecret);
        if (!isValidSig) {
          console.warn("[DaliPay Webhook] Rejected request with invalid or missing HMAC-SHA256 signature.");
          return res.status(401).json({ error: "Invalid webhook signature" });
        }
      }

      const body = req.body || {};
      const eventName = body.event || "";
      const payload = body.data && typeof body.data === "object" ? body.data : body;

      const uuid = payload.uuid || "";
      const externalId = payload.external_id || payload.externalId || "";
      const dalipayRef = payload.reference || payload.transaction_id || "";
      const rawStatus = payload.status || "";
      const normalizedStatus = normalizeDaliPayStatus(rawStatus, eventName);
      const failureReason = payload.failure_reason || null;
      const lookupRef = externalId || dalipayRef || uuid;

      if (!lookupRef) {
        return res.status(400).json({ error: "Missing external_id, uuid, or reference in webhook payload." });
      }

      const transactions = await getDaliPayTransactions();
      let tx = transactions.find(
        (t: any) =>
          (uuid && t.uuid === uuid) ||
          (externalId && (t.externalId === externalId || t.reference === externalId)) ||
          (dalipayRef && (t.dalipayReference === dalipayRef || t.reference === dalipayRef))
      );

      if (!tx) {
        const prov = resolveDaliPayProvider(String(payload.account_number || payload.phone || "0754000000"), payload.provider);
        tx = {
          id: `tx_${Date.now()}`,
          reference: externalId || dalipayRef || uuid,
          externalId: externalId || undefined,
          uuid: uuid || undefined,
          dalipayReference: dalipayRef || undefined,
          amount: Number(payload.amount) || 0,
          currency: payload.currency || "TZS",
          phone: String(payload.account_number || payload.phone || ""),
          provider: prov,
          channel: mapProviderToChannel(prov),
          status: normalizedStatus,
          rawStatus,
          failureReason,
          plan: "MONTHLY",
          businessName: "Nexus POS Business",
          subscriptionApplied: false,
          createdAt: body.timestamp || new Date().toISOString(),
          completedAt: normalizedStatus === "COMPLETED" ? new Date().toISOString() : undefined,
          externalTransactionId: dalipayRef || uuid,
        };
      } else {
        tx.status = normalizedStatus;
        tx.rawStatus = rawStatus || tx.rawStatus;
        if (uuid) tx.uuid = uuid;
        if (dalipayRef) {
          tx.dalipayReference = dalipayRef;
          tx.externalTransactionId = dalipayRef;
        }
        if (failureReason !== null) tx.failureReason = failureReason;
        if (normalizedStatus === "COMPLETED" && !tx.completedAt) {
          tx.completedAt = new Date().toISOString();
        }
      }

      if (tx.status === "COMPLETED" && !tx.subscriptionApplied) {
        tx.subscriptionApplied = true;
        await saveDaliPayTransaction(tx);
        if (tx.purpose === "SMS_PACKAGE") {
          await completeSmsPackageOrder(tx.reference, tx);
        } else {
          await applySubscriptionRenewal(
            tx.plan,
            tx.reference,
            tx.amount,
            tx.phone,
            tx.channel,
            {
              tenantId: tx.tenantId,
              businessType: tx.businessType,
              userId: tx.userId,
              username: tx.username,
              businessName: tx.businessName,
            }
          );
        }
      } else {
        await saveDaliPayTransaction(tx);
      }

      res.json({ received: true, event: eventName || null, reference: tx.reference, status: tx.status });
    } catch (e: any) {
      console.error("[DaliPay Webhook] Error:", e);
      res.status(500).json({ error: e.message });
    }
  }

  app.post("/api/v1/payments/webhook", handleDaliPayWebhook);
  app.post("/api/v1/payment/callback/dalipay", handleDaliPayWebhook);
  app.post("/api/dalipay/webhook", handleDaliPayWebhook);

  // Get DaliPay Transactions History (Vendor sees all; business owners only see their own tenant transactions)
  app.get("/api/dalipay/transactions", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    try {
      const txs = await getDaliPayTransactions();
      if (isVendorSession(authUser)) {
        return res.json(txs);
      }
      const scoped = txs.filter(
        (t: any) => t?.tenantId === authUser.tenantId || (!t?.tenantId && authUser.tenantId === DEFAULT_TENANT_ID)
      );
      res.json(scoped);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ==========================================
  // VENDOR SMS AGGREGATOR POOL, PACKAGES & RESELLER PROXY
  // Credentials remain strictly server-side; tenant balances are authoritative here.
  // ==========================================
  const SMS_CONFIG_FILE = path.join(process.cwd(), "sms_config.json");
  const SMS_LEDGER_FILE = path.join(process.cwd(), "sms_ledger.json");
  const ALLOWED_SMS_PROVIDERS = ["NEXTSMS", "BEEM", "AFRICASTALKING", "CUSTOM_HTTP"] as const;
  type SmsProviderKind = typeof ALLOWED_SMS_PROVIDERS[number];

  interface ServerSmsPackage {
    id: string;
    name: string;
    description: string;
    credits: number;
    priceTZS: number;
    active: boolean;
    popular: boolean;
    createdAt: string;
    updatedAt?: string;
  }

  interface ServerSmsConfig {
    enabled: boolean;
    provider: SmsProviderKind;
    senderId: string;
    username: string;
    apiKey: string;
    apiSecret: string;
    customUrl: string;
    masterPoolBalance: number;
    totalPurchasedFromAggregator: number;
    totalAllocatedToUsers: number;
    totalSentViaPool: number;
    packages: ServerSmsPackage[];
    updatedAt?: string;
  }

  interface ServerSmsLedger {
    tenantBalances: Record<string, number>;
    tenantStats: Record<string, { totalPurchasedCredits: number; totalSentCredits: number; lastActivityAt?: string }>;
    transactions: any[];
    pendingOrders: Record<string, any>;
  }

  let smsMutexChain: Promise<any> = Promise.resolve();
  function runSmsAtomic<T>(fn: () => Promise<T>): Promise<T> {
    const next = smsMutexChain.then(fn, fn);
    smsMutexChain = next.catch(() => {});
    return next;
  }

  function defaultSmsPackages(): ServerSmsPackage[] {
    const now = new Date().toISOString();
    return [
      {
        id: "sms_pkg_starter",
        name: "Kifurushi cha Kuanzia (100 SMS)",
        description: "Inafaa kwa maduka madogo na taarifa za wateja wa kila siku.",
        credits: 100,
        priceTZS: 3500,
        active: true,
        popular: false,
        createdAt: now,
      },
      {
        id: "sms_pkg_business",
        name: "Kifurushi cha Biashara (500 SMS)",
        description: "Chaguo maarufu kwa biashara zinazokua na kampeni za ofa.",
        credits: 500,
        priceTZS: 15000,
        active: true,
        popular: true,
        createdAt: now,
      },
      {
        id: "sms_pkg_pro",
        name: "Kifurushi Kikubwa (1,000 SMS)",
        description: "Bei nafuu zaidi kwa SMS moja kwa matawi na wateja wengi.",
        credits: 1000,
        priceTZS: 27000,
        active: true,
        popular: false,
        createdAt: now,
      },
    ];
  }

  function normalizeSmsProvider(raw?: string): SmsProviderKind {
    const upper = String(raw || "NEXTSMS").trim().toUpperCase();
    if (upper === "BEEM" || upper === "BEEM_AFRICA") return "BEEM";
    if (upper === "AFRICASTALKING" || upper === "AFRICAS_TALKING" || upper === "AT") return "AFRICASTALKING";
    if (upper === "CUSTOM_HTTP" || upper === "CUSTOM") return "CUSTOM_HTTP";
    return "NEXTSMS";
  }

  function getSmsProviderLabel(provider: SmsProviderKind): string {
    switch (provider) {
      case "BEEM": return "Beem Africa";
      case "AFRICASTALKING": return "Africa's Talking";
      case "CUSTOM_HTTP": return "Custom HTTP Gateway";
      case "NEXTSMS":
      default:
        return "NextSMS";
    }
  }

  function assertSafeSmsCustomUrl(rawUrl: string): string {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) {
      throw new Error("Weka HTTPS Endpoint URL ya SMS Aggregator.");
    }
    const parsed = assertSafeExternalUrl(trimmed);
    if (parsed.protocol !== "https:") {
      throw new Error("SMS Endpoint URL lazima itumie HTTPS.");
    }
    return parsed.toString();
  }

  async function loadSmsConfig(): Promise<ServerSmsConfig> {
    if (fs.existsSync(SMS_CONFIG_FILE)) {
      try {
        const raw = await fs.promises.readFile(SMS_CONFIG_FILE, "utf-8");
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          return {
            enabled: parsed.enabled !== undefined ? Boolean(parsed.enabled) : true,
            provider: normalizeSmsProvider(parsed.provider),
            senderId: String(parsed.senderId || "").trim(),
            username: String(parsed.username || "").trim(),
            apiKey: String(parsed.apiKey || "").trim(),
            apiSecret: String(parsed.apiSecret || "").trim(),
            customUrl: String(parsed.customUrl || "").trim(),
            masterPoolBalance: Math.max(0, Math.floor(Number(parsed.masterPoolBalance) || 0)),
            totalPurchasedFromAggregator: Math.max(0, Math.floor(Number(parsed.totalPurchasedFromAggregator) || 0)),
            totalAllocatedToUsers: Math.max(0, Math.floor(Number(parsed.totalAllocatedToUsers) || 0)),
            totalSentViaPool: Math.max(0, Math.floor(Number(parsed.totalSentViaPool) || 0)),
            packages: Array.isArray(parsed.packages) ? parsed.packages : defaultSmsPackages(),
            updatedAt: parsed.updatedAt,
          };
        }
      } catch (err) {
        console.warn("[SMS Config] Failed to parse sms_config.json:", err);
      }
    }
    return {
      enabled: true,
      provider: normalizeSmsProvider(process.env.SMS_PROVIDER),
      senderId: String(process.env.SMS_SENDER_ID || "").trim(),
      username: String(process.env.SMS_USERNAME || "").trim(),
      apiKey: "",
      apiSecret: "",
      customUrl: String(process.env.SMS_CUSTOM_URL || "").trim(),
      masterPoolBalance: 0,
      totalPurchasedFromAggregator: 0,
      totalAllocatedToUsers: 0,
      totalSentViaPool: 0,
      packages: defaultSmsPackages(),
    };
  }

  async function saveSmsConfig(cfg: ServerSmsConfig): Promise<void> {
    cfg.updatedAt = new Date().toISOString();
    await writeJsonAtomic(SMS_CONFIG_FILE, cfg);
  }

  function resolveSmsRuntimeCredentials(cfg: ServerSmsConfig) {
    const envProvider = (process.env.SMS_PROVIDER || "").trim();
    const envSenderId = (process.env.SMS_SENDER_ID || "").trim();
    const envUsername = (process.env.SMS_USERNAME || "").trim();
    const envApiKey = (process.env.SMS_API_KEY || "").trim();
    const envApiSecret = (process.env.SMS_API_SECRET || "").trim();
    const envCustomUrl = (process.env.SMS_CUSTOM_URL || "").trim();

    const provider = envProvider ? normalizeSmsProvider(envProvider) : cfg.provider;
    const senderId = envSenderId || cfg.senderId;
    const username = envUsername || cfg.username;
    const apiKey = envApiKey || cfg.apiKey;
    const apiSecret = envApiSecret || cfg.apiSecret;
    const customUrl = envCustomUrl || cfg.customUrl;

    let isConfigured = false;
    if (senderId) {
      if (provider === "NEXTSMS") isConfigured = Boolean(apiKey || (username && apiSecret));
      else if (provider === "BEEM") isConfigured = Boolean(apiKey && apiSecret);
      else if (provider === "AFRICASTALKING") isConfigured = Boolean(apiKey && username);
      else if (provider === "CUSTOM_HTTP") isConfigured = Boolean(customUrl);
    }

    return {
      enabled: cfg.enabled,
      provider,
      senderId,
      username,
      apiKey,
      apiSecret,
      customUrl,
      configuredViaEnv: Boolean(envApiKey || envApiSecret),
      isConfigured,
    };
  }

  function sanitizeSmsConfigForVendor(cfg: ServerSmsConfig) {
    const runtime = resolveSmsRuntimeCredentials(cfg);
    return {
      enabled: cfg.enabled,
      provider: runtime.provider,
      senderId: runtime.senderId,
      username: runtime.username,
      customUrl: runtime.customUrl,
      hasApiKey: Boolean(runtime.apiKey),
      hasApiSecret: Boolean(runtime.apiSecret),
      isConfigured: runtime.isConfigured,
      configuredViaEnv: runtime.configuredViaEnv,
      masterPoolBalance: cfg.masterPoolBalance,
      totalPurchasedFromAggregator: cfg.totalPurchasedFromAggregator,
      totalAllocatedToUsers: cfg.totalAllocatedToUsers,
      totalSentViaPool: cfg.totalSentViaPool,
      updatedAt: cfg.updatedAt,
    };
  }

  async function loadSmsLedger(): Promise<ServerSmsLedger> {
    if (fs.existsSync(SMS_LEDGER_FILE)) {
      try {
        const raw = await fs.promises.readFile(SMS_LEDGER_FILE, "utf-8");
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          return {
            tenantBalances: parsed.tenantBalances && typeof parsed.tenantBalances === "object" ? parsed.tenantBalances : {},
            tenantStats: parsed.tenantStats && typeof parsed.tenantStats === "object" ? parsed.tenantStats : {},
            transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
            pendingOrders: parsed.pendingOrders && typeof parsed.pendingOrders === "object" ? parsed.pendingOrders : {},
          };
        }
      } catch (err) {
        console.warn("[SMS Ledger] Failed to parse sms_ledger.json:", err);
      }
    }
    return {
      tenantBalances: {},
      tenantStats: {},
      transactions: [],
      pendingOrders: {},
    };
  }

  async function saveSmsLedger(ledger: ServerSmsLedger): Promise<void> {
    ledger.transactions = ledger.transactions.slice(0, 5000);
    await writeJsonAtomic(SMS_LEDGER_FILE, ledger);
  }

  function pushSmsTransaction(ledger: ServerSmsLedger, tx: any) {
    ledger.transactions.unshift({
      id: `sms_tx_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      createdAt: new Date().toISOString(),
      ...tx,
    });
  }

  function calculateSmsSegments(text: string): number {
    const content = String(text || "");
    if (!content.length) return 0;
    // Detect characters outside standard GSM-7 basic charset
    const isUnicode = /[^\u0000-\u007F£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ€]/.test(content);
    if (isUnicode) {
      return content.length <= 70 ? 1 : Math.ceil(content.length / 67);
    }
    return content.length <= 160 ? 1 : Math.ceil(content.length / 153);
  }

  function normalizeSmsPhone(raw: string): string | null {
    const digits = String(raw || "").replace(/[^0-9]/g, "");
    if (!digits) return null;
    if (digits.startsWith("255") && digits.length === 12) return digits;
    if (digits.startsWith("0") && digits.length === 10 && (digits[1] === "6" || digits[1] === "7")) {
      return `255${digits.slice(1)}`;
    }
    if (digits.length === 9 && (digits.startsWith("6") || digits.startsWith("7"))) {
      return `255${digits}`;
    }
    if (digits.length >= 10 && digits.length <= 15) return digits;
    return null;
  }

  async function dispatchSmsViaAggregator(
    creds: ReturnType<typeof resolveSmsRuntimeCredentials>,
    recipientE164Digits: string,
    message: string
  ): Promise<{ ok: boolean; error?: string; providerMessageId?: string }> {
    try {
      if (creds.provider === "NEXTSMS") {
        const url = assertSafeExternalUrl("https://messaging-service.co.tz/api/sms/v1/text/single");
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
          "Accept": "application/json",
        };
        if (creds.username && (creds.apiSecret || creds.apiKey)) {
          const pwd = creds.apiSecret || creds.apiKey;
          headers["Authorization"] = `Basic ${Buffer.from(`${creds.username}:${pwd}`).toString("base64")}`;
        } else {
          headers["Authorization"] = `Bearer ${creds.apiKey}`;
        }
        const res = await fetchWithTimeout(
          url.toString(),
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              from: creds.senderId,
              to: recipientE164Digits,
              text: message,
            }),
          },
          15000
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data?.message || data?.error || `NextSMS HTTP ${res.status}` };
        }
        const msgEntry = Array.isArray(data?.messages) ? data.messages[0] : null;
        const groupName = String(msgEntry?.status?.groupName || "").toUpperCase();
        if (groupName === "REJECTED" || groupName === "UNDELIVERABLE") {
          return { ok: false, error: msgEntry?.status?.description || "SMS rejected by NextSMS." };
        }
        return { ok: true, providerMessageId: msgEntry?.messageId || undefined };
      }

      if (creds.provider === "BEEM") {
        const url = assertSafeExternalUrl("https://apisms.beem.africa/v1/send");
        const authToken = Buffer.from(`${creds.apiKey}:${creds.apiSecret}`).toString("base64");
        const res = await fetchWithTimeout(
          url.toString(),
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Accept": "application/json",
              "Authorization": `Basic ${authToken}`,
            },
            body: JSON.stringify({
              source_addr: creds.senderId,
              schedule_time: "",
              encoding: 0,
              message,
              recipients: [{ recipient_id: 1, dest_addr: recipientE164Digits }],
            }),
          },
          15000
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok || (data?.successful === false)) {
          return { ok: false, error: data?.message || `Beem HTTP ${res.status}` };
        }
        return { ok: true, providerMessageId: data?.request_id ? String(data.request_id) : undefined };
      }

      if (creds.provider === "AFRICASTALKING") {
        const url = assertSafeExternalUrl("https://api.africastalking.com/version1/messaging");
        const params = new URLSearchParams();
        params.set("username", creds.username);
        params.set("to", `+${recipientE164Digits}`);
        params.set("message", message);
        params.set("from", creds.senderId);
        const res = await fetchWithTimeout(
          url.toString(),
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "Accept": "application/json",
              "apiKey": creds.apiKey,
            },
            body: params.toString(),
          },
          15000
        );
        const data: any = await res.json().catch(() => ({}));
        if (!res.ok) {
          return { ok: false, error: data?.message || `Africa's Talking HTTP ${res.status}` };
        }
        const rec = data?.SMSMessageData?.Recipients?.[0];
        if (rec && Number(rec.statusCode) >= 400) {
          return { ok: false, error: rec.status || "Rejected by Africa's Talking." };
        }
        return { ok: true, providerMessageId: rec?.messageId || undefined };
      }

      // CUSTOM_HTTP
      const safeCustomUrl = assertSafeSmsCustomUrl(creds.customUrl);
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "Accept": "application/json",
      };
      if (creds.apiKey) {
        headers["Authorization"] = `Bearer ${creds.apiKey}`;
      }
      if (creds.apiSecret) {
        headers["X-API-Secret"] = creds.apiSecret;
      }
      const res = await fetchWithTimeout(
        safeCustomUrl,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            to: recipientE164Digits,
            from: creds.senderId,
            sender_id: creds.senderId,
            message,
            username: creds.username || undefined,
          }),
        },
        15000
      );
      if (!res.ok) {
        const errData: any = await res.json().catch(() => ({}));
        return { ok: false, error: errData?.message || errData?.error || `Gateway HTTP ${res.status}` };
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || "Imeshindwa kuwasiliana na SMS Aggregator." };
    }
  }

  async function resolveSmsTenantMetaList(ledger: ServerSmsLedger) {
    const partitions = await listAllTenantPartitions();
    const seen = new Map<string, any>();

    for (const part of partitions) {
      if (seen.has(part.tenantId)) continue;
      try {
        const pData = await readPartitionFileSafe(part.businessType, part.tenantId);
        if (!pData || typeof pData !== "object") continue;
        const users: any[] = Array.isArray(pData.users) ? pData.users : [];
        const owner =
          users.find((u: any) => {
            const role = String(u?.role || "").toUpperCase();
            return role === "OWNER" || role === "ADMIN" || role === "SUPER_ADMIN";
          }) ||
          users.find((u: any) => String(u?.role || "").toUpperCase() !== "VENDOR") ||
          null;

        const tId = part.tenantId;
        const stats = ledger.tenantStats[tId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
        seen.set(tId, {
          tenantId: tId,
          businessName: String(pData.settings?.storeName || owner?.businessName || (tId === DEFAULT_TENANT_ID ? "Default Store" : tId)),
          ownerName: String(owner?.name || owner?.username || "Owner"),
          username: String(owner?.username || ""),
          email: String(owner?.email || pData.settings?.storeEmail || ""),
          phone: String(owner?.phone || pData.settings?.storePhone || ""),
          businessType: validateBusinessType(pData.settings?.businessType || part.businessType, "RETAIL"),
          smsBalance: Math.max(0, Math.floor(Number(ledger.tenantBalances[tId]) || 0)),
          totalPurchasedCredits: Math.max(0, Math.floor(Number(stats.totalPurchasedCredits) || 0)),
          totalSentCredits: Math.max(0, Math.floor(Number(stats.totalSentCredits) || 0)),
          lastActivityAt: stats.lastActivityAt,
        });
      } catch {}
    }

    // Ensure any tenant present in ledger balances still appears even if partition was archived
    for (const [tId, bal] of Object.entries(ledger.tenantBalances)) {
      if (seen.has(tId)) continue;
      const stats = ledger.tenantStats[tId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
      seen.set(tId, {
        tenantId: tId,
        businessName: tId,
        ownerName: tId,
        username: "",
        email: "",
        phone: "",
        businessType: "RETAIL",
        smsBalance: Math.max(0, Math.floor(Number(bal) || 0)),
        totalPurchasedCredits: Math.max(0, Math.floor(Number(stats.totalPurchasedCredits) || 0)),
        totalSentCredits: Math.max(0, Math.floor(Number(stats.totalSentCredits) || 0)),
        lastActivityAt: stats.lastActivityAt,
      });
    }

    return Array.from(seen.values()).sort((a, b) => b.smsBalance - a.smsBalance || a.businessName.localeCompare(b.businessName));
  }

  async function readPartitionFileSafe(bType: string, tenantId: string): Promise<any | null> {
    try {
      const p = getPartitionFilePath(bType, tenantId);
      if (!fs.existsSync(p)) return null;
      const raw = await fs.promises.readFile(p, "utf-8");
      if (!raw.trim()) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async function completeSmsPackageOrder(reference: string, txMeta?: any): Promise<{ completed: boolean; alreadyCompleted?: boolean; newBalance?: number }> {
    return runSmsAtomic(async () => {
      const ledger = await loadSmsLedger();
      const order = ledger.pendingOrders[reference];
      if (!order) {
        return { completed: false };
      }
      if (order.status === "COMPLETED") {
        return { completed: true, alreadyCompleted: true, newBalance: ledger.tenantBalances[order.tenantId] || 0 };
      }

      const cfg = await loadSmsConfig();
      const credits = Math.max(1, Math.floor(Number(order.credits) || 0));
      const tenantId = String(order.tenantId);

      // Deduct from vendor master pool safely (never deny credits for an already-verified paid order)
      const hadEnoughPool = cfg.masterPoolBalance >= credits;
      const poolDeduction = Math.min(cfg.masterPoolBalance, credits);
      cfg.masterPoolBalance = Math.max(0, cfg.masterPoolBalance - poolDeduction);
      cfg.totalAllocatedToUsers += credits;
      await saveSmsConfig(cfg);

      const currentBal = Math.max(0, Math.floor(Number(ledger.tenantBalances[tenantId]) || 0));
      const newBal = currentBal + credits;
      ledger.tenantBalances[tenantId] = newBal;

      const prevStats = ledger.tenantStats[tenantId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
      ledger.tenantStats[tenantId] = {
        totalPurchasedCredits: (prevStats.totalPurchasedCredits || 0) + credits,
        totalSentCredits: prevStats.totalSentCredits || 0,
        lastActivityAt: new Date().toISOString(),
      };

      order.status = "COMPLETED";
      order.completedAt = new Date().toISOString();
      if (txMeta?.dalipayReference) order.dalipayReference = txMeta.dalipayReference;
      ledger.pendingOrders[reference] = order;

      pushSmsTransaction(ledger, {
        type: "PACKAGE_PURCHASE",
        tenantId,
        businessName: order.businessName || txMeta?.businessName || tenantId,
        ownerName: order.ownerName || txMeta?.customerName || "",
        creditsDelta: credits,
        balanceAfter: newBal,
        poolBalanceAfter: cfg.masterPoolBalance,
        amountTZS: order.amountTZS,
        packageId: order.packageId,
        packageName: order.packageName,
        paymentReference: reference,
        note: hadEnoughPool
          ? `Malipo yamethibitishwa (${order.provider || "DaliPay"})`
          : `Malipo yamethibitishwa - Pool ilipungua kwa SMS ${credits - poolDeduction}, ongeza salio la Pool.`,
        createdBy: "DALIPAY_VERIFIED",
      });

      await saveSmsLedger(ledger);
      return { completed: true, newBalance: newBal };
    });
  }

  // --- VENDOR SMS MANAGEMENT ROUTES (requireVendor strictly enforced) ---
  app.get("/api/vendor/sms/overview", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const [cfg, ledger, globalSettings] = await Promise.all([
        loadSmsConfig(),
        loadSmsLedger(),
        getGlobalServerSettings(),
      ]);
      const tenants = await resolveSmsTenantMetaList(ledger);
      const daliPayCreds = resolveDaliPayRuntimeCredentials(globalSettings?.daliPayConfig);
      res.json({
        config: sanitizeSmsConfigForVendor(cfg),
        packages: cfg.packages,
        tenants,
        transactions: ledger.transactions.slice(0, 300),
        dalipayConfigured: daliPayCreds.isConfigured,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kupakia taarifa za SMS." });
    }
  });

  app.post("/api/vendor/sms/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const body = req.body || {};
      const updated = await runSmsAtomic(async () => {
        const cfg = await loadSmsConfig();
        const provider = normalizeSmsProvider(body.provider ?? cfg.provider);
        const senderId = typeof body.senderId === "string" ? body.senderId.trim().slice(0, 15) : cfg.senderId;
        const username = typeof body.username === "string" ? body.username.trim().slice(0, 120) : cfg.username;
        const enabled = body.enabled !== undefined ? Boolean(body.enabled) : cfg.enabled;

        let customUrl = cfg.customUrl;
        if (typeof body.customUrl === "string") {
          const rawUrl = body.customUrl.trim();
          if (rawUrl) {
            customUrl = assertSafeSmsCustomUrl(rawUrl);
          } else if (provider !== "CUSTOM_HTTP") {
            customUrl = "";
          } else {
            customUrl = "";
          }
        }
        if (provider === "CUSTOM_HTTP" && customUrl) {
          customUrl = assertSafeSmsCustomUrl(customUrl);
        }

        // Preserve existing secrets if left blank or masked
        const incomingKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
        const incomingSecret = typeof body.apiSecret === "string" ? body.apiSecret.trim() : "";

        cfg.enabled = enabled;
        cfg.provider = provider;
        cfg.senderId = senderId;
        cfg.username = username;
        cfg.customUrl = customUrl;
        if (incomingKey && !isBrowserAutofilledVendorPassword(incomingKey)) {
          cfg.apiKey = incomingKey;
        }
        if (incomingSecret && !isBrowserAutofilledVendorPassword(incomingSecret)) {
          cfg.apiSecret = incomingSecret;
        }

        await saveSmsConfig(cfg);
        return sanitizeSmsConfigForVendor(cfg);
      });
      res.json({ success: true, config: updated });
    } catch (e: any) {
      res.status(400).json({ error: e.message || "Imeshindwa kuhifadhi mipangilio ya SMS." });
    }
  });

  app.post("/api/vendor/sms/pool/topup", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const vendor = requireVendor(req, res);
    if (!vendor) return;
    try {
      const credits = Math.floor(Number(req.body?.credits));
      const costTZS = Math.max(0, Math.floor(Number(req.body?.costTZS) || 0));
      const note = String(req.body?.note || "").trim().slice(0, 200);
      if (!Number.isFinite(credits) || credits <= 0 || credits > 10_000_000) {
        return res.status(400).json({ error: "Weka idadi sahihi ya SMS (zaidi ya 0)." });
      }

      const result = await runSmsAtomic(async () => {
        const [cfg, ledger] = await Promise.all([loadSmsConfig(), loadSmsLedger()]);
        cfg.masterPoolBalance += credits;
        cfg.totalPurchasedFromAggregator += credits;
        await saveSmsConfig(cfg);

        pushSmsTransaction(ledger, {
          type: "POOL_TOPUP",
          creditsDelta: credits,
          poolBalanceAfter: cfg.masterPoolBalance,
          amountTZS: costTZS || undefined,
          note: note || `SMS ${credits.toLocaleString()} zimeongezwa kwenye Pool Kuu`,
          createdBy: vendor.username,
        });
        await saveSmsLedger(ledger);
        return sanitizeSmsConfigForVendor(cfg);
      });

      res.json({ success: true, config: result });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kuongeza salio la SMS Pool." });
    }
  });

  app.post("/api/vendor/sms/packages", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const name = String(req.body?.name || "").trim().slice(0, 80);
      const description = String(req.body?.description || "").trim().slice(0, 240);
      const credits = Math.floor(Number(req.body?.credits));
      const priceTZS = Math.floor(Number(req.body?.priceTZS));
      const active = req.body?.active !== undefined ? Boolean(req.body.active) : true;
      const popular = Boolean(req.body?.popular);

      if (!name) return res.status(400).json({ error: "Weka jina la kifurushi." });
      if (!Number.isFinite(credits) || credits <= 0 || credits > 1_000_000) {
        return res.status(400).json({ error: "Weka idadi sahihi ya SMS kwa kifurushi." });
      }
      if (!Number.isFinite(priceTZS) || priceTZS < 100 || priceTZS > 100_000_000) {
        return res.status(400).json({ error: "Weka bei sahihi ya TZS (angalau TZS 100)." });
      }

      const packages = await runSmsAtomic(async () => {
        const cfg = await loadSmsConfig();
        const pkg: ServerSmsPackage = {
          id: `sms_pkg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
          name,
          description,
          credits,
          priceTZS,
          active,
          popular,
          createdAt: new Date().toISOString(),
        };
        cfg.packages.push(pkg);
        await saveSmsConfig(cfg);
        return cfg.packages;
      });
      res.json({ success: true, packages });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.put("/api/vendor/sms/packages/:id", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const pkgId = String(req.params.id || "").trim();
      const packages = await runSmsAtomic(async () => {
        const cfg = await loadSmsConfig();
        const idx = cfg.packages.findIndex((p) => p.id === pkgId);
        if (idx < 0) {
          throw new Error("Kifurushi hakijapatikana.");
        }
        const prev = cfg.packages[idx];
        const nextCredits = req.body?.credits !== undefined ? Math.floor(Number(req.body.credits)) : prev.credits;
        const nextPrice = req.body?.priceTZS !== undefined ? Math.floor(Number(req.body.priceTZS)) : prev.priceTZS;
        if (!Number.isFinite(nextCredits) || nextCredits <= 0 || nextCredits > 1_000_000) {
          throw new Error("Idadi ya SMS si sahihi.");
        }
        if (!Number.isFinite(nextPrice) || nextPrice < 100 || nextPrice > 100_000_000) {
          throw new Error("Bei ya TZS si sahihi (angalau TZS 100).");
        }
        cfg.packages[idx] = {
          ...prev,
          name: typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim().slice(0, 80) : prev.name,
          description: typeof req.body?.description === "string" ? req.body.description.trim().slice(0, 240) : prev.description,
          credits: nextCredits,
          priceTZS: nextPrice,
          active: req.body?.active !== undefined ? Boolean(req.body.active) : prev.active,
          popular: req.body?.popular !== undefined ? Boolean(req.body.popular) : prev.popular,
          updatedAt: new Date().toISOString(),
        };
        await saveSmsConfig(cfg);
        return cfg.packages;
      });
      res.json({ success: true, packages });
    } catch (e: any) {
      res.status(e.message === "Kifurushi hakijapatikana." ? 404 : 400).json({ error: e.message });
    }
  });

  app.delete("/api/vendor/sms/packages/:id", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const pkgId = String(req.params.id || "").trim();
      const packages = await runSmsAtomic(async () => {
        const cfg = await loadSmsConfig();
        const before = cfg.packages.length;
        cfg.packages = cfg.packages.filter((p) => p.id !== pkgId);
        if (cfg.packages.length === before) {
          throw new Error("Kifurushi hakijapatikana.");
        }
        await saveSmsConfig(cfg);
        return cfg.packages;
      });
      res.json({ success: true, packages });
    } catch (e: any) {
      res.status(e.message === "Kifurushi hakijapatikana." ? 404 : 500).json({ error: e.message });
    }
  });

  app.post("/api/vendor/sms/allocate", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const vendor = requireVendor(req, res);
    if (!vendor) return;
    try {
      const rawTenantId = String(req.body?.tenantId || "").trim();
      const tenantId = validateTenantId(rawTenantId, "");
      if (!tenantId) {
        return res.status(400).json({ error: "Chagua mmiliki wa biashara sahihi." });
      }
      const mode: "ADD" | "DEDUCT" = req.body?.mode === "DEDUCT" ? "DEDUCT" : "ADD";
      const credits = Math.floor(Number(req.body?.credits));
      const amountTZS = Math.max(0, Math.floor(Number(req.body?.amountTZS) || 0));
      const note = String(req.body?.note || "").trim().slice(0, 200);
      const businessName = String(req.body?.businessName || tenantId).trim().slice(0, 100);
      const ownerName = String(req.body?.ownerName || "").trim().slice(0, 100);
      const returnToPool = req.body?.returnToPool !== false;

      if (!Number.isFinite(credits) || credits <= 0 || credits > 1_000_000) {
        return res.status(400).json({ error: "Weka idadi sahihi ya SMS (zaidi ya 0)." });
      }

      const result = await runSmsAtomic(async () => {
        const [cfg, ledger] = await Promise.all([loadSmsConfig(), loadSmsLedger()]);
        const currentBal = Math.max(0, Math.floor(Number(ledger.tenantBalances[tenantId]) || 0));

        if (mode === "ADD") {
          if (cfg.masterPoolBalance < credits) {
            throw new Error(
              `Salio la Pool Kuu halitoshi. Zimebaki SMS ${cfg.masterPoolBalance.toLocaleString()}, unajaribu kugawa ${credits.toLocaleString()}. Ongeza salio la Pool kwanza.`
            );
          }
          cfg.masterPoolBalance -= credits;
          cfg.totalAllocatedToUsers += credits;
          const newBal = currentBal + credits;
          ledger.tenantBalances[tenantId] = newBal;
          const prevStats = ledger.tenantStats[tenantId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
          ledger.tenantStats[tenantId] = {
            totalPurchasedCredits: (prevStats.totalPurchasedCredits || 0) + credits,
            totalSentCredits: prevStats.totalSentCredits || 0,
            lastActivityAt: new Date().toISOString(),
          };
          pushSmsTransaction(ledger, {
            type: "MANUAL_ALLOCATION",
            tenantId,
            businessName,
            ownerName,
            creditsDelta: credits,
            balanceAfter: newBal,
            poolBalanceAfter: cfg.masterPoolBalance,
            amountTZS: amountTZS || undefined,
            note: note || `Vendor amegawa SMS ${credits.toLocaleString()}`,
            createdBy: vendor.username,
          });
          await Promise.all([saveSmsConfig(cfg), saveSmsLedger(ledger)]);
          return { newBalance: newBal, config: sanitizeSmsConfigForVendor(cfg) };
        }

        // DEDUCT
        if (currentBal < credits) {
          throw new Error(
            `Mmiliki huyu ana salio la SMS ${currentBal.toLocaleString()} pekee. Huwezi kupunguza ${credits.toLocaleString()}.`
          );
        }
        const newBal = currentBal - credits;
        ledger.tenantBalances[tenantId] = newBal;
        if (returnToPool) {
          cfg.masterPoolBalance += credits;
          cfg.totalAllocatedToUsers = Math.max(0, cfg.totalAllocatedToUsers - credits);
        }
        const prevStats = ledger.tenantStats[tenantId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
        ledger.tenantStats[tenantId] = {
          ...prevStats,
          lastActivityAt: new Date().toISOString(),
        };
        pushSmsTransaction(ledger, {
          type: "MANUAL_DEDUCTION",
          tenantId,
          businessName,
          ownerName,
          creditsDelta: -credits,
          balanceAfter: newBal,
          poolBalanceAfter: cfg.masterPoolBalance,
          note: note || (returnToPool ? "SMS zimepunguzwa na kurudishwa Pool Kuu" : "SMS zimepunguzwa na Vendor"),
          createdBy: vendor.username,
        });
        await Promise.all([saveSmsConfig(cfg), saveSmsLedger(ledger)]);
        return { newBalance: newBal, config: sanitizeSmsConfigForVendor(cfg) };
      });

      res.json({ success: true, ...result });
    } catch (e: any) {
      res.status(400).json({ error: e.message || "Imeshindwa kugawa SMS." });
    }
  });

  app.post("/api/vendor/sms/test", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const phone = normalizeSmsPhone(req.body?.phone || "");
      const message = String(req.body?.message || "Nexus POS: Majaribio ya muunganisho wa SMS Aggregator yamefanikiwa!").trim().slice(0, 320);
      if (!phone) {
        return res.status(400).json({ error: "Weka namba sahihi ya simu ya majaribio (mfano: 0754123456)." });
      }
      const cfg = await loadSmsConfig();
      const creds = resolveSmsRuntimeCredentials(cfg);
      if (!creds.isConfigured) {
        return res.status(400).json({ error: "Kamilisha API credentials na Sender ID kabla ya kufanya majaribio." });
      }
      const dispatch = await dispatchSmsViaAggregator(creds, phone, message);
      if (!dispatch.ok) {
        return res.status(502).json({ success: false, error: dispatch.error || "SMS ya majaribio imeshindikana." });
      }
      res.json({ success: true, message: `SMS ya majaribio imetumwa kwenda +${phone} kupitia ${getSmsProviderLabel(creds.provider)}.` });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // --- TENANT (BUSINESS OWNER) SMS WALLET, PACKAGE PURCHASE & SEND PROXY ---
  app.get("/api/sms/wallet", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, undefined, { allowUnauthDefault: false });
    if (!tenantId) return;
    try {
      const [cfg, ledger, globalSettings] = await Promise.all([
        loadSmsConfig(),
        loadSmsLedger(),
        getGlobalServerSettings(),
      ]);
      const creds = resolveSmsRuntimeCredentials(cfg);
      const daliPayCreds = resolveDaliPayRuntimeCredentials(globalSettings?.daliPayConfig);
      const balance = Math.max(0, Math.floor(Number(ledger.tenantBalances[tenantId]) || 0));
      const transactions = ledger.transactions.filter((t: any) => t.tenantId === tenantId).slice(0, 100);
      const pendingOrders = Object.values(ledger.pendingOrders)
        .filter((o: any) => o.tenantId === tenantId)
        .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 20);

      res.json({
        balance,
        platformSmsReady: Boolean(creds.enabled && creds.isConfigured),
        dalipayConfigured: daliPayCreds.isConfigured,
        senderId: creds.senderId || "NEXUS",
        providerLabel: getSmsProviderLabel(creds.provider),
        masterPoolAvailable: cfg.masterPoolBalance,
        packages: cfg.packages.filter((p) => p.active),
        transactions,
        pendingOrders,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Imeshindwa kupakia salio la SMS." });
    }
  });

  app.post("/api/sms/purchase/initiate", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, req.body?.tenantId, { allowUnauthDefault: false });
    if (!tenantId) return;
    try {
      const packageId = String(req.body?.packageId || "").trim();
      const phone = req.body?.phone;
      const requestedProvider = req.body?.provider;
      const businessName = String(req.body?.businessName || authUser.username || "Nexus POS Business").slice(0, 100);
      const ownerName = String(req.body?.customerName || authUser.username || "Business Owner").slice(0, 80);

      const accountNumber = formatTanzaniaAccountNumber(phone);
      if (!accountNumber) {
        return res.status(400).json({
          error: "Namba ya simu si sahihi. Weka namba ya Tanzania yenye tarakimu 10 ikianza na 0 (mfano: 0754123456).",
        });
      }

      const [cfg, globalSettings] = await Promise.all([loadSmsConfig(), getGlobalServerSettings()]);
      const pkg = cfg.packages.find((p) => p.id === packageId && p.active);
      if (!pkg) {
        return res.status(404).json({ error: "Kifurushi cha SMS hakijapatikana au kimezimwa." });
      }
      if (cfg.masterPoolBalance < pkg.credits) {
        return res.status(409).json({
          error: "Samahani, salio la SMS kwenye mfumo mkuu halitoshi kwa kifurushi hiki kwa sasa. Tafadhali wasiliana na Vendor.",
        });
      }

      const creds = resolveDaliPayRuntimeCredentials(globalSettings?.daliPayConfig);
      if (!creds.isConfigured) {
        return res.status(503).json({
          error: "Malipo ya simu (DaliPay) bado hayajaunganishwa na Vendor. Tafadhali wasiliana na msimamizi wa mfumo.",
        });
      }

      // Compute price and credits strictly from server-side package definition
      const authoritativeAmount = Math.max(100, Math.floor(Number(pkg.priceTZS)));
      const authoritativeCredits = Math.max(1, Math.floor(Number(pkg.credits)));
      const provider = resolveDaliPayProvider(accountNumber, requestedProvider);
      const channel = mapProviderToChannel(provider);
      const externalId = `SMS-${generateDaliPayExternalId().slice(4)}`;
      const callbackUrl = buildCallbackUrl(req, globalSettings?.daliPayConfig?.callbackUrl);
      const collectionUrl = `${creds.baseUrl}/api/v1/collections`;
      const safeEndpoint = assertSafeExternalUrl(collectionUrl);

      const dalipayRes = await fetchWithTimeout(
        safeEndpoint.toString(),
        {
          method: "POST",
          headers: buildDaliPayHeaders(creds),
          body: JSON.stringify({
            account_number: accountNumber,
            amount: authoritativeAmount,
            currency: "TZS",
            provider,
            external_id: externalId,
            customer_name: ownerName,
            callback_url: callbackUrl,
            webhook_url: callbackUrl,
          }),
        },
        15000
      );

      const dalipayData: any = await dalipayRes.json().catch(() => ({}));
      if (!dalipayRes.ok) {
        const errMsg = dalipayData?.message || dalipayData?.error || `DaliPay ilikataa ombi (HTTP ${dalipayRes.status}).`;
        return res.status(dalipayRes.status >= 400 && dalipayRes.status < 500 ? 400 : 502).json({ error: errMsg });
      }

      const d = dalipayData?.data || dalipayData || {};
      const uuid = d.uuid || d.id || "";
      const dalipayReference = d.reference || "";
      const rawStatus = d.status || dalipayData?.status || "PENDING";
      const normalizedStatus = normalizeDaliPayStatus(rawStatus);

      const orderRecord = {
        reference: externalId,
        externalId,
        uuid,
        dalipayReference,
        tenantId,
        businessName,
        ownerName,
        packageId: pkg.id,
        packageName: pkg.name,
        credits: authoritativeCredits,
        amountTZS: authoritativeAmount,
        phone: accountNumber,
        provider,
        status: normalizedStatus === "COMPLETED" ? "PENDING" : normalizedStatus,
        failureReason: null,
        createdAt: new Date().toISOString(),
      };

      await runSmsAtomic(async () => {
        const ledger = await loadSmsLedger();
        ledger.pendingOrders[externalId] = orderRecord;
        await saveSmsLedger(ledger);
      });

      const txRecord = {
        id: `tx_${Date.now()}`,
        reference: externalId,
        externalId,
        uuid,
        dalipayReference,
        amount: authoritativeAmount,
        currency: "TZS",
        phone: accountNumber,
        provider,
        channel,
        status: normalizedStatus,
        rawStatus,
        failureReason: null,
        purpose: "SMS_PACKAGE",
        packageId: pkg.id,
        packageName: pkg.name,
        smsCredits: authoritativeCredits,
        plan: `SMS_${authoritativeCredits}`,
        tenantId,
        businessName,
        userId: authUser.userId,
        username: authUser.username,
        customerName: ownerName,
        subscriptionApplied: false,
        createdAt: new Date().toISOString(),
        externalTransactionId: dalipayReference || uuid,
      };
      await saveDaliPayTransaction(txRecord);

      let newBalance: number | undefined;
      if (normalizedStatus === "COMPLETED") {
        txRecord.subscriptionApplied = true;
        await saveDaliPayTransaction(txRecord);
        const done = await completeSmsPackageOrder(externalId, txRecord);
        newBalance = done.newBalance;
      }

      res.json({
        success: true,
        reference: externalId,
        provider,
        accountNumber,
        amount: authoritativeAmount,
        credits: authoritativeCredits,
        packageName: pkg.name,
        status: normalizedStatus,
        newBalance,
        message: `Ombi la malipo ya ${pkg.name} (TZS ${authoritativeAmount.toLocaleString()}) limetumwa kwa ${accountNumber}. Weka PIN kwenye simu yako kuthibitisha.`,
      });
    } catch (e: any) {
      console.error("[SMS Purchase Initiate] Error:", e);
      res.status(502).json({ error: e.message || "Imeshindwa kuanzisha malipo ya kifurushi cha SMS." });
    }
  });

  app.get("/api/sms/purchase/status/:reference", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    try {
      const reference = String(req.params.reference || "").trim();
      const ledger = await loadSmsLedger();
      const order = ledger.pendingOrders[reference];
      if (!order) {
        return res.status(404).json({ error: "Oda ya SMS haijapatikana." });
      }
      if (!isVendorSession(authUser) && order.tenantId !== authUser.tenantId) {
        return res.status(403).json({ error: "Huna ruhusa ya kuona oda hii." });
      }

      if (order.status === "PENDING") {
        const globalSettings = await getGlobalServerSettings();
        const creds = resolveDaliPayRuntimeCredentials(globalSettings?.daliPayConfig);
        if (creds.isConfigured) {
          try {
            const statusUrl = order.uuid
              ? `${creds.baseUrl}/api/v1/collections/${encodeURIComponent(order.uuid)}/status`
              : `${creds.baseUrl}/api/v1/collections/${encodeURIComponent(order.externalId || order.reference)}/status`;
            const safeUrl = assertSafeExternalUrl(statusUrl);
            const statusRes = await fetchWithTimeout(
              safeUrl.toString(),
              { method: "GET", headers: buildDaliPayHeaders(creds) },
              10000
            );
            if (statusRes.ok) {
              const payload: any = await statusRes.json().catch(() => ({}));
              const dataNode = Array.isArray(payload?.data) ? payload.data[0] : (payload?.data || payload);
              if (dataNode) {
                const nextStatus = normalizeDaliPayStatus(dataNode.status || payload?.status);
                if (dataNode.failure_reason) order.failureReason = dataNode.failure_reason;
                if (dataNode.reference) order.dalipayReference = dataNode.reference;
                if (nextStatus === "COMPLETED") {
                  await completeSmsPackageOrder(reference, { dalipayReference: dataNode.reference });
                } else if (nextStatus === "FAILED" || nextStatus === "CANCELLED") {
                  await runSmsAtomic(async () => {
                    const latest = await loadSmsLedger();
                    if (latest.pendingOrders[reference] && latest.pendingOrders[reference].status === "PENDING") {
                      latest.pendingOrders[reference].status = nextStatus;
                      latest.pendingOrders[reference].failureReason = dataNode.failure_reason || null;
                      await saveSmsLedger(latest);
                    }
                  });
                }
                const txs = await getDaliPayTransactions();
                const txMatch = txs.find((t: any) => t.reference === reference || t.externalId === reference);
                if (txMatch) {
                  txMatch.status = nextStatus;
                  if (dataNode.failure_reason) txMatch.failureReason = dataNode.failure_reason;
                  if (dataNode.reference) txMatch.dalipayReference = dataNode.reference;
                  if (nextStatus === "COMPLETED") {
                    txMatch.subscriptionApplied = true;
                    txMatch.completedAt = new Date().toISOString();
                  }
                  await saveDaliPayTransaction(txMatch);
                }
              }
            }
          } catch (pollErr: any) {
            console.warn("[SMS Order Poll] Warning:", pollErr?.message || pollErr);
          }
        }
      }

      const freshLedger = await loadSmsLedger();
      const freshOrder = freshLedger.pendingOrders[reference] || order;
      const walletBalance = Math.max(0, Math.floor(Number(freshLedger.tenantBalances[order.tenantId]) || 0));
      res.json({
        status: freshOrder.status,
        order: freshOrder,
        walletBalance,
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/sms/send", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    const authUser = requireAuth(req, res);
    if (!authUser) return;
    const tenantId = resolveAuthorizedTenantId(req, res, req.body?.tenantId, { allowUnauthDefault: false });
    if (!tenantId) return;
    try {
      const message = String(req.body?.message || "").trim();
      const rawRecipients: string[] = Array.isArray(req.body?.recipients)
        ? req.body.recipients.map((r: any) => String(r || "").trim())
        : [];
      const businessName = String(req.body?.businessName || "").trim().slice(0, 100);

      if (!message) {
        return res.status(400).json({ error: "Ujumbe wa SMS hauwezi kuwa mtupu." });
      }
      if (message.length > 960) {
        return res.status(400).json({ error: "Ujumbe ni mrefu mno (upeo herufi 960)." });
      }
      const normalizedRecipients = Array.from(
        new Set(rawRecipients.map(normalizeSmsPhone).filter((p): p is string => Boolean(p)))
      ).slice(0, 200);

      if (normalizedRecipients.length === 0) {
        return res.status(400).json({ error: "Hakuna namba sahihi ya simu iliyopatikana." });
      }

      const cfg = await loadSmsConfig();
      const creds = resolveSmsRuntimeCredentials(cfg);
      if (!creds.enabled || !creds.isConfigured) {
        return res.status(503).json({
          error: "Huduma ya SMS kwenye mfumo mkuu bado haijaunganishwa na Vendor. Tafadhali wasiliana na msimamizi.",
        });
      }

      const segments = calculateSmsSegments(message);
      const totalCreditsNeeded = normalizedRecipients.length * segments;

      // Atomically reserve/deduct credits BEFORE external calls to eliminate double-spend races
      const reservation = await runSmsAtomic(async () => {
        const ledger = await loadSmsLedger();
        const currentBal = Math.max(0, Math.floor(Number(ledger.tenantBalances[tenantId]) || 0));
        if (currentBal < totalCreditsNeeded) {
          return { ok: false as const, currentBal };
        }
        const nextBal = currentBal - totalCreditsNeeded;
        ledger.tenantBalances[tenantId] = nextBal;
        const prevStats = ledger.tenantStats[tenantId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
        ledger.tenantStats[tenantId] = {
          totalPurchasedCredits: prevStats.totalPurchasedCredits || 0,
          totalSentCredits: (prevStats.totalSentCredits || 0) + totalCreditsNeeded,
          lastActivityAt: new Date().toISOString(),
        };
        pushSmsTransaction(ledger, {
          type: "SMS_SENT",
          tenantId,
          businessName: businessName || tenantId,
          ownerName: authUser.username,
          creditsDelta: -totalCreditsNeeded,
          balanceAfter: nextBal,
          recipientCount: normalizedRecipients.length,
          segmentsPerMessage: segments,
          messagePreview: message.slice(0, 80),
          note: `Ujumbe kwa wapokeaji ${normalizedRecipients.length} (${segments} sehemu kila mmoja)`,
          createdBy: authUser.username,
        });
        await saveSmsLedger(ledger);
        return { ok: true as const, balanceAfterReserve: nextBal };
      });

      if (!reservation.ok) {
        return res.status(402).json({
          error: `Salio lako la SMS halitoshi. Unahitaji SMS ${totalCreditsNeeded} lakini umebakiwa na SMS ${reservation.currentBal}. Tafadhali nunua kifurushi cha SMS kwenye Settings.`,
          balance: reservation.currentBal,
          required: totalCreditsNeeded,
        });
      }

      const results: Array<{ phone: string; ok: boolean; error?: string }> = [];
      let sentCount = 0;
      let failedCount = 0;

      for (const phone of normalizedRecipients) {
        const r = await dispatchSmsViaAggregator(creds, phone, message);
        results.push({ phone, ok: r.ok, error: r.error });
        if (r.ok) sentCount += 1;
        else failedCount += 1;
      }

      const creditsActuallyUsed = sentCount * segments;
      const refundCredits = failedCount * segments;

      const finalBalance = await runSmsAtomic(async () => {
        const [latestCfg, ledger] = await Promise.all([loadSmsConfig(), loadSmsLedger()]);
        let bal = Math.max(0, Math.floor(Number(ledger.tenantBalances[tenantId]) || 0));

        if (refundCredits > 0) {
          bal += refundCredits;
          ledger.tenantBalances[tenantId] = bal;
          const prevStats = ledger.tenantStats[tenantId] || { totalPurchasedCredits: 0, totalSentCredits: 0 };
          ledger.tenantStats[tenantId] = {
            totalPurchasedCredits: prevStats.totalPurchasedCredits || 0,
            totalSentCredits: Math.max(0, (prevStats.totalSentCredits || 0) - refundCredits),
            lastActivityAt: new Date().toISOString(),
          };
          pushSmsTransaction(ledger, {
            type: "SMS_REFUND",
            tenantId,
            businessName: businessName || tenantId,
            ownerName: authUser.username,
            creditsDelta: refundCredits,
            balanceAfter: bal,
            recipientCount: failedCount,
            segmentsPerMessage: segments,
            note: `SMS ${refundCredits} zimerudishwa kwa namba ${failedCount} zilizoshindwa kutuma`,
            createdBy: "SYSTEM_REFUND",
          });
        }
        if (creditsActuallyUsed > 0) {
          latestCfg.totalSentViaPool += creditsActuallyUsed;
          await saveSmsConfig(latestCfg);
        }
        await saveSmsLedger(ledger);
        return bal;
      });

      if (sentCount === 0) {
        return res.status(502).json({
          success: false,
          sentCount: 0,
          failedCount,
          creditsUsed: 0,
          refundedCredits: refundCredits,
          newBalance: finalBalance,
          segments,
          results,
          error: results[0]?.error || "Imeshindwa kutuma SMS. Salio lako limerudishwa.",
        });
      }

      res.json({
        success: true,
        sentCount,
        failedCount,
        creditsUsed: creditsActuallyUsed,
        refundedCredits: refundCredits,
        newBalance: finalBalance,
        segments,
        results,
      });
    } catch (e: any) {
      console.error("[SMS Send Proxy] Error:", e);
      res.status(500).json({ error: e.message || "Hitilafu wakati wa kutuma SMS." });
    }
  });

  // Manual License Key or Agent Activation Endpoint (tenant-scoped)
  app.post("/api/subscription/activate-manual", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const tenantId = resolveAuthorizedTenantId(req, res, req.body?.tenantId, { allowUnauthDefault: true });
      if (!tenantId) return;
      const { key, businessType, userId, username, businessName } = req.body || {};
      if (!key || typeof key !== "string") {
        return res.status(400).json({ error: "License key is required" });
      }

      const cleanKey = key.trim().toUpperCase();
      let plan = "MONTHLY";
      let days = 30;

      if (cleanKey.includes("YEAR") || cleanKey.includes("ANNUAL")) {
        plan = "ANNUAL";
        days = 365;
      } else if (cleanKey.includes("SEMI")) {
        plan = "SEMI_ANNUAL";
        days = 180;
      } else if (cleanKey.includes("PRO") || cleanKey.includes("NEXUS")) {
        plan = "MONTHLY";
        days = 30;
      } else {
        return res.status(400).json({ error: "Nambari ya leseni si sahihi. Tafadhali hakiki na ujaribu tena." });
      }

      const updated = await applySubscriptionRenewal(plan, cleanKey, 30000, "MANUAL", "OFFLINE", {
        tenantId,
        businessType,
        userId,
        username,
        businessName,
      });
      res.json({
        success: true,
        message: `Kifurushi kimeamilishwa kikamilifu kwa siku ${days}!`,
        subscription: updated
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  const PLACEHOLDER_REGISTRATION_EMAILS = new Set([
    "contact@nexuspos.com",
    "hq@nexuspos.co.tz",
    "admin@nexuspos.com",
    "vendor@nexuspos.com",
    "info@nexuspos.co.tz",
  ]);
  const PLACEHOLDER_REGISTRATION_PHONES = new Set([
    "1234567890",
    "0000000000",
    "0754000000",
  ]);

  function normalizePhoneForUniqueness(raw: unknown): string {
    const digits = String(raw || "").replace(/\D+/g, "");
    if (!digits || digits.length < 7) return "";
    // Normalize Tanzania country code variations (e.g., +255754..., 255754..., 754...) to 0754...
    if (digits.startsWith("255") && digits.length >= 12) return "0" + digits.slice(3);
    if (digits.length === 9 && /^[67]\d{8}$/.test(digits)) return "0" + digits;
    return digits;
  }

  function normalizeEmailForUniqueness(raw: unknown): string {
    const clean = String(raw || "").trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return "";
    if (PLACEHOLDER_REGISTRATION_EMAILS.has(clean)) return "";
    return clean;
  }

  async function findRegistrationConflict(
    allParts: Array<{ tenantId: string; businessType: string; filePath: string }>,
    candidate: { username?: string; email?: string; phone?: string }
  ): Promise<{ code: string; error: string } | null> {
    const cleanUsername = String(candidate.username || "").toLowerCase().trim();
    const cleanEmail = normalizeEmailForUniqueness(candidate.email);
    const cleanPhone = normalizePhoneForUniqueness(candidate.phone);
    const checkPhone = Boolean(cleanPhone && !PLACEHOLDER_REGISTRATION_PHONES.has(cleanPhone));

    for (const ep of allParts) {
      try {
        const content = await fs.promises.readFile(ep.filePath, "utf-8");
        const parsed = JSON.parse(content || "{}");
        const uList: any[] = Array.isArray(parsed.users) ? parsed.users : [];
        const isDefaultPart = ep.tenantId === DEFAULT_TENANT_ID;

        for (const u of uList) {
          if (!u || typeof u !== "object") continue;
          const uName = String(u.username || "").toLowerCase().trim();
          const uRole = String(u.role || "").toUpperCase();

          if (cleanUsername && uName === cleanUsername) {
            return {
              code: "USERNAME_ALREADY_EXISTS",
              error: `Jina la mtumiaji "${cleanUsername}" tayari lipo. Tafadhali chagua jina lingine.`,
            };
          }

          if (uRole === "VENDOR" || uName === "vendor") continue;

          if (cleanEmail) {
            const uEmail = normalizeEmailForUniqueness(u.email);
            const uSubEmail = normalizeEmailForUniqueness(u.userSubscription?.customerEmail);
            if (uEmail === cleanEmail || uSubEmail === cleanEmail) {
              return {
                code: "EMAIL_ALREADY_REGISTERED",
                error: "Barua pepe (email) hii tayari imetumika kufungua akaunti nyingine. Tafadhali tumia email nyingine au ingia kwenye akaunti yako.",
              };
            }
          }

          if (checkPhone) {
            const uPhone = normalizePhoneForUniqueness(u.phone);
            const uSubPhone = normalizePhoneForUniqueness(u.userSubscription?.customerPhone);
            if (uPhone === cleanPhone || uSubPhone === cleanPhone) {
              return {
                code: "PHONE_ALREADY_REGISTERED",
                error: "Namba hii ya simu tayari imetumika kufungua akaunti nyingine. Tafadhali tumia namba nyingine au ingia kwenye akaunti yako.",
              };
            }
          }
        }

        if (!isDefaultPart && parsed.settings && typeof parsed.settings === "object") {
          if (cleanEmail) {
            const sEmail = normalizeEmailForUniqueness(parsed.settings.storeEmail);
            const sSubEmail = normalizeEmailForUniqueness(parsed.settings.subscription?.customerEmail);
            if (sEmail === cleanEmail || sSubEmail === cleanEmail) {
              return {
                code: "EMAIL_ALREADY_REGISTERED",
                error: "Barua pepe (email) hii tayari imetumika kufungua akaunti nyingine. Tafadhali tumia email nyingine au ingia kwenye akaunti yako.",
              };
            }
          }

          if (checkPhone) {
            const sPhone = normalizePhoneForUniqueness(parsed.settings.storePhone);
            const sSubPhone = normalizePhoneForUniqueness(parsed.settings.subscription?.customerPhone);
            if (sPhone === cleanPhone || sSubPhone === cleanPhone) {
              return {
                code: "PHONE_ALREADY_REGISTERED",
                error: "Namba hii ya simu tayari imetumika kufungua akaunti nyingine. Tafadhali tumia namba nyingine au ingia kwenye akaunti yako.",
              };
            }
          }
        }
      } catch {}
    }

    return null;
  }

  // Customer / Business Self-Registration Endpoint (creates isolated tenant + requires verified Email OTP token)
  app.post("/api/auth/register-business", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredRegistrationOtps();
      const { businessName, businessType, ownerName, phone, email, address, username, password, plan, emailVerificationToken } = req.body;

      const cleanAddress = String(address || "").trim().slice(0, 240);
      if (!businessName || !username || !password || !phone || !email || !cleanAddress) {
        return res.status(400).json({ error: "Tafadhali jaza taarifa zote muhimu: Jina la duka, eneo/mtaa (location), simu, barua pepe, jina la mtumiaji na nenosiri." });
      }

      const cleanEmail = String(email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 160) {
        return res.status(400).json({ error: "Tafadhali ingiza anwani sahihi ya barua pepe (email address)." });
      }

      const regPwdCheck = validateStrongPassword(String(password || ""), "sw");
      if (!regPwdCheck.valid) {
        return res.status(400).json({ error: regPwdCheck.error, code: "WEAK_PASSWORD" });
      }

      const platformSettings = await getGlobalServerSettings();
      const requireRegistrationOtp = platformSettings?.requireRegistrationOtp !== false;

      if (requireRegistrationOtp) {
        const cleanToken = String(emailVerificationToken || "").trim();
        const regRecord = registrationOtpStore.get(cleanEmail);
        if (
          !cleanToken ||
          !regRecord ||
          !regRecord.verifiedTokenHash ||
          !regRecord.verifiedExpiresAt ||
          Date.now() > regRecord.verifiedExpiresAt ||
          !safeEqualHex(regRecord.verifiedTokenHash, hmacOtpDigest(`reg:${cleanEmail}:token:${cleanToken}`))
        ) {
          return res.status(400).json({
            error: "Tafadhali thibitisha barua pepe yako kwa namba ya OTP kwanza kabla ya kukamilisha usajili.",
            code: "EMAIL_OTP_REQUIRED",
          });
        }
      }

      const safeBType = validateBusinessType(businessType, "RETAIL");
      const cleanUsername = String(username).toLowerCase().trim();
      if (cleanUsername === "vendor") {
        return res.status(400).json({ error: 'Jina la mtumiaji "vendor" limehifadhiwa kwa ajili ya mtoa mfumo.' });
      }

      // Check username, email, and phone uniqueness across all registered tenants
      const allParts = await listAllTenantPartitions();
      const conflict = await findRegistrationConflict(allParts, {
        username: cleanUsername,
        email: cleanEmail,
        phone: String(phone || ""),
      });
      if (conflict) {
        return res.status(400).json({ error: conflict.error, code: conflict.code });
      }

      // Allocate a dedicated isolated tenantId for this business owner
      const newTenantId = createUniqueTenantId("ten");
      const storeData: any = {
        users: [],
        products: [],
        categories: [],
        units: [],
        sales: [],
        customers: [],
        expenses: [],
        logs: [],
        settings: { businessType: safeBType, tenantId: newTenantId }
      };

      // Read vendor-configured global trial duration (e.g. 14 days, 7 days, 30 days)
      const vendorTrialDays = Math.min(
        365,
        Math.max(1, Math.round(Number(platformSettings?.defaultTrialDays ?? platformSettings?.subscriptionPricing?.trialDurationDays ?? 14) || 14))
      );

      // Every newly registered user starts immediately in ACTIVE TRIAL for the exact vendor-configured trial duration
      const nowIso = new Date().toISOString();
      const expiryDate = new Date(Date.now() + vendorTrialDays * 24 * 60 * 60 * 1000).toISOString();
      const chosenPlan = plan || "TRIAL";

      const newSubscription = {
        plan: "TRIAL" as const,
        status: "TRIAL" as const,
        startDate: nowIso,
        expiryDate: expiryDate,
        trialDurationDays: vendorTrialDays,
        monthlyFeeTZS: Number(platformSettings?.subscriptionPricing?.monthlyFeeTZS) || 30000,
        annualFeeTZS: Number(platformSettings?.subscriptionPricing?.annualFeeTZS) || 280000,
        customerPhone: phone,
        customerEmail: cleanEmail,
        businessName: businessName,
        autoRenew: true
      };

      const newLicense = {
        type: "TRIAL" as const,
        startDate: nowIso,
        trialDurationDays: vendorTrialDays,
        licenseKey: `NEXUS-TRIAL-${vendorTrialDays}D-${Date.now().toString().slice(-4)}`
      };

      // Assign ONLY permissions relevant to the chosen business type (never vendor or unrelated modules)
      const scopedPermissions = getDefaultAdminPermissionsForBusinessType(safeBType as any);

      // Hash new business owner's password with salted scrypt
      const hashedPassword = hashPassword(String(password));

      // Create new admin user strictly scoped to this tenantId & selected businessType
      const adminUserId = `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      const newAdminUser = {
        id: adminUserId,
        tenantId: newTenantId,
        username: cleanUsername,
        name: ownerName || cleanUsername,
        role: "ADMIN",
        phone: phone,
        email: cleanEmail,
        emailVerified: requireRegistrationOtp,
        address: cleanAddress,
        password: hashedPassword,
        active: true,
        requiresPasswordChange: false,
        permissions: scopedPermissions,
        allowedBusinessTypes: [safeBType],
        businessName: businessName,
        userSubscription: newSubscription,
        userLicense: newLicense
      };

      // Consume the single-use email verification token when OTP verification was used
      if (requireRegistrationOtp) {
        registrationOtpStore.delete(cleanEmail);
      }

      storeData.users.push(newAdminUser);

      const initialTenantBranches = createDefaultTenantBranches({
        tenantId: newTenantId,
        storeName: businessName,
        phone,
        email: cleanEmail,
        address: cleanAddress,
        managerName: ownerName || cleanUsername,
        createdAt: nowIso,
      });

      const newSettings = {
        ...(storeData.settings || {}),
        tenantId: newTenantId,
        storeName: businessName,
        storePhone: String(phone || "").trim(),
        storeEmail: cleanEmail,
        storeAddress: cleanAddress,
        businessType: safeBType,
        branches: initialTenantBranches,
        activeBranchId: initialTenantBranches[0].id,
        defaultTrialDays: vendorTrialDays,
        subscriptionPricing: platformSettings?.subscriptionPricing || {
          monthlyFeeTZS: 30000,
          quarterlyFeeTZS: 80000,
          semiAnnualFeeTZS: 150000,
          annualFeeTZS: 280000,
          trialDurationDays: vendorTrialDays
        },
        subscription: newSubscription,
        license: newLicense
      };

      storeData.settings = newSettings;

      // Atomic write strictly to tenants/<newTenantId>/db_<BTYPE>.json
      await writePartitionFileAtomic(safeBType, newTenantId, storeData);
      storeCache.invalidate(`store:${newTenantId}:${safeBType}`);
      dbStatusCache.invalidate(`status:${newTenantId}:${safeBType}`);
      dbStatusCache.invalidate(`status:${newTenantId}:ALL`);

      // Save user & snapshot to MySQL scoped by tenant_id if connected
      try {
        const mysqlTenant = normalizeTenantId(newTenantId);
        if (isMySQLConnected()) {
          await saveStoreSnapshotToMySQL(storeData, safeBType, newTenantId);
        }
        const pool = await getMySQLPool();
        if (pool) {
          const perms = JSON.stringify(newAdminUser.permissions);
          await pool.query(
            `INSERT INTO nexus_users (tenant_id, business_type, id, username, name, role, password, active, permissions_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
             ON DUPLICATE KEY UPDATE name = VALUES(name), password = VALUES(password), permissions_json = VALUES(permissions_json)`,
            [mysqlTenant, safeBType, adminUserId, cleanUsername, newAdminUser.name, "ADMIN", hashedPassword, perms]
          );
        }
      } catch (dbErr: any) {
        console.warn("[Register Business] MySQL sync warning:", dbErr.message);
      }

      const token = issueSessionToken(newAdminUser, newTenantId);
      setSessionCookie(req, res, token);
      broadcastUpdate({ type: "store_updated", tenantId: newTenantId, businessType: safeBType });

      res.json({
        success: true,
        message: chosenPlan === "TRIAL"
          ? `Akaunti yako imefunguliwa vizuri! Una siku ${vendorTrialDays} za majaribio bure.`
          : `Akaunti imefunguliwa na unapata siku ${vendorTrialDays} za majaribio! Unaweza kulipia kifurushi muda wowote.`,
        user: newAdminUser,
        tenantId: newTenantId,
        token,
        businessType: safeBType,
        trialDurationDays: vendorTrialDays,
        settings: newSettings,
        subscription: newSubscription
      });
    } catch (e: any) {
      console.error("Error registering business:", e);
      res.status(500).json({ error: e.message || "Imeshindwa kusajili biashara" });
    }
  });

  // =========================================================================
  // Password Hashing, Verification & Business Owner Email OTP Password Reset
  // =========================================================================
  const OTP_HMAC_SECRET = process.env.OTP_HMAC_SECRET || crypto.randomBytes(32).toString("hex");
  const OTP_TTL_MS = 10 * 60 * 1000;          // 10 minutes
  const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;  // 10 minutes after OTP verification
  const OTP_RESEND_COOLDOWN_MS = 60 * 1000;   // 60 seconds between OTP emails
  const OTP_MAX_ATTEMPTS = 5;
  const OTP_MAX_ACTIVE_RECORDS = 1000;

  interface PasswordResetMatch {
    tenantId: string;
    businessType: string;
    userId: string;
    username: string;
    ownerName: string;
    businessName: string;
  }

  interface PasswordResetOtpRecord {
    email: string;
    otpHash: string;
    expiresAt: number;
    attempts: number;
    lastSentAt: number;
    verifiedTokenHash?: string;
    verifiedExpiresAt?: number;
    matches: PasswordResetMatch[];
  }

  const passwordResetStore = new Map<string, PasswordResetOtpRecord>();

  function pruneExpiredPasswordResets() {
    const now = Date.now();
    for (const [key, rec] of passwordResetStore.entries()) {
      const otpExpired = !rec.otpHash || now > rec.expiresAt;
      const tokenExpired = !rec.verifiedTokenHash || !rec.verifiedExpiresAt || now > rec.verifiedExpiresAt;
      if (otpExpired && tokenExpired) {
        passwordResetStore.delete(key);
      }
    }
    if (passwordResetStore.size > OTP_MAX_ACTIVE_RECORDS) {
      const oldestKey = passwordResetStore.keys().next().value;
      if (oldestKey) passwordResetStore.delete(oldestKey);
    }
  }

  function hashPassword(plain: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const derived = crypto.scryptSync(plain, salt, 64).toString("hex");
    return `scrypt$${salt}$${derived}`;
  }

  function verifyPassword(stored: string | undefined, input: string): boolean {
    if (!stored || typeof stored !== "string") return false;
    if (stored.startsWith("scrypt$")) {
      const parts = stored.split("$");
      if (parts.length !== 3) return false;
      const [, salt, storedHex] = parts;
      try {
        const derivedBuf = crypto.scryptSync(input, salt, 64);
        const storedBuf = Buffer.from(storedHex, "hex");
        if (derivedBuf.length !== storedBuf.length) return false;
        return crypto.timingSafeEqual(derivedBuf, storedBuf);
      } catch {
        return false;
      }
    }
    const cleanInput = String(input || "").trim();
    return stored === input || stored === cleanInput || stored.trim() === cleanInput;
  }

  function hmacOtpDigest(value: string): string {
    return crypto.createHmac("sha256", OTP_HMAC_SECRET).update(value).digest("hex");
  }

  function safeEqualHex(aHex: string, bHex: string): boolean {
    if (!aHex || !bHex || aHex.length !== bHex.length) return false;
    try {
      const a = Buffer.from(aHex, "hex");
      const b = Buffer.from(bHex, "hex");
      if (a.length !== b.length) return false;
      return crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  function escapeHtml(text: string): string {
    return String(text || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function maskEmail(email: string): string {
    const [local, domain] = String(email || "").split("@");
    if (!local || !domain) return email;
    if (local.length <= 2) return `${local[0] || "*"}***@${domain}`;
    return `${local.slice(0, 2)}${"*".repeat(Math.min(5, Math.max(2, local.length - 2)))}${local.slice(-1)}@${domain}`;
  }

  async function findBusinessOwnersByEmail(normalizedEmail: string): Promise<{
    matches: PasswordResetMatch[];
    partitionEmailConfigs: any[];
  }> {
    const matches: PasswordResetMatch[] = [];
    const partitionEmailConfigs: any[] = [];
    const seen = new Set<string>();
    const partitions = await listAllTenantPartitions();

    for (const part of partitions) {
      const bType = part.businessType;
      const tenantId = part.tenantId;
      try {
        const store = await loadCachedPartitionStore(bType, tenantId);
        if (!store || typeof store !== "object") continue;
        const usersList: any[] = Array.isArray(store.users) ? store.users : [];
        const storeSettings = store.settings && typeof store.settings === "object" ? store.settings : {};
        const storeEmail = String(storeSettings.storeEmail || "").toLowerCase().trim();

        if (storeSettings.emailConfig && storeSettings.emailConfig.enabled) {
          partitionEmailConfigs.push(storeSettings.emailConfig);
        }

        for (const u of usersList) {
          if (!u || typeof u !== "object") continue;
          const uname = String(u.username || "").toLowerCase().trim();
          const role = String(u.role || "").toUpperCase();
          if (role !== "ADMIN" || uname === "vendor" || u.active === false) continue;

          const isUnconfiguredTemplate =
            String(u.id) === "1" && uname === "admin" && !u.businessName && !u.userSubscription && tenantId === DEFAULT_TENANT_ID;
          if (isUnconfiguredTemplate) continue;

          const directEmail = String(u.email || "").toLowerCase().trim();
          const subEmail = String(u.userSubscription?.customerEmail || "").toLowerCase().trim();
          const emailMatches =
            directEmail === normalizedEmail ||
            subEmail === normalizedEmail ||
            (!directEmail && !subEmail && storeEmail === normalizedEmail);

          if (emailMatches) {
            const key = `${tenantId}:${bType}:${u.id || uname}`;
            if (!seen.has(key)) {
              seen.add(key);
              matches.push({
                tenantId,
                businessType: bType,
                userId: String(u.id || ""),
                username: String(u.username || ""),
                ownerName: String(u.name || u.username || "Business Owner"),
                businessName: String(u.businessName || u.userSubscription?.businessName || storeSettings.storeName || bType),
              });
            }
          }
        }
      } catch {
        // Ignore unreadable partitions
      }
    }

    return { matches, partitionEmailConfigs };
  }

  interface RegistrationOtpRecord {
    email: string;
    otpHash: string;
    expiresAt: number;
    attempts: number;
    lastSentAt: number;
    verifiedTokenHash?: string;
    verifiedExpiresAt?: number;
  }

  const registrationOtpStore = new Map<string, RegistrationOtpRecord>();

  function pruneExpiredRegistrationOtps() {
    const now = Date.now();
    for (const [key, rec] of registrationOtpStore.entries()) {
      const otpExpired = !rec.otpHash || now > rec.expiresAt;
      const tokenExpired = !rec.verifiedTokenHash || !rec.verifiedExpiresAt || now > rec.verifiedExpiresAt;
      if (otpExpired && tokenExpired) {
        registrationOtpStore.delete(key);
      }
    }
    if (registrationOtpStore.size > OTP_MAX_ACTIVE_RECORDS) {
      const oldestKey = registrationOtpStore.keys().next().value;
      if (oldestKey) registrationOtpStore.delete(oldestKey);
    }
  }

  async function sendPasswordResetOtpEmail(params: {
    to: string;
    otp: string;
    ownerName: string;
    businessName: string;
    partitionEmailConfigs: any[];
    purpose?: "PASSWORD_RESET" | "REGISTRATION";
  }): Promise<{ delivered: boolean; provider?: string; error?: string; notConfigured?: boolean }> {
    const { to, otp, ownerName, businessName, partitionEmailConfigs, purpose = "PASSWORD_RESET" } = params;
    const safeOwner = escapeHtml(ownerName);
    const safeBiz = escapeHtml(businessName);
    const isRegistration = purpose === "REGISTRATION";

    const subject = isRegistration
      ? `Nexus POS — Namba ya OTP ya Kuthibitisha Usajili (${otp})`
      : `Nexus POS — Namba ya OTP ya Kubadilisha Neno la Siri (${otp})`;

    const textBody = isRegistration
      ? [
          `Karibu ${ownerName}!`,
          ``,
          `Asante kwa kusajili biashara yako (${businessName}) kwenye Nexus POS.`,
          `Tumia namba hii ya OTP kuthibitisha barua pepe yako na kukamilisha usajili:`,
          ``,
          `Namba yako ya OTP ni: ${otp}`,
          ``,
          `Namba hii itatumika kwa dakika 10 pekee. Usimpe mtu mwingine namba hii.`,
          ``,
          `---`,
          `Welcome ${ownerName}! Your Nexus POS registration verification OTP for ${businessName} is: ${otp}`,
          `This code expires in 10 minutes.`,
        ].join("\n")
      : [
          `Habari ${ownerName},`,
          ``,
          `Umepokea ombi la kubadilisha neno la siri kwa akaunti yako ya biashara (${businessName}) kwenye Nexus POS.`,
          ``,
          `Namba yako ya OTP ni: ${otp}`,
          ``,
          `Namba hii itatumika kwa dakika 10 pekee. Usimpe mtu mwingine namba hii.`,
          `Kama hukuomba kubadilisha neno la siri, puuza ujumbe huu.`,
          ``,
          `---`,
          `Hello ${ownerName},`,
          `Your Nexus POS password reset OTP for ${businessName} is: ${otp}`,
          `This code expires in 10 minutes. Do not share it with anyone.`,
        ].join("\n");

    const htmlTitle = isRegistration
      ? "Thibitisha Usajili wa Biashara / Verify Registration"
      : "Kubadilisha Neno la Siri / Password Reset";
    const htmlIntro = isRegistration
      ? `Karibu <strong>${safeOwner}</strong>! Tumia namba ya OTP iliyo hapa chini kuthibitisha barua pepe yako na kufungua akaunti ya biashara <strong>${safeBiz}</strong>:`
      : `Habari <strong>${safeOwner}</strong>, tumia namba ya OTP iliyo hapa chini kuthibitisha ombi la kubadilisha neno la siri la biashara yako <strong>${safeBiz}</strong>:`;

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; background: #f8fafc; padding: 24px; border-radius: 16px;">
        <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px;">
          <div style="display: flex; align-items: center; margin-bottom: 18px;">
            <span style="display: inline-block; background: #007AFF; color: #ffffff; font-weight: 800; font-size: 14px; padding: 6px 12px; border-radius: 10px; letter-spacing: 0.5px;">NEXUS POS</span>
          </div>
          <h2 style="margin: 0 0 8px 0; color: #0f172a; font-size: 20px;">${htmlTitle}</h2>
          <p style="margin: 0 0 16px 0; color: #475569; font-size: 14px; line-height: 1.6;">
            ${htmlIntro}
          </p>
          <div style="background: #eff6ff; border: 2px dashed #007AFF; border-radius: 12px; padding: 18px; text-align: center; margin: 20px 0;">
            <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 1.5px; color: #1d4ed8; font-weight: 700; margin-bottom: 6px;">Namba ya OTP (One-Time Password)</div>
            <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #0f172a;">${otp}</div>
          </div>
          <p style="margin: 0 0 10px 0; color: #64748b; font-size: 12px; line-height: 1.5;">
            Namba hii itaisha muda wake baada ya <strong>dakika 10</strong>. Usimpe mtu mwingine namba hii ya siri.
          </p>
          <p style="margin: 0; color: #94a3b8; font-size: 11px;">
            If you did not request this code for ${safeBiz}, you can safely ignore this email.
          </p>
        </div>
      </div>
    `;

    async function sendViaEmailJSAPI(ejCfg: {
      serviceId: string;
      templateId: string;
      publicKey: string;
      privateKey?: string;
      fromName?: string;
    }): Promise<{ delivered: boolean; provider?: string; error?: string }> {
      try {
        const expiryTimeLabel = new Date(Date.now() + OTP_TTL_MS).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        });
        const payload: Record<string, any> = {
          service_id: ejCfg.serviceId,
          template_id: ejCfg.templateId,
          user_id: ejCfg.publicKey,
          template_params: {
            to_email: to,
            email: to,
            user_email: to,
            recipient: to,
            to_name: ownerName,
            user_name: ownerName,
            name: ownerName,
            owner_name: ownerName,
            business_name: businessName,
            company_name: businessName,
            from_name: ejCfg.fromName || "Nexus POS",
            subject,
            otp,
            otp_code: otp,
            passcode: otp,
            code: otp,
            time: `${expiryTimeLabel} (10 min)`,
            expiry_minutes: "10",
            message: textBody,
            html_message: htmlBody,
          },
        };
        if (ejCfg.privateKey) {
          payload.accessToken = ejCfg.privateKey;
        }

        const response = await fetchWithTimeout("https://api.emailjs.com/api/v1.0/email/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }, 12000);

        if (response.ok) {
          return { delivered: true, provider: "VENDOR_EMAILJS" };
        }
        const errText = (await response.text().catch(() => "")).trim();
        console.error("[OTP Email] EmailJS API error:", response.status, errText);

        if (/non-browser/i.test(errText)) {
          return {
            delivered: false,
            error:
              "EmailJS imezuia maombi ya seva: Tafadhali fungua EmailJS Dashboard -> Account -> Security, washa 'Allow EmailJS API for non-browser applications', kisha weka Private Key yako kwenye Vendor Portal.",
          };
        }
        if (/public key|user_id|invalid/i.test(errText)) {
          return {
            delivered: false,
            error: `EmailJS imekataa funguo za API (${errText || response.status}). Hakiki Service ID, Template ID, Public Key na Private Key kwenye Vendor Portal.`,
          };
        }
        return {
          delivered: false,
          error: `EmailJS ilishindwa kutuma OTP (${errText || `HTTP ${response.status}`}).`,
        };
      } catch (err: any) {
        console.error("[OTP Email] EmailJS fetch error:", err?.message || err);
        return {
          delivered: false,
          error: "Tatizo la mtandao wakati wa kuwasiliana na EmailJS API. Jaribu tena.",
        };
      }
    }

    // 1. Priority 1: Vendor EmailJS API (configured in Vendor Portal or .env)
    const globalSettings = await getGlobalServerSettings();
    const vendorEmailJS = getResolvedVendorEmailJSConfig(globalSettings);
    if (vendorEmailJS.enabled && vendorEmailJS.isConfigured) {
      return await sendViaEmailJSAPI(vendorEmailJS);
    }

    // 2. Priority 2: Server Environment SMTP
    const envSmtpHost = String(process.env.SMTP_HOST || "").trim();
    const envSmtpUser = String(process.env.SMTP_USER || "").trim();
    const envSmtpPass = String(process.env.SMTP_PASS || "").trim();
    const envSmtpPort = Number(process.env.SMTP_PORT || 587) || 587;
    const envSmtpSecure = String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || envSmtpPort === 465;
    const envSmtpFrom = String(process.env.SMTP_FROM || envSmtpUser || "no-reply@nexuspos.co.tz").trim();

    if (envSmtpHost && envSmtpUser && envSmtpPass) {
      try {
        const transporter = nodemailer.createTransport({
          host: envSmtpHost,
          port: envSmtpPort,
          secure: envSmtpSecure,
          auth: { user: envSmtpUser, pass: envSmtpPass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 15000,
        });
        await transporter.sendMail({
          from: envSmtpFrom.includes("<") ? envSmtpFrom : `"Nexus POS" <${envSmtpFrom}>`,
          to,
          subject,
          text: textBody,
          html: htmlBody,
        });
        return { delivered: true, provider: "ENV_SMTP" };
      } catch (err: any) {
        console.error("[OTP Email] ENV SMTP failed:", err?.message || err);
        return { delivered: false, error: `Imeshindikana kutuma barua pepe kupitia SMTP: ${err?.message || "Connection error"}` };
      }
    }

    // 3. Priority 3: Resend API Key
    const resendApiKey = String(process.env.RESEND_API_KEY || "").trim();
    if (resendApiKey) {
      try {
        const fromAddress = String(process.env.SMTP_FROM || "Nexus POS <onboarding@resend.dev>").trim();
        const response = await fetchWithTimeout("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [to],
            subject,
            text: textBody,
            html: htmlBody,
          }),
        }, 12000);
        if (response.ok) {
          return { delivered: true, provider: "RESEND" };
        }
        const errText = await response.text().catch(() => "");
        console.error("[OTP Email] Resend API failed:", response.status, errText);
        return { delivered: false, error: "Imeshindikana kutuma barua pepe ya OTP kupitia Resend API." };
      } catch (err: any) {
        console.error("[OTP Email] Resend error:", err?.message || err);
        return { delivered: false, error: "Tatizo la mtandao wakati wa kutuma barua pepe ya OTP." };
      }
    }

    // 4. Priority 4: Fallback to Global/Partition EmailConfig (EmailJS or SMTP)
    const candidateConfigs = [
      globalSettings?.emailConfig,
      ...partitionEmailConfigs,
    ].filter((c: any) => c && typeof c === "object" && c.enabled);

    for (const cfg of candidateConfigs) {
      const provider = String(cfg.provider || "SMTP");
      if (provider === "EmailJS" && cfg.serviceId && cfg.templateId && cfg.publicKey) {
        const ejRes = await sendViaEmailJSAPI({
          serviceId: String(cfg.serviceId).trim(),
          templateId: String(cfg.templateId).trim(),
          publicKey: String(cfg.publicKey).trim(),
          privateKey: String(cfg.privateKey || "").trim(),
          fromName: String(cfg.fromName || "Nexus POS").trim(),
        });
        if (ejRes.delivered) return ejRes;
      } else if (provider !== "EmailJS") {
        const host = String(cfg.host || (provider === "Gmail" ? "smtp.gmail.com" : "")).trim();
        const user = String(cfg.user || "").trim();
        const pass = String(cfg.password || "").trim();
        const port = Number(cfg.port || 587) || 587;
        const secure = port === 465;
        if (host && user && pass) {
          try {
            const transporter = nodemailer.createTransport({
              host,
              port,
              secure,
              auth: { user, pass },
              connectionTimeout: 10000,
              greetingTimeout: 10000,
              socketTimeout: 15000,
            });
            const fromEmail = String(cfg.fromEmail || user).trim();
            const fromName = String(cfg.fromName || "Nexus POS").trim();
            await transporter.sendMail({
              from: `"${fromName.replace(/"/g, "")}" <${fromEmail}>`,
              to,
              subject,
              text: textBody,
              html: htmlBody,
            });
            return { delivered: true, provider: "SETTINGS_SMTP" };
          } catch (err: any) {
            console.error("[OTP Email] Settings SMTP failed:", err?.message || err);
            return { delivered: false, error: `SMTP ilishindwa kutuma OTP: ${err?.message || "Auth/connection error"}` };
          }
        }
      }
    }

    return {
      delivered: false,
      notConfigured: true,
      error:
        "EmailJS API haijasanidiwa bado kwenye akaunti ya Vendor. Tafadhali ingia Vendor Portal -> EmailJS API (OTP) uweke Service ID, Template ID, Public Key na Private Key.",
    };
  }

  // Vendor EmailJS API Configuration Routes (Vendor ONLY — for OTP & System Emails)
  app.get("/api/vendor/emailjs/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const globalSettings = await getGlobalServerSettings();
      res.json({
        success: true,
        config: sanitizeEmailJSConfigForClient(globalSettings),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Failed to load EmailJS config" });
    }
  });

  app.post("/api/vendor/emailjs/config", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { enabled, serviceId, templateId, publicKey, privateKey, fromName } = req.body || {};
      const cleanServiceId = String(serviceId || "").trim().slice(0, 120);
      const cleanTemplateId = String(templateId || "").trim().slice(0, 120);
      const cleanPublicKey = String(publicKey || "").trim().slice(0, 160);
      const cleanPrivateKey = typeof privateKey === "string" ? privateKey.trim().slice(0, 160) : "";
      const cleanFromName = String(fromName || "Nexus POS").trim().slice(0, 80) || "Nexus POS";

      if (enabled !== false && (!cleanServiceId || !cleanTemplateId || !cleanPublicKey)) {
        return res.status(400).json({
          success: false,
          error: "Tafadhali jaza Service ID, Template ID, na Public Key za EmailJS.",
        });
      }

      const saved = await saveGlobalServerSettings({
        emailJSConfig: {
          enabled: enabled !== false,
          serviceId: cleanServiceId,
          templateId: cleanTemplateId,
          publicKey: cleanPublicKey,
          ...(cleanPrivateKey ? { privateKey: cleanPrivateKey } : {}),
          fromName: cleanFromName,
        },
      });

      res.json({
        success: true,
        message: "Mipangilio ya EmailJS API imehifadhiwa kikamilifu kwenye akaunti ya Vendor!",
        config: sanitizeEmailJSConfigForClient(saved),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Failed to save EmailJS config" });
    }
  });

  app.post("/api/vendor/emailjs/test", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { testEmail, serviceId, templateId, publicKey, privateKey, fromName } = req.body || {};
      const cleanEmail = String(testEmail || "").trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
          success: false,
          error: "Tafadhali ingiza barua pepe sahihi ya kufanyia majaribio (Test Email).",
        });
      }

      const globalSettings = await getGlobalServerSettings();
      const stored = getResolvedVendorEmailJSConfig(globalSettings);

      const effectiveServiceId = String(serviceId || "").trim() || stored.serviceId;
      const effectiveTemplateId = String(templateId || "").trim() || stored.templateId;
      const effectivePublicKey = String(publicKey || "").trim() || stored.publicKey;
      const effectivePrivateKey = String(privateKey || "").trim() || stored.privateKey;
      const effectiveFromName = String(fromName || "").trim() || stored.fromName || "Nexus POS";

      if (!effectiveServiceId || !effectiveTemplateId || !effectivePublicKey) {
        return res.status(400).json({
          success: false,
          error: "Tafadhali weka Service ID, Template ID, na Public Key kwanza kabla ya kujaribu.",
        });
      }

      const sampleOtp = "482910";
      const expiryTimeLabel = new Date(Date.now() + OTP_TTL_MS).toLocaleTimeString("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      });
      const testSubject = "Nexus POS — Jaribio la EmailJS API (OTP Test)";
      const testText = `Hongera! Mfumo wako wa EmailJS API kwenye Nexus POS Vendor Portal umeunganishwa vizuri. Namba ya OTP ya majaribio ni: ${sampleOtp}.`;

      const payload: Record<string, any> = {
        service_id: effectiveServiceId,
        template_id: effectiveTemplateId,
        user_id: effectivePublicKey,
        template_params: {
          to_email: cleanEmail,
          email: cleanEmail,
          user_email: cleanEmail,
          recipient: cleanEmail,
          to_name: "Vendor Admin",
          user_name: "Vendor Admin",
          name: "Vendor Admin",
          owner_name: "Vendor Admin",
          business_name: "Nexus POS Vendor Portal",
          company_name: "Nexus POS",
          from_name: effectiveFromName,
          subject: testSubject,
          otp: sampleOtp,
          otp_code: sampleOtp,
          passcode: sampleOtp,
          code: sampleOtp,
          time: `${expiryTimeLabel} (10 min)`,
          expiry_minutes: "10",
          message: testText,
        },
      };
      if (effectivePrivateKey) {
        payload.accessToken = effectivePrivateKey;
      }

      const response = await fetchWithTimeout("https://api.emailjs.com/api/v1.0/email/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }, 12000);

      if (response.ok) {
        return res.json({
          success: true,
          message: `Barua pepe ya majaribio imetumwa kikamilifu kwenda ${cleanEmail} kupitia EmailJS API! Angalia Inbox au Spam yako.`,
        });
      }

      const errText = (await response.text().catch(() => "")).trim();
      if (/non-browser/i.test(errText)) {
        return res.status(400).json({
          success: false,
          error:
            "EmailJS imekataa ombi kutoka kwenye seva: Ingia dashboard.emailjs.com -> Account -> Security, washa 'Allow EmailJS API for non-browser applications', na weka Private Key yako hapa.",
        });
      }

      return res.status(400).json({
        success: false,
        error: `EmailJS imerudisha kosa (${response.status}): ${errText || "Hakiki Service ID, Template ID, Public Key na Private Key."}`,
      });
    } catch (e: any) {
      res.status(500).json({
        success: false,
        error: `Imeshindikana kuwasiliana na EmailJS: ${e?.message || "Network error"}`,
      });
    }
  });

  // Public read-only registration OTP policy endpoint (never cached, zero secrets)
  app.get("/api/auth/register/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    try {
      const platformSettings = await getGlobalServerSettings();
      res.json({
        success: true,
        requireRegistrationOtp: platformSettings?.requireRegistrationOtp !== false,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, requireRegistrationOtp: true, error: e?.message || "Failed to load registration config" });
    }
  });

  // Vendor ONLY: Read & toggle whether business registration requires Email OTP
  app.get("/api/vendor/registration-otp-config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const platformSettings = await getGlobalServerSettings();
      res.json({
        success: true,
        requireRegistrationOtp: platformSettings?.requireRegistrationOtp !== false,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Failed to load registration OTP setting" });
    }
  });

  app.post("/api/vendor/registration-otp-config", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const { requireRegistrationOtp } = req.body || {};
      if (typeof requireRegistrationOtp !== "boolean") {
        return res.status(400).json({
          success: false,
          error: "Thamani ya requireRegistrationOtp lazima iwe true au false.",
        });
      }

      const saved = await saveGlobalServerSettings({ requireRegistrationOtp });
      const safePlatform = sanitizePlatformSettingsForClient(saved);

      broadcastUpdate({
        type: "store_updated",
        subType: "settings_updated",
        settings: safePlatform,
      });

      res.json({
        success: true,
        requireRegistrationOtp: saved?.requireRegistrationOtp !== false,
        message: requireRegistrationOtp
          ? "Usajili wa biashara kwa OTP umewashwa! Wateja wapya watahitaji kuthibitisha email kwa OTP."
          : "Usajili wa biashara bila OTP umewashwa! Wateja wapya watajisajili moja kwa moja bila kuhitaji OTP.",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kuhifadhi mpangilio wa OTP ya usajili." });
    }
  });

  // =========================================================================
  // VENDOR FULL-SYSTEM DATABASE BACKUP, AUTO-SCHEDULER, DOWNLOAD & RESTORE
  // =========================================================================
  const SYSTEM_BACKUPS_DIR = path.join(process.cwd(), "backups", "system");
  const SYSTEM_BACKUP_CONFIG_FILE = path.join(process.cwd(), "backups", "system_backup_config.json");
  fs.promises.mkdir(SYSTEM_BACKUPS_DIR, { recursive: true }).catch(() => {});

  interface SystemBackupConfig {
    enabled: boolean;
    email: string;
    sendEmailOnBackup: boolean;
    intervalHours: number;
    retentionCount: number;
    includeSqlCopy: boolean;
    lastRunAt: string | null;
    lastRunStatus: "SUCCESS" | "ERROR" | null;
    lastRunMessage: string | null;
    lastRunFile: string | null;
    lastEmailStatus: "SENT" | "SKIPPED" | "FAILED" | null;
    lastEmailMessage: string | null;
    nextRunAt: string | null;
    googleDriveEnabled: boolean;
    googleDriveEmail: string;
    googleDriveFolderName: string;
    googleDriveIntervalHours: number;
    googleDriveIncludeSql: boolean;
    googleDriveSyncImages: boolean;
    googleDriveLastSyncAt: string | null;
    googleDriveLastSyncStatus: "SUCCESS" | "ERROR" | null;
    googleDriveLastSyncFile: string | null;
    googleDriveLastSyncMessage: string | null;
  }

  const DEFAULT_SYSTEM_BACKUP_CONFIG: SystemBackupConfig = {
    enabled: false,
    email: "",
    sendEmailOnBackup: true,
    intervalHours: 24,
    retentionCount: 10,
    includeSqlCopy: true,
    lastRunAt: null,
    lastRunStatus: null,
    lastRunMessage: null,
    lastRunFile: null,
    lastEmailStatus: null,
    lastEmailMessage: null,
    nextRunAt: null,
    googleDriveEnabled: false,
    googleDriveEmail: "",
    googleDriveFolderName: "NexusPOS Backups",
    googleDriveIntervalHours: 24,
    googleDriveIncludeSql: false,
    googleDriveSyncImages: true,
    googleDriveLastSyncAt: null,
    googleDriveLastSyncStatus: null,
    googleDriveLastSyncFile: null,
    googleDriveLastSyncMessage: null,
  };

  const SAFE_UPLOAD_IMAGE_NAME_RE = /^[a-zA-Z0-9._-]{3,160}\.(jpg|jpeg|png|webp|gif)$/i;
  const MAX_BACKUP_IMAGE_BYTES = 5 * 1024 * 1024;

  function resolveSafeUploadImagePath(fileName: string): string | null {
    if (!fileName || typeof fileName !== "string") return null;
    const trimmed = fileName.trim();
    if (!SAFE_UPLOAD_IMAGE_NAME_RE.test(trimmed)) return null;
    if (trimmed.includes("..") || trimmed.includes("/") || trimmed.includes("\\")) return null;
    const baseDir = path.resolve(UPLOADS_DIR);
    const resolved = path.resolve(baseDir, trimmed);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    return resolved;
  }

  function guessImageMimeType(fileName: string): string {
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".webp")) return "image/webp";
    if (lower.endsWith(".gif")) return "image/gif";
    return "image/jpeg";
  }

  async function collectUploadedImagesForBackup(includeBase64 = true): Promise<{
    images: Array<{ fileName: string; mimeType: string; sizeBytes: number; base64Data: string }>;
    totalBytes: number;
  }> {
    const images: Array<{ fileName: string; mimeType: string; sizeBytes: number; base64Data: string }> = [];
    let totalBytes = 0;
    try {
      if (!fs.existsSync(UPLOADS_DIR)) return { images, totalBytes };
      const entries = await fs.promises.readdir(UPLOADS_DIR, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const safePath = resolveSafeUploadImagePath(entry.name);
        if (!safePath) continue;
        try {
          const st = await fs.promises.stat(safePath);
          if (st.size <= 0 || st.size > MAX_BACKUP_IMAGE_BYTES) continue;
          totalBytes += st.size;
          const base64Data = includeBase64 ? (await fs.promises.readFile(safePath)).toString("base64") : "";
          images.push({
            fileName: entry.name,
            mimeType: guessImageMimeType(entry.name),
            sizeBytes: st.size,
            base64Data,
          });
        } catch {}
      }
    } catch {}
    return { images, totalBytes };
  }

  const SAFE_BACKUP_FILENAME_RE = /^[a-zA-Z0-9._-]{6,140}\.(json|sql)$/;
  const ALLOWED_BACKUP_INTERVAL_HOURS = [1, 3, 6, 12, 24, 72, 168];

  function computeNextBackupRunAt(cfg: SystemBackupConfig): string | null {
    if (!cfg.enabled) return null;
    const intervalMs = Math.max(1, Number(cfg.intervalHours) || 24) * 60 * 60 * 1000;
    const baseMs = cfg.lastRunAt && !isNaN(Date.parse(cfg.lastRunAt)) ? Date.parse(cfg.lastRunAt) : Date.now();
    return new Date(baseMs + intervalMs).toISOString();
  }

  async function readSystemBackupConfig(): Promise<SystemBackupConfig> {
    try {
      if (fs.existsSync(SYSTEM_BACKUP_CONFIG_FILE)) {
        const raw = await fs.promises.readFile(SYSTEM_BACKUP_CONFIG_FILE, "utf-8");
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          const merged: SystemBackupConfig = {
            ...DEFAULT_SYSTEM_BACKUP_CONFIG,
            ...(parsed && typeof parsed === "object" ? parsed : {}),
          };
          merged.nextRunAt = computeNextBackupRunAt(merged);
          return merged;
        }
      }
    } catch (e: any) {
      console.warn("[SystemBackup] Could not read config:", e?.message);
    }
    return { ...DEFAULT_SYSTEM_BACKUP_CONFIG };
  }

  async function writeSystemBackupConfig(cfg: SystemBackupConfig): Promise<SystemBackupConfig> {
    await fs.promises.mkdir(path.dirname(SYSTEM_BACKUP_CONFIG_FILE), { recursive: true });
    const nextCfg: SystemBackupConfig = {
      ...cfg,
      nextRunAt: computeNextBackupRunAt(cfg),
    };
    await writeJsonAtomic(SYSTEM_BACKUP_CONFIG_FILE, nextCfg);
    return nextCfg;
  }

  function resolveSafeBackupFilePath(filename: string): string | null {
    if (!filename || typeof filename !== "string") return null;
    const trimmed = filename.trim();
    if (!SAFE_BACKUP_FILENAME_RE.test(trimmed)) return null;
    if (trimmed.includes("..") || trimmed.includes("/") || trimmed.includes("\\")) return null;
    const resolved = path.resolve(SYSTEM_BACKUPS_DIR, trimmed);
    const baseDir = path.resolve(SYSTEM_BACKUPS_DIR);
    if (!resolved.startsWith(baseDir + path.sep)) return null;
    return resolved;
  }

  function stripDangerousKeysDeep(input: any, depth = 0): any {
    if (depth > 25 || input === null || typeof input !== "object") return input;
    if (Array.isArray(input)) {
      return input.map((item) => stripDangerousKeysDeep(item, depth + 1));
    }
    const clean: Record<string, any> = {};
    for (const [k, v] of Object.entries(input)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      clean[k] = stripDangerousKeysDeep(v, depth + 1);
    }
    return clean;
  }

  async function buildFullSystemBackupPayload(trigger: "MANUAL" | "AUTO" | "PRE_RESTORE" | "DOWNLOAD") {
    const partitionKeyMap = new Map<string, { tenantId: string; businessType: string }>();

    const diskPartitions = await listAllTenantPartitions();
    for (const p of diskPartitions) {
      const k = `${p.tenantId}::${p.businessType}`;
      partitionKeyMap.set(k, { tenantId: p.tenantId, businessType: p.businessType });
    }

    if (isMySQLConnected()) {
      const mysqlPartitions = await listAllMySQLStorePartitions();
      for (const p of mysqlPartitions) {
        const safeTenant = validateTenantId(p.tenantId, DEFAULT_TENANT_ID);
        const safeBType = validateBusinessType(p.businessType, "RETAIL");
        const k = `${safeTenant}::${safeBType}`;
        if (!partitionKeyMap.has(k)) {
          partitionKeyMap.set(k, { tenantId: safeTenant, businessType: safeBType });
        }
      }
    }

    const partitions: Array<{ tenantId: string; businessType: string; store: any }> = [];
    const tenantIds = new Set<string>();
    let totalProducts = 0;
    let totalSales = 0;
    let totalCustomers = 0;
    let totalExpenses = 0;
    let totalUsers = 0;
    let embeddedProductImagesCount = 0;

    for (const entry of partitionKeyMap.values()) {
      let storeData: any = null;
      if (isMySQLConnected()) {
        try {
          storeData = await getStoreFromMySQL(entry.businessType, entry.tenantId);
        } catch {}
      }
      if (!storeData) {
        const pFile = getPartitionFilePath(entry.businessType, entry.tenantId);
        if (fs.existsSync(pFile)) {
          try {
            const raw = await fs.promises.readFile(pFile, "utf-8");
            if (raw.trim()) storeData = JSON.parse(raw);
          } catch {}
        }
      }
      if (!storeData || typeof storeData !== "object") continue;

      tenantIds.add(entry.tenantId);
      const productsList = Array.isArray(storeData.products) ? storeData.products : [];
      totalProducts += productsList.length;
      for (const p of productsList) {
        const img = p?.imageUrl || p?.image;
        if (typeof img === "string" && img.startsWith("data:image/")) {
          embeddedProductImagesCount++;
        }
      }
      totalSales += Array.isArray(storeData.sales) ? storeData.sales.length : 0;
      totalCustomers += Array.isArray(storeData.customers) ? storeData.customers.length : 0;
      totalExpenses += Array.isArray(storeData.expenses) ? storeData.expenses.length : 0;
      totalUsers += Array.isArray(storeData.users) ? storeData.users.length : 0;

      partitions.push({
        tenantId: entry.tenantId,
        businessType: entry.businessType,
        store: storeData,
      });
    }

    const { images: uploadedImages, totalBytes: uploadedImagesBytes } = await collectUploadedImagesForBackup(true);

    let platformSettings: any = null;
    try {
      platformSettings = await getGlobalServerSettings();
    } catch {}

    let transactions: any[] = [];
    try {
      if (fs.existsSync(TRANSACTIONS_FILE)) {
        const rawTx = await fs.promises.readFile(TRANSACTIONS_FILE, "utf-8");
        const parsedTx = rawTx.trim() ? JSON.parse(rawTx) : [];
        if (Array.isArray(parsedTx)) transactions = parsedTx;
      }
    } catch {}

    let visitorLogs: any[] = [];
    try {
      if (fs.existsSync(VISITOR_LOGS_FILE)) {
        const rawVis = await fs.promises.readFile(VISITOR_LOGS_FILE, "utf-8");
        const parsedVis = rawVis.trim() ? JSON.parse(rawVis) : [];
        if (Array.isArray(parsedVis)) visitorLogs = parsedVis;
      }
    } catch {}

    return {
      format: "NEXUS_POS_FULL_SYSTEM_BACKUP" as const,
      version: 1,
      generatedAt: new Date().toISOString(),
      trigger,
      summary: {
        tenantsCount: tenantIds.size,
        partitionsCount: partitions.length,
        totalProducts,
        totalSales,
        totalCustomers,
        totalExpenses,
        totalUsers,
        transactionsCount: transactions.length,
        visitorLogsCount: visitorLogs.length,
        uploadedImagesCount: uploadedImages.length,
        uploadedImagesBytes,
        embeddedProductImagesCount,
        totalProductImages: uploadedImages.length + embeddedProductImagesCount,
      },
      platformSettings,
      transactions,
      visitorLogs,
      uploadedImages,
      partitions,
    };
  }

  async function detectBackupEmailChannel(): Promise<{ configured: boolean; provider: string | null }> {
    const envSmtpHost = String(process.env.SMTP_HOST || "").trim();
    const envSmtpUser = String(process.env.SMTP_USER || "").trim();
    const envSmtpPass = String(process.env.SMTP_PASS || "").trim();
    if (envSmtpHost && envSmtpUser && envSmtpPass) {
      return { configured: true, provider: "ENV_SMTP" };
    }
    const resendApiKey = String(process.env.RESEND_API_KEY || "").trim();
    if (resendApiKey) {
      return { configured: true, provider: "RESEND" };
    }
    const globalSettings = await getGlobalServerSettings();
    const cfg = globalSettings?.emailConfig;
    if (cfg && cfg.enabled && cfg.provider !== "EmailJS") {
      const host = String(cfg.host || (cfg.provider === "Gmail" ? "smtp.gmail.com" : "")).trim();
      const user = String(cfg.user || "").trim();
      const pass = String(cfg.password || "").trim();
      if (host && user && pass) {
        return { configured: true, provider: "SETTINGS_SMTP" };
      }
    }
    return { configured: false, provider: null };
  }

  async function sendBackupEmailIfConfigured(params: {
    toEmail: string;
    filename: string;
    filePath: string;
    fileSizeBytes: number;
    trigger: string;
    summary: {
      tenantsCount: number;
      partitionsCount: number;
      totalProducts: number;
      totalSales: number;
      totalCustomers: number;
    };
  }): Promise<{ status: "SENT" | "SKIPPED" | "FAILED"; message: string }> {
    const to = String(params.toEmail || "").trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return { status: "SKIPPED", message: "Hakuna email halali ya mpokeaji iliyowekwa." };
    }

    const sizeMb = (params.fileSizeBytes / (1024 * 1024)).toFixed(2);
    const MAX_ATTACHMENT_BYTES = 14 * 1024 * 1024;
    const canAttach = params.fileSizeBytes > 0 && params.fileSizeBytes <= MAX_ATTACHMENT_BYTES;
    const subject = `[Nexus POS] Full System Backup (${params.trigger}) - ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const textBody = [
      `Habari Vendor,`,
      ``,
      `Nakala kamili ya database ya mfumo mzima wa Nexus POS imehifadhiwa kikamilifu kwenye seva.`,
      ``,
      `Faili: ${params.filename}`,
      `Ukubwa: ${sizeMb} MB`,
      `Aina: ${params.trigger}`,
      `Biashara (Tenants): ${params.summary.tenantsCount} (${params.summary.partitionsCount} partitions)`,
      `Jumla ya Bidhaa: ${params.summary.totalProducts}`,
      `Jumla ya Mauzo: ${params.summary.totalSales}`,
      `Jumla ya Wateja: ${params.summary.totalCustomers}`,
      ``,
      canAttach
        ? `Faili la nakala (.json) limeambatanishwa kwenye barua pepe hii.`
        : `Faili ni kubwa zaidi ya 14 MB kwa attachment ya email — pakua nakala moja kwa moja kutoka Vendor Portal > Backup ya Database.`,
    ].join("\n");

    const envSmtpHost = String(process.env.SMTP_HOST || "").trim();
    const envSmtpUser = String(process.env.SMTP_USER || "").trim();
    const envSmtpPass = String(process.env.SMTP_PASS || "").trim();
    const envSmtpPort = Number(process.env.SMTP_PORT || 587) || 587;
    const envSmtpSecure = String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || envSmtpPort === 465;
    const envSmtpFrom = String(process.env.SMTP_FROM || envSmtpUser || "no-reply@nexuspos.co.tz").trim();

    if (envSmtpHost && envSmtpUser && envSmtpPass) {
      try {
        const transporter = nodemailer.createTransport({
          host: envSmtpHost,
          port: envSmtpPort,
          secure: envSmtpSecure,
          auth: { user: envSmtpUser, pass: envSmtpPass },
          connectionTimeout: 10000,
          greetingTimeout: 10000,
          socketTimeout: 20000,
        });
        await transporter.sendMail({
          from: envSmtpFrom.includes("<") ? envSmtpFrom : `"Nexus POS Backup" <${envSmtpFrom}>`,
          to,
          subject,
          text: textBody,
          ...(canAttach ? { attachments: [{ filename: params.filename, path: params.filePath }] } : {}),
        });
        return {
          status: "SENT",
          message: canAttach
            ? `Nakala imetumwa kwa ${to} (SMTP + attachment).`
            : `Taarifa ya backup imetumwa kwa ${to} (faili > 14MB, pakua kwenye Vendor Portal).`,
        };
      } catch (err: any) {
        return { status: "FAILED", message: `SMTP ilishindwa kutuma email: ${err?.message || "Connection error"}` };
      }
    }

    const globalSettings = await getGlobalServerSettings();
    const cfg = globalSettings?.emailConfig;
    if (cfg && cfg.enabled && cfg.provider !== "EmailJS") {
      const host = String(cfg.host || (cfg.provider === "Gmail" ? "smtp.gmail.com" : "")).trim();
      const user = String(cfg.user || "").trim();
      const pass = String(cfg.password || "").trim();
      const port = Number(cfg.port || 587) || 587;
      if (host && user && pass) {
        try {
          const transporter = nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 20000,
          });
          const fromEmail = String(cfg.fromEmail || user).trim();
          const fromName = String(cfg.fromName || "Nexus POS Backup").trim();
          await transporter.sendMail({
            from: `"${fromName.replace(/"/g, "")}" <${fromEmail}>`,
            to,
            subject,
            text: textBody,
            ...(canAttach ? { attachments: [{ filename: params.filename, path: params.filePath }] } : {}),
          });
          return {
            status: "SENT",
            message: canAttach
              ? `Nakala imetumwa kwa ${to} (Settings SMTP + attachment).`
              : `Taarifa ya backup imetumwa kwa ${to} (Settings SMTP).`,
          };
        } catch (err: any) {
          return { status: "FAILED", message: `SMTP ya mfumo ilishindwa: ${err?.message || "Auth error"}` };
        }
      }
    }

    const resendApiKey = String(process.env.RESEND_API_KEY || "").trim();
    if (resendApiKey) {
      try {
        const fromAddress = String(process.env.SMTP_FROM || "Nexus POS Backup <onboarding@resend.dev>").trim();
        const response = await fetchWithTimeout("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${resendApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            from: fromAddress,
            to: [to],
            subject,
            text: textBody,
          }),
        }, 12000);
        if (response.ok) {
          return { status: "SENT", message: `Taarifa ya backup imetumwa kwa ${to} kupitia Resend.` };
        }
        return { status: "FAILED", message: `Resend API ilirudisha kosa (${response.status}).` };
      } catch (err: any) {
        return { status: "FAILED", message: `Resend error: ${err?.message || "Network error"}` };
      }
    }

    return {
      status: "SKIPPED",
      message: "Backup imehifadhiwa kwenye seva. Weka SMTP_HOST/SMTP_USER/SMTP_PASS kwenye .env ili itumwe kwa email moja kwa moja.",
    };
  }

  async function listSavedSystemBackups() {
    await fs.promises.mkdir(SYSTEM_BACKUPS_DIR, { recursive: true });
    const entries = await fs.promises.readdir(SYSTEM_BACKUPS_DIR, { withFileTypes: true });
    const files: Array<{
      filename: string;
      format: "json" | "sql";
      trigger: "AUTO" | "MANUAL" | "PRE_RESTORE";
      sizeBytes: number;
      createdAt: string;
    }> = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!SAFE_BACKUP_FILENAME_RE.test(entry.name)) continue;
      const fullPath = resolveSafeBackupFilePath(entry.name);
      if (!fullPath) continue;
      try {
        const st = await fs.promises.stat(fullPath);
        const lower = entry.name.toLowerCase();
        const trigger: "AUTO" | "MANUAL" | "PRE_RESTORE" = lower.includes("_pre_restore_")
          ? "PRE_RESTORE"
          : lower.includes("_auto_")
            ? "AUTO"
            : "MANUAL";
        files.push({
          filename: entry.name,
          format: lower.endsWith(".sql") ? "sql" : "json",
          trigger,
          sizeBytes: st.size,
          createdAt: st.mtime.toISOString(),
        });
      } catch {}
    }

    files.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return files;
  }

  async function pruneOldSystemBackups(retentionCount: number): Promise<void> {
    const keep = Math.min(50, Math.max(2, Math.round(Number(retentionCount) || 10)));
    const all = await listSavedSystemBackups();
    const autoJson = all.filter((f) => f.trigger === "AUTO" && f.format === "json");
    const autoSql = all.filter((f) => f.trigger === "AUTO" && f.format === "sql");
    const preRestore = all.filter((f) => f.trigger === "PRE_RESTORE");

    const toDelete = [
      ...autoJson.slice(keep),
      ...autoSql.slice(keep),
      ...preRestore.slice(5),
    ];

    for (const item of toDelete) {
      const target = resolveSafeBackupFilePath(item.filename);
      if (target) {
        await fs.promises.unlink(target).catch(() => {});
      }
    }
  }

  let isSystemBackupRunning = false;

  async function runFullSystemBackup(
    trigger: "MANUAL" | "AUTO" | "PRE_RESTORE"
  ): Promise<{
    success: boolean;
    filename: string;
    sqlFilename: string | null;
    sizeBytes: number;
    summary: any;
    emailResult: { status: "SENT" | "SKIPPED" | "FAILED"; message: string };
    config: SystemBackupConfig;
  }> {
    if (isSystemBackupRunning) {
      throw new Error("Backup nyingine ya mfumo mzima inaendelea sasa hivi. Subiri sekunde chache.");
    }
    isSystemBackupRunning = true;
    try {
      await fs.promises.mkdir(SYSTEM_BACKUPS_DIR, { recursive: true });
      const cfg = await readSystemBackupConfig();
      const payload = await buildFullSystemBackupPayload(trigger);

      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const baseName = `nexus_full_backup_${trigger.toLowerCase()}_${stamp}`;
      const jsonFilename = `${baseName}.json`;
      const jsonPath = resolveSafeBackupFilePath(jsonFilename);
      if (!jsonPath) throw new Error("Invalid generated backup filename");

      await writeJsonAtomic(jsonPath, payload);
      const stat = await fs.promises.stat(jsonPath);

      let sqlFilename: string | null = null;
      if (cfg.includeSqlCopy && trigger !== "PRE_RESTORE") {
        const candidateSql = `${baseName}.sql`;
        const sqlPath = resolveSafeBackupFilePath(candidateSql);
        if (sqlPath) {
          const sqlContent = generateFullSystemSQLDump({
            partitions: payload.partitions,
            platformSettings: payload.platformSettings,
            transactions: payload.transactions,
            visitorLogs: payload.visitorLogs,
            uploadedImages: payload.uploadedImages,
            generatedAt: payload.generatedAt,
          });
          const tmpSql = `${sqlPath}.tmp.${process.pid}.${Date.now()}`;
          await fs.promises.writeFile(tmpSql, sqlContent, "utf-8");
          await fs.promises.rename(tmpSql, sqlPath);
          sqlFilename = candidateSql;
        }
      }

      await pruneOldSystemBackups(cfg.retentionCount);

      let emailResult: { status: "SENT" | "SKIPPED" | "FAILED"; message: string } = {
        status: "SKIPPED",
        message: "Kutuma email kumezimwa.",
      };

      if (trigger !== "PRE_RESTORE" && cfg.sendEmailOnBackup && cfg.email.trim()) {
        emailResult = await sendBackupEmailIfConfigured({
          toEmail: cfg.email.trim(),
          filename: jsonFilename,
          filePath: jsonPath,
          fileSizeBytes: stat.size,
          trigger,
          summary: payload.summary,
        });
      }

      const updatedCfg =
        trigger === "PRE_RESTORE"
          ? cfg
          : await writeSystemBackupConfig({
              ...cfg,
              lastRunAt: payload.generatedAt,
              lastRunStatus: "SUCCESS",
              lastRunMessage: `Backup imekamilika (${payload.summary.tenantsCount} biashara, ${payload.summary.partitionsCount} partitions).`,
              lastRunFile: jsonFilename,
              lastEmailStatus: emailResult.status,
              lastEmailMessage: emailResult.message,
            });

      return {
        success: true,
        filename: jsonFilename,
        sqlFilename,
        sizeBytes: stat.size,
        summary: payload.summary,
        emailResult,
        config: updatedCfg,
      };
    } catch (err: any) {
      if (trigger !== "PRE_RESTORE") {
        const cfg = await readSystemBackupConfig();
        await writeSystemBackupConfig({
          ...cfg,
          lastRunAt: new Date().toISOString(),
          lastRunStatus: "ERROR",
          lastRunMessage: err?.message || "Backup failed",
        }).catch(() => {});
      }
      throw err;
    } finally {
      isSystemBackupRunning = false;
    }
  }

  // Background automatic full-system backup scheduler (checks every 60s)
  setInterval(() => {
    void (async () => {
      try {
        if (isSystemBackupRunning) return;
        const cfg = await readSystemBackupConfig();
        if (!cfg.enabled) return;
        const intervalMs = Math.max(1, Number(cfg.intervalHours) || 24) * 60 * 60 * 1000;
        const lastMs = cfg.lastRunAt && !isNaN(Date.parse(cfg.lastRunAt)) ? Date.parse(cfg.lastRunAt) : 0;
        if (!lastMs || Date.now() - lastMs >= intervalMs) {
          console.log(`[SystemBackup] Running scheduled AUTO backup (interval=${cfg.intervalHours}h)...`);
          const res = await runFullSystemBackup("AUTO");
          console.log(`[SystemBackup] AUTO backup completed: ${res.filename} (${res.emailResult.status})`);
        }
      } catch (e: any) {
        console.warn("[SystemBackup] Scheduled backup error:", e?.message || e);
      }
    })();
  }, 60 * 1000).unref();

  // Vendor ONLY: Get auto-backup schedule config, email readiness, and live full-system stats
  app.get("/api/vendor/system-backup/config", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const [config, emailChannel, files, livePayload] = await Promise.all([
        readSystemBackupConfig(),
        detectBackupEmailChannel(),
        listSavedSystemBackups(),
        buildFullSystemBackupPayload("DOWNLOAD"),
      ]);
      res.json({
        success: true,
        config,
        emailChannel,
        backupsCount: files.length,
        totalBackupBytes: files.reduce((sum, f) => sum + f.sizeBytes, 0),
        liveSummary: livePayload.summary,
        mysqlConnected: isMySQLConnected(),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kusoma mipangilio ya backup." });
    }
  });

  // Vendor ONLY: Update auto-backup schedule & email config
  app.post("/api/vendor/system-backup/config", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const existing = await readSystemBackupConfig();
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const email = typeof body.email === "string" ? body.email.trim() : existing.email;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, error: "Tafadhali weka anwani ya email iliyo sahihi." });
      }
      const rawInterval = Number(body.intervalHours ?? existing.intervalHours);
      const intervalHours = ALLOWED_BACKUP_INTERVAL_HOURS.includes(rawInterval)
        ? rawInterval
        : Math.min(168, Math.max(1, Math.round(rawInterval || 24)));
      const retentionCount = Math.min(50, Math.max(2, Math.round(Number(body.retentionCount ?? existing.retentionCount) || 10)));

      const googleDriveEmail =
        typeof body.googleDriveEmail === "string" ? body.googleDriveEmail.trim() : existing.googleDriveEmail;
      if (googleDriveEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(googleDriveEmail)) {
        return res.status(400).json({ success: false, error: "Tafadhali weka email halali ya Google Drive." });
      }
      const rawDriveInterval = Number(body.googleDriveIntervalHours ?? existing.googleDriveIntervalHours);
      const googleDriveIntervalHours = ALLOWED_BACKUP_INTERVAL_HOURS.includes(rawDriveInterval)
        ? rawDriveInterval
        : Math.min(168, Math.max(1, Math.round(rawDriveInterval || 24)));
      const googleDriveFolderName =
        typeof body.googleDriveFolderName === "string" && body.googleDriveFolderName.trim()
          ? body.googleDriveFolderName.trim().replace(/['"\\]/g, "").slice(0, 80)
          : existing.googleDriveFolderName || "NexusPOS Backups";

      const saved = await writeSystemBackupConfig({
        ...existing,
        enabled: typeof body.enabled === "boolean" ? body.enabled : existing.enabled,
        email,
        sendEmailOnBackup: typeof body.sendEmailOnBackup === "boolean" ? body.sendEmailOnBackup : existing.sendEmailOnBackup,
        intervalHours,
        retentionCount,
        includeSqlCopy: typeof body.includeSqlCopy === "boolean" ? body.includeSqlCopy : existing.includeSqlCopy,
        googleDriveEnabled: typeof body.googleDriveEnabled === "boolean" ? body.googleDriveEnabled : existing.googleDriveEnabled,
        googleDriveEmail,
        googleDriveFolderName,
        googleDriveIntervalHours,
        googleDriveIncludeSql: typeof body.googleDriveIncludeSql === "boolean" ? body.googleDriveIncludeSql : existing.googleDriveIncludeSql,
        googleDriveSyncImages: typeof body.googleDriveSyncImages === "boolean" ? body.googleDriveSyncImages : existing.googleDriveSyncImages,
      });

      const emailChannel = await detectBackupEmailChannel();
      res.json({
        success: true,
        config: saved,
        emailChannel,
        message: saved.googleDriveEnabled || saved.enabled
          ? "Mipangilio ya Automatic Backup (Google Drive & Seva) imehifadhiwa kikamilifu!"
          : "Mipangilio ya backup ya mfumo mzima imehifadhiwa.",
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kuhifadhi mipangilio ya backup." });
    }
  });

  // Vendor ONLY: Record latest Google Drive sync status (metadata only, no tokens)
  app.post("/api/vendor/system-backup/drive-status", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const existing = await readSystemBackupConfig();
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const status = body.status === "ERROR" ? "ERROR" : "SUCCESS";
      const file = typeof body.filename === "string" ? body.filename.trim().slice(0, 180) : existing.googleDriveLastSyncFile;
      const message = typeof body.message === "string" ? body.message.trim().slice(0, 300) : null;
      const email =
        typeof body.email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
          ? body.email.trim()
          : existing.googleDriveEmail;

      const saved = await writeSystemBackupConfig({
        ...existing,
        googleDriveEmail: email,
        googleDriveLastSyncAt: new Date().toISOString(),
        googleDriveLastSyncStatus: status,
        googleDriveLastSyncFile: file || null,
        googleDriveLastSyncMessage: message,
      });

      res.json({ success: true, config: saved });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kuhifadhi taarifa ya Google Drive sync." });
    }
  });

  // Vendor ONLY: List all saved server backup snapshots
  app.get("/api/vendor/system-backup/list", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const files = await listSavedSystemBackups();
      res.json({ success: true, files });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kuorodhesha nakala za backup." });
    }
  });

  // Vendor ONLY: Trigger an immediate full-system backup snapshot on server
  app.post("/api/vendor/system-backup/run", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const result = await runFullSystemBackup("MANUAL");
      const files = await listSavedSystemBackups();
      res.json({
        ...result,
        files,
        message: `Backup kamili ya mfumo mzima (${result.filename}) imehifadhiwa kikamilifu!`,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kutengeneza backup ya mfumo mzima." });
    }
  });

  // Vendor ONLY: Direct download of complete full-system JSON database archive
  app.get("/api/vendor/system-backup/export-json", async (req, res) => {
    if (!requireVendor(req, res)) return;
    try {
      const payload = await buildFullSystemBackupPayload("DOWNLOAD");
      const dateTag = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="nexus_pos_FULL_SYSTEM_${dateTag}.json"`);
      res.send(JSON.stringify(payload, null, 2));
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kupakua database ya mfumo mzima (JSON)." });
    }
  });

  // Vendor ONLY: Direct download of complete full-system SQL MySQL dump
  app.get("/api/vendor/system-backup/export-sql", async (req, res) => {
    if (!requireVendor(req, res)) return;
    try {
      const payload = await buildFullSystemBackupPayload("DOWNLOAD");
      const sqlContent = generateFullSystemSQLDump({
        partitions: payload.partitions,
        platformSettings: payload.platformSettings,
        transactions: payload.transactions,
        visitorLogs: payload.visitorLogs,
        uploadedImages: payload.uploadedImages,
        generatedAt: payload.generatedAt,
      });
      const dateTag = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      res.setHeader("Content-Type", "application/sql; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="nexus_pos_FULL_SYSTEM_${dateTag}.sql"`);
      res.send(sqlContent);
    } catch (e: any) {
      res.status(500).send(`-- Error generating full-system SQL backup: ${e?.message || "Unknown error"}`);
    }
  });

  // Vendor ONLY: Export all customer product & store images (public/uploads + embedded base64) for Google Drive folder sync
  app.get("/api/vendor/system-backup/images", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const payload = await buildFullSystemBackupPayload("DOWNLOAD");
      const allImages: Array<{
        fileName: string;
        mimeType: string;
        sizeBytes: number;
        base64Data: string;
        source: "upload" | "embedded";
      }> = [];
      const seenNames = new Set<string>();

      // 1. All files stored in public/uploads/
      for (const img of payload.uploadedImages || []) {
        if (!img.fileName || !img.base64Data) continue;
        seenNames.add(img.fileName);
        allImages.push({
          fileName: img.fileName,
          mimeType: img.mimeType,
          sizeBytes: img.sizeBytes,
          base64Data: img.base64Data,
          source: "upload",
        });
      }

      // 2. Embedded base64 product images across all tenants
      for (const part of payload.partitions) {
        const productsList = Array.isArray(part.store?.products) ? part.store.products : [];
        for (const p of productsList) {
          const rawImg = p?.imageUrl || p?.image;
          if (typeof rawImg !== "string" || !rawImg.startsWith("data:image/")) continue;
          const m = rawImg.match(/^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,(.+)$/i);
          if (!m) continue;
          const mimeType = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
          const b64 = m[2];
          const ext = mimeType.split("/")[1] === "jpeg" ? "jpg" : mimeType.split("/")[1];
          const safeTenant = String(part.tenantId || "default").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24);
          const safeProd = String(p?.sku || p?.name || p?.id || "item")
            .replace(/[^a-zA-Z0-9_-]/g, "_")
            .replace(/_+/g, "_")
            .slice(0, 48);
          const fileName = `prod_${safeTenant}_${safeProd}_${String(p?.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12)}.${ext}`;
          if (seenNames.has(fileName)) continue;
          const sizeBytes = Math.floor((b64.length * 3) / 4);
          if (sizeBytes <= 0 || sizeBytes > MAX_BACKUP_IMAGE_BYTES) continue;
          seenNames.add(fileName);
          allImages.push({
            fileName,
            mimeType,
            sizeBytes,
            base64Data: b64,
            source: "embedded",
          });
        }
      }

      res.json({
        success: true,
        count: allImages.length,
        totalBytes: allImages.reduce((sum, i) => sum + i.sizeBytes, 0),
        images: allImages,
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kukusanya picha za bidhaa." });
    }
  });

  // Vendor ONLY: Download a specific saved backup snapshot from backups/system/
  app.get("/api/vendor/system-backup/download/:filename", async (req, res) => {
    if (!requireVendor(req, res)) return;
    try {
      const filename = String(req.params.filename || "").trim();
      const targetPath = resolveSafeBackupFilePath(filename);
      if (!targetPath || !fs.existsSync(targetPath)) {
        return res.status(404).json({ success: false, error: "Faili la backup halikupatikana." });
      }
      const isSql = filename.toLowerCase().endsWith(".sql");
      res.setHeader("Content-Type", isSql ? "application/sql; charset=utf-8" : "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      const stream = fs.createReadStream(targetPath);
      stream.pipe(res);
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kupakua faili la backup." });
    }
  });

  // Vendor ONLY: Delete a saved backup snapshot file
  app.delete("/api/vendor/system-backup/file/:filename", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const filename = String(req.params.filename || "").trim();
      const targetPath = resolveSafeBackupFilePath(filename);
      if (!targetPath || !fs.existsSync(targetPath)) {
        return res.status(404).json({ success: false, error: "Faili la backup halikupatikana." });
      }
      await fs.promises.unlink(targetPath);
      const files = await listSavedSystemBackups();
      res.json({ success: true, files, message: `Faili ${filename} limefutwa.` });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kufuta faili la backup." });
    }
  });

  // Vendor ONLY: Upload & Restore ENTIRE system database (supports full-system .json, .sql, or saved server snapshot)
  app.post("/api/vendor/system-backup/restore", apiSensitiveLimiter, async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (!requireVendor(req, res)) return;
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      let rawBackupObj: any = null;
      let rawSqlText: string | null = null;

      if (typeof body.snapshotFilename === "string" && body.snapshotFilename.trim()) {
        const snapPath = resolveSafeBackupFilePath(body.snapshotFilename.trim());
        if (!snapPath || !fs.existsSync(snapPath)) {
          return res.status(404).json({ success: false, error: "Faili la snapshot lililochaguliwa halikupatikana kwenye seva." });
        }
        const fileContent = await fs.promises.readFile(snapPath, "utf-8");
        if (body.snapshotFilename.toLowerCase().endsWith(".sql")) {
          rawSqlText = fileContent;
        } else {
          rawBackupObj = JSON.parse(fileContent);
        }
      } else if (typeof body.sql === "string" && body.sql.trim()) {
        rawSqlText = body.sql;
      } else if (body.backup && typeof body.backup === "object") {
        rawBackupObj = body.backup;
      } else if (body.format === "NEXUS_POS_FULL_SYSTEM_BACKUP" || Array.isArray(body.partitions)) {
        rawBackupObj = body;
      } else {
        return res.status(400).json({
          success: false,
          error: "Tafadhali pakia faili halali la Nexus POS (.json au .sql) au chagua snapshot iliyohifadhiwa.",
        });
      }

      let partitionsToRestore: Array<{ tenantId: string; businessType: string; store: any }> = [];
      let platformSettingsToRestore: any = undefined;
      let transactionsToRestore: any[] | undefined = undefined;
      let visitorLogsToRestore: any[] | undefined = undefined;
      let uploadedImagesToRestore: Array<{ fileName: string; base64Data: string }> = [];

      if (rawSqlText !== null) {
        const parsedSql = parseFullSystemSQLDump(rawSqlText);
        if (!parsedSql.partitions || parsedSql.partitions.length === 0) {
          return res.status(400).json({
            success: false,
            error: "Faili la .sql halina data halali ya Nexus POS (hakuna jedwali za nexus_* au nexus_system_store).",
          });
        }
        partitionsToRestore = parsedSql.partitions;
        platformSettingsToRestore = parsedSql.platformSettings;
        transactionsToRestore = parsedSql.transactions;
        visitorLogsToRestore = parsedSql.visitorLogs;
        if (Array.isArray(parsedSql.uploadedImages)) {
          uploadedImagesToRestore = parsedSql.uploadedImages;
        }
      } else {
        const cleaned = stripDangerousKeysDeep(rawBackupObj);
        if (cleaned?.format === "NEXUS_POS_FULL_SYSTEM_BACKUP" && Array.isArray(cleaned.partitions)) {
          partitionsToRestore = cleaned.partitions.filter(
            (p: any) => p && typeof p === "object" && p.store && typeof p.store === "object"
          );
          if (cleaned.platformSettings && typeof cleaned.platformSettings === "object" && !Array.isArray(cleaned.platformSettings)) {
            platformSettingsToRestore = cleaned.platformSettings;
          }
          if (Array.isArray(cleaned.transactions)) {
            transactionsToRestore = cleaned.transactions;
          }
          if (Array.isArray(cleaned.visitorLogs)) {
            visitorLogsToRestore = cleaned.visitorLogs;
          }
          if (Array.isArray(cleaned.uploadedImages)) {
            uploadedImagesToRestore = cleaned.uploadedImages.filter(
              (img: any) => img && typeof img.fileName === "string" && typeof img.base64Data === "string"
            );
          }
        } else if (cleaned && typeof cleaned === "object" && (Array.isArray(cleaned.products) || Array.isArray(cleaned.sales) || Array.isArray(cleaned.users) || cleaned.settings)) {
          // Graceful fallback: single-tenant JSON backup uploaded here
          const singleTenant = validateTenantId(cleaned?.settings?.tenantId, DEFAULT_TENANT_ID);
          const singleBType = validateBusinessType(cleaned?.settings?.businessType, "RETAIL");
          partitionsToRestore = [{ tenantId: singleTenant, businessType: singleBType, store: cleaned }];
        } else {
          return res.status(400).json({
            success: false,
            error: "Muundo wa faili la JSON si sahihi. Hakikisha ni faili la backup ya Nexus POS.",
          });
        }
      }

      if (partitionsToRestore.length === 0) {
        return res.status(400).json({
          success: false,
          error: "Faili hili halina taarifa zozote za biashara za kurejesha.",
        });
      }

      // Automatic safety snapshot before applying full-system restore
      let safetySnapshotFile: string | null = null;
      try {
        const pre = await runFullSystemBackup("PRE_RESTORE");
        safetySnapshotFile = pre.filename;
      } catch (snapErr: any) {
        console.warn("[SystemRestore] Pre-restore safety snapshot warning:", snapErr?.message);
      }

      let restoredPartitions = 0;
      let totalProducts = 0;
      let totalSales = 0;
      let totalCustomers = 0;
      let totalUsers = 0;
      let restoredImagesCount = 0;
      const restoredTenants = new Set<string>();

      for (const part of partitionsToRestore) {
        const safeTenant = validateTenantId(part.tenantId, DEFAULT_TENANT_ID);
        const safeBType = validateBusinessType(part.businessType, "RETAIL");
        const cleanStore = stripDangerousKeysDeep(part.store);
        const sanitized = sanitizeServerStore(cleanStore, safeBType, safeTenant);

        await writePartitionFileAtomic(safeBType, safeTenant, sanitized);
        if (isMySQLConnected()) {
          await saveStoreToMySQL(sanitized, safeBType, { syncRelational: true, tenantId: safeTenant }).catch((e) => {
            console.warn(`[SystemRestore] MySQL sync warning for ${safeTenant}/${safeBType}:`, e?.message);
          });
        }

        restoredPartitions++;
        restoredTenants.add(safeTenant);
        totalProducts += Array.isArray(sanitized.products) ? sanitized.products.length : 0;
        totalSales += Array.isArray(sanitized.sales) ? sanitized.sales.length : 0;
        totalCustomers += Array.isArray(sanitized.customers) ? sanitized.customers.length : 0;
        totalUsers += Array.isArray(sanitized.users) ? sanitized.users.length : 0;
      }

      // Safely restore all uploaded product/store images back to public/uploads/
      if (uploadedImagesToRestore.length > 0) {
        await fs.promises.mkdir(UPLOADS_DIR, { recursive: true });
        for (const img of uploadedImagesToRestore) {
          const targetPath = resolveSafeUploadImagePath(img.fileName);
          if (!targetPath) continue;
          try {
            const cleanB64 = String(img.base64Data).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, "");
            const buf = Buffer.from(cleanB64, "base64");
            if (buf.length === 0 || buf.length > MAX_BACKUP_IMAGE_BYTES) continue;
            await fs.promises.writeFile(targetPath, buf);
            restoredImagesCount++;
          } catch {}
        }
      }

      if (platformSettingsToRestore && typeof platformSettingsToRestore === "object") {
        const cleanPlatform = stripDangerousKeysDeep(platformSettingsToRestore);
        await writeJsonAtomic(SETTINGS_FILE, cleanPlatform);
        settingsCache.clear();
      }

      if (Array.isArray(transactionsToRestore)) {
        await writeJsonAtomic(TRANSACTIONS_FILE, stripDangerousKeysDeep(transactionsToRestore));
      }

      if (Array.isArray(visitorLogsToRestore)) {
        await writeJsonAtomic(VISITOR_LOGS_FILE, stripDangerousKeysDeep(visitorLogsToRestore));
      }

      storeCache.clear();
      dbStatusCache.clear();
      broadcastUpdate({
        type: "store_updated",
        subType: "full_system_restored",
      });

      const files = await listSavedSystemBackups();

      res.json({
        success: true,
        safetySnapshotFile,
        files,
        summary: {
          tenantsCount: restoredTenants.size,
          partitionsCount: restoredPartitions,
          totalProducts,
          totalSales,
          totalCustomers,
          totalUsers,
          restoredImagesCount,
          platformSettingsRestored: Boolean(platformSettingsToRestore),
          transactionsRestored: Array.isArray(transactionsToRestore) ? transactionsToRestore.length : 0,
        },
        message: `Database ya mfumo mzima imerejeshwa kikamilifu (${restoredTenants.size} biashara, ${restoredPartitions} partitions, picha ${restoredImagesCount})! Nakala ya tahadhari ilihifadhiwa kabla ya kurejesha.`,
      });
    } catch (e: any) {
      console.error("[SystemRestore] Restore failed:", e);
      res.status(500).json({ success: false, error: e?.message || "Imeshindwa kurejesha database ya mfumo mzima." });
    }
  });

  // Registration Step 1: Send 6-digit Email OTP before creating a new business account
  app.post("/api/auth/register/send-otp", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredRegistrationOtps();
      const platformSettings = await getGlobalServerSettings();
      if (platformSettings?.requireRegistrationOtp === false) {
        return res.json({
          success: true,
          otpRequired: false,
          skipped: true,
          message: "Usajili bila OTP umewashwa — unaweza kuendelea kusajili moja kwa moja.",
        });
      }

      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      const rawUsername = String(req.body?.username || "").trim().toLowerCase();
      const rawBusinessName = String(req.body?.businessName || "").trim().slice(0, 120);
      const rawOwnerName = String(req.body?.ownerName || rawBusinessName || "Mmiliki wa Biashara").trim().slice(0, 100);
      const safeBType = validateBusinessType(req.body?.businessType, "RETAIL");

      if (!rawEmail || rawEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return res.status(400).json({
          success: false,
          error: "Tafadhali ingiza anwani sahihi ya barua pepe (email address).",
        });
      }

      const rawPhone = String(req.body?.phone || "").trim();

      // Check username, email, and phone uniqueness across ALL tenants BEFORE sending OTP
      if (rawUsername === "vendor") {
        return res.status(400).json({
          success: false,
          code: "USERNAME_RESERVED",
          error: 'Jina la mtumiaji "vendor" limehifadhiwa kwa ajili ya mtoa mfumo.',
        });
      }
      try {
        const allParts = await listAllTenantPartitions();
        const conflict = await findRegistrationConflict(allParts, {
          username: rawUsername || undefined,
          email: rawEmail,
          phone: rawPhone || undefined,
        });
        if (conflict) {
          return res.status(400).json({
            success: false,
            code: conflict.code,
            error: conflict.error,
          });
        }
      } catch {}

      // Enforce per-email resend cooldown (60 seconds)
      const existingRec = registrationOtpStore.get(rawEmail);
      if (existingRec && Date.now() - existingRec.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existingRec.lastSentAt)) / 1000);
        return res.status(429).json({
          success: false,
          retryAfterSeconds: waitSec,
          error: `Tafadhali subiri sekunde ${waitSec} kabla ya kuomba OTP nyingine.`,
        });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const mailResult = await sendPasswordResetOtpEmail({
        to: rawEmail,
        otp,
        ownerName: rawOwnerName,
        businessName: rawBusinessName || "Biashara Yako Mpya",
        partitionEmailConfigs: [],
        purpose: "REGISTRATION",
      });

      if (!mailResult.delivered) {
        return res.status(mailResult.notConfigured ? 503 : 502).json({
          success: false,
          code: mailResult.notConfigured ? "EMAIL_NOT_CONFIGURED" : "EMAIL_DELIVERY_FAILED",
          error: mailResult.error || "Imeshindikana kutuma OTP ya usajili kwenye barua pepe yako.",
        });
      }

      const now = Date.now();
      registrationOtpStore.set(rawEmail, {
        email: rawEmail,
        otpHash: hmacOtpDigest(`reg:${rawEmail}:${otp}`),
        expiresAt: now + OTP_TTL_MS,
        attempts: 0,
        lastSentAt: now,
      });

      return res.json({
        success: true,
        maskedEmail: maskEmail(rawEmail),
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
        message: `Namba ya OTP yenye tarakimu 6 imetumwa kwenye barua pepe yako (${maskEmail(rawEmail)}).`,
      });
    } catch (e: any) {
      console.error("[Register Send OTP] Error:", e?.message || e);
      return res.status(500).json({
        success: false,
        error: "Kuna hitilafu wakati wa kutuma OTP ya usajili. Tafadhali jaribu tena.",
      });
    }
  });

  // Registration Step 2: Verify 6-digit Email OTP and issue single-use emailVerificationToken
  app.post("/api/auth/register/verify-otp", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredRegistrationOtps();
      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      const rawOtp = String(req.body?.otp || "").replace(/\s+/g, "");

      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return res.status(400).json({ success: false, error: "Barua pepe si sahihi." });
      }
      if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({ success: false, error: "Tafadhali ingiza namba ya OTP yenye tarakimu 6." });
      }

      const record = registrationOtpStore.get(rawEmail);
      if (!record || !record.otpHash || Date.now() > record.expiresAt) {
        registrationOtpStore.delete(rawEmail);
        return res.status(400).json({
          success: false,
          error: "Namba ya OTP imekwisha muda wake au haipo. Tafadhali omba OTP mpya.",
        });
      }

      if (record.attempts >= OTP_MAX_ATTEMPTS) {
        registrationOtpStore.delete(rawEmail);
        return res.status(429).json({
          success: false,
          error: "Umejaribu namba zisizo sahihi mara nyingi. Tafadhali omba OTP mpya.",
        });
      }

      const candidateHash = hmacOtpDigest(`reg:${rawEmail}:${rawOtp}`);
      if (!safeEqualHex(record.otpHash, candidateHash)) {
        record.attempts += 1;
        const left = OTP_MAX_ATTEMPTS - record.attempts;
        if (left <= 0) {
          registrationOtpStore.delete(rawEmail);
          return res.status(429).json({
            success: false,
            error: "Umejaribu mara nyingi kimakosa. Tafadhali omba OTP mpya.",
          });
        }
        return res.status(400).json({
          success: false,
          attemptsRemaining: left,
          error: `Namba ya OTP si sahihi. Majaribio yaliyobaki: ${left}.`,
        });
      }

      // OTP verified — invalidate OTP immediately and issue single-use emailVerificationToken (15 min)
      const emailVerificationToken = crypto.randomBytes(32).toString("hex");
      record.otpHash = "";
      record.verifiedTokenHash = hmacOtpDigest(`reg:${rawEmail}:token:${emailVerificationToken}`);
      record.verifiedExpiresAt = Date.now() + 15 * 60 * 1000;

      return res.json({
        success: true,
        emailVerificationToken,
        message: "Barua pepe yako imethibitishwa kikamilifu!",
      });
    } catch (e: any) {
      console.error("[Register Verify OTP] Error:", e?.message || e);
      return res.status(500).json({ success: false, error: "Imeshindikana kuthibitisha OTP." });
    }
  });

  // Step 1: Request Password Reset OTP for a registered Business Owner email
  app.post("/api/auth/forgot-password", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredPasswordResets();
      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      if (!rawEmail || rawEmail.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return res.status(400).json({
          success: false,
          error: "Tafadhali ingiza anwani sahihi ya barua pepe (email address).",
        });
      }

      // Enforce per-email resend cooldown
      const existingRec = passwordResetStore.get(rawEmail);
      if (existingRec && Date.now() - existingRec.lastSentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((OTP_RESEND_COOLDOWN_MS - (Date.now() - existingRec.lastSentAt)) / 1000);
        return res.status(429).json({
          success: false,
          retryAfterSeconds: waitSec,
          error: `Tafadhali subiri sekunde ${waitSec} kabla ya kuomba OTP nyingine.`,
        });
      }

      const { matches, partitionEmailConfigs } = await findBusinessOwnersByEmail(rawEmail);
      if (matches.length === 0) {
        return res.status(404).json({
          success: false,
          error: "Hakuna akaunti ya mmiliki wa biashara iliyosajiliwa kwa barua pepe hii. Hakikisha umeandika email sahihi uliyotumia kujisajili.",
        });
      }

      const otp = String(crypto.randomInt(100000, 1000000));
      const primaryMatch = matches[0];

      const mailResult = await sendPasswordResetOtpEmail({
        to: rawEmail,
        otp,
        ownerName: primaryMatch.ownerName,
        businessName: primaryMatch.businessName,
        partitionEmailConfigs,
      });

      if (!mailResult.delivered) {
        return res.status(mailResult.notConfigured ? 503 : 502).json({
          success: false,
          code: mailResult.notConfigured ? "EMAIL_NOT_CONFIGURED" : "EMAIL_DELIVERY_FAILED",
          error: mailResult.error || "Imeshindikana kutuma barua pepe ya OTP kwa sasa. Jaribu tena baadaye.",
        });
      }

      const now = Date.now();
      passwordResetStore.set(rawEmail, {
        email: rawEmail,
        otpHash: hmacOtpDigest(`${rawEmail}:${otp}`),
        expiresAt: now + OTP_TTL_MS,
        attempts: 0,
        lastSentAt: now,
        matches,
      });

      return res.json({
        success: true,
        maskedEmail: maskEmail(rawEmail),
        expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
        message: `Namba ya OTP yenye tarakimu 6 imetumwa kwenye barua pepe yako (${maskEmail(rawEmail)}).`,
      });
    } catch (e: any) {
      console.error("[Forgot Password] Error:", e?.message || e);
      return res.status(500).json({
        success: false,
        error: "Kuna hitilafu imetokea wakati wa kutuma OTP. Tafadhali jaribu tena.",
      });
    }
  });

  // Step 2: Verify 6-digit OTP and issue single-use cryptographic reset token
  app.post("/api/auth/verify-reset-otp", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredPasswordResets();
      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      const rawOtp = String(req.body?.otp || "").replace(/\s+/g, "");

      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        return res.status(400).json({ success: false, error: "Barua pepe si sahihi." });
      }
      if (!/^\d{6}$/.test(rawOtp)) {
        return res.status(400).json({ success: false, error: "Tafadhali ingiza namba ya OTP yenye tarakimu 6." });
      }

      const record = passwordResetStore.get(rawEmail);
      if (!record || !record.otpHash || Date.now() > record.expiresAt) {
        passwordResetStore.delete(rawEmail);
        return res.status(400).json({
          success: false,
          error: "Namba ya OTP imekwisha muda wake au haipo. Tafadhali omba OTP mpya.",
        });
      }

      if (record.attempts >= OTP_MAX_ATTEMPTS) {
        passwordResetStore.delete(rawEmail);
        return res.status(429).json({
          success: false,
          error: "Umejaribu namba zisizo sahihi mara nyingi. Tafadhali omba OTP mpya.",
        });
      }

      const expectedHash = record.otpHash;
      const candidateHash = hmacOtpDigest(`${rawEmail}:${rawOtp}`);
      if (!safeEqualHex(expectedHash, candidateHash)) {
        record.attempts += 1;
        const left = OTP_MAX_ATTEMPTS - record.attempts;
        if (left <= 0) {
          passwordResetStore.delete(rawEmail);
          return res.status(429).json({
            success: false,
            error: "Umejaribu mara nyingi kimakosa. Tafadhali omba OTP mpya.",
          });
        }
        return res.status(400).json({
          success: false,
          attemptsRemaining: left,
          error: `Namba ya OTP si sahihi. Majaribio yaliyobaki: ${left}.`,
        });
      }

      // OTP verified — invalidate OTP immediately and issue single-use reset token
      const resetToken = crypto.randomBytes(32).toString("hex");
      record.otpHash = "";
      record.verifiedTokenHash = hmacOtpDigest(`${rawEmail}:token:${resetToken}`);
      record.verifiedExpiresAt = Date.now() + RESET_TOKEN_TTL_MS;

      return res.json({
        success: true,
        resetToken,
        accounts: record.matches.map((m) => ({
          tenantId: m.tenantId,
          username: m.username,
          businessName: m.businessName,
          businessType: m.businessType,
        })),
        message: "OTP imethibitishwa! Sasa weka neno lako la siri jipya.",
      });
    } catch (e: any) {
      console.error("[Verify OTP] Error:", e?.message || e);
      return res.status(500).json({ success: false, error: "Imeshindikana kuthibitisha OTP." });
    }
  });

  // Step 3: Set new password using verified single-use reset token
  app.post("/api/auth/reset-password", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      pruneExpiredPasswordResets();
      const rawEmail = String(req.body?.email || "").trim().toLowerCase();
      const resetToken = String(req.body?.resetToken || "").trim();
      const newPassword = String(req.body?.newPassword || "");
      const confirmPassword = req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

      if (!rawEmail || !resetToken) {
        return res.status(400).json({ success: false, error: "Taarifa za uthibitisho hazijakamilika." });
      }
      const resetPwdCheck = validateStrongPassword(newPassword, "sw");
      if (!resetPwdCheck.valid) {
        return res.status(400).json({
          success: false,
          error: resetPwdCheck.error,
          code: "WEAK_PASSWORD",
        });
      }
      if (confirmPassword !== undefined && newPassword !== confirmPassword) {
        return res.status(400).json({
          success: false,
          error: "Maneno ya siri hayalingani. Tafadhali hakiki tena.",
        });
      }

      const record = passwordResetStore.get(rawEmail);
      if (
        !record ||
        !record.verifiedTokenHash ||
        !record.verifiedExpiresAt ||
        Date.now() > record.verifiedExpiresAt
      ) {
        passwordResetStore.delete(rawEmail);
        return res.status(400).json({
          success: false,
          error: "Muda wa kubadilisha neno la siri umeisha. Tafadhali omba OTP mpya.",
        });
      }

      const candidateTokenHash = hmacOtpDigest(`${rawEmail}:token:${resetToken}`);
      if (!safeEqualHex(record.verifiedTokenHash, candidateTokenHash)) {
        return res.status(401).json({
          success: false,
          error: "Token ya uthibitisho si sahihi. Tafadhali anza upya.",
        });
      }

      const hashedNewPassword = hashPassword(newPassword);
      const updatedAccounts: Array<{ tenantId: string; username: string; businessName: string; businessType: string }> = [];

      // Group matched accounts by tenantId + businessType so each tenant partition file is updated atomically once
      const byPartition = new Map<string, PasswordResetMatch[]>();
      for (const m of record.matches) {
        const key = `${validateTenantId(m.tenantId, DEFAULT_TENANT_ID)}:${validateBusinessType(m.businessType, "RETAIL")}`;
        const list = byPartition.get(key) || [];
        list.push(m);
        byPartition.set(key, list);
      }

      for (const [partKey, partitionMatches] of byPartition.entries()) {
        const safeTenant = validateTenantId(partitionMatches[0].tenantId, DEFAULT_TENANT_ID);
        const safeBType = validateBusinessType(partitionMatches[0].businessType, "RETAIL");
        const store = await loadCachedPartitionStore(safeBType, safeTenant);
        if (!store || !Array.isArray(store.users)) continue;

        let changed = false;
        for (const m of partitionMatches) {
          const targetUser = store.users.find(
            (u: any) =>
              (m.userId && String(u?.id || "") === m.userId) ||
              String(u?.username || "").toLowerCase().trim() === m.username.toLowerCase().trim()
          );
          if (targetUser && String(targetUser.role || "").toUpperCase() === "ADMIN" && String(targetUser.username || "").toLowerCase() !== "vendor") {
            targetUser.password = hashedNewPassword;
            targetUser.requiresPasswordChange = false;
            if (!targetUser.email) {
              targetUser.email = rawEmail;
            }
            changed = true;
            updatedAccounts.push({
              tenantId: safeTenant,
              username: String(targetUser.username || m.username),
              businessName: m.businessName,
              businessType: safeBType,
            });
          }
        }

        if (changed) {
          await writePartitionFileAtomic(safeBType, safeTenant, store);
          storeCache.invalidate(`store:${safeTenant}:${safeBType}`);
          broadcastUpdate({ type: "store_updated", tenantId: safeTenant, businessType: safeBType });

          // Sync hashed password to MySQL strictly for this tenant (parameterized query)
          try {
            if (isMySQLConnected()) {
              await saveStoreSnapshotToMySQL(store, safeBType, safeTenant);
            }
            const pool = await getMySQLPool();
            const mysqlTenant = normalizeTenantId(safeTenant);
            if (pool) {
              for (const m of partitionMatches) {
                await pool.query(
                  `UPDATE nexus_users SET password = ?, requires_password_change = 0 WHERE tenant_id = ? AND business_type = ? AND (id = ? OR LOWER(username) = LOWER(?))`,
                  [hashedNewPassword, mysqlTenant, safeBType, m.userId, m.username]
                );
              }
            }
          } catch (dbErr: any) {
            console.warn("[Reset Password] MySQL sync warning:", dbErr?.message);
          }
        }
      }

      // Immediately consume/delete reset record so it can never be replayed
      passwordResetStore.delete(rawEmail);

      if (updatedAccounts.length === 0) {
        return res.status(404).json({
          success: false,
          error: "Akaunti ya mmiliki wa biashara haikupatikana wakati wa kuhifadhi neno la siri.",
        });
      }

      return res.json({
        success: true,
        updatedAccounts,
        message: "Neno lako la siri limebadilishwa kikamilifu! Sasa unaweza kuingia kwa kutumia neno la siri jipya.",
      });
    } catch (e: any) {
      console.error("[Reset Password] Error:", e?.message || e);
      return res.status(500).json({
        success: false,
        error: "Imeshindikana kubadilisha neno la siri. Tafadhali jaribu tena.",
      });
    }
  });

  // Multi-Tenant Cross-Partition Login Endpoint (isolates tenants & supports tenant disambiguation when usernames collide)
  app.post("/api/auth/login", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const { username, password, preferredBusinessType, chosenTenantId, chosenBusinessType } = req.body || {};
      const cleanUsername = String(username || "").toLowerCase().trim();
      const cleanPassword = String(password || "").trim();
      const preferredBType = preferredBusinessType ? validateBusinessType(preferredBusinessType, "RETAIL") : null;
      const requestedBType = chosenBusinessType ? validateBusinessType(chosenBusinessType, "RETAIL") : null;
      const requestedTenant = chosenTenantId ? validateTenantId(chosenTenantId, "") : null;

      if (!cleanUsername || !cleanPassword) {
        return res.status(400).json({ success: false, error: "Username and password are required" });
      }

      const allPartitions = await listAllTenantPartitions();
      allPartitions.sort((a, b) => {
        if (requestedTenant) {
          const aMatch = a.tenantId === requestedTenant ? 0 : 1;
          const bMatch = b.tenantId === requestedTenant ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        const priorityBType = requestedBType || preferredBType;
        if (priorityBType) {
          const aBMatch = a.businessType === priorityBType ? 0 : 1;
          const bBMatch = b.businessType === priorityBType ? 0 : 1;
          if (aBMatch !== bBMatch) return aBMatch - bBMatch;
        }
        const aDefault = a.tenantId === DEFAULT_TENANT_ID ? 1 : 0;
        const bDefault = b.tenantId === DEFAULT_TENANT_ID ? 1 : 0;
        return aDefault - bDefault;
      });

      interface LoginCandidate {
        tenantId: string;
        businessType: string;
        businessName: string;
        ownerName: string;
        username: string;
        safeUser: any;
        branches?: any[];
        activeBranchId?: string;
        storeAddress?: string;
      }

      const ALL_SYSTEM_B_TYPES = ['RETAIL', 'CAR_WASH', 'RESTAURANT', 'PHARMACY', 'STATIONERY', 'MICROFINANCE'];
      let checkedAnyPartition = false;
      const matches: LoginCandidate[] = [];
      const seenTenants = new Set<string>();

      for (const part of allPartitions) {
        if (requestedTenant && part.tenantId !== requestedTenant) continue;
        try {
          const store = await loadCachedPartitionStore(part.businessType, part.tenantId);
          const usersList: any[] = Array.isArray(store?.users) ? store.users : [];
          if (usersList.length > 0) checkedAnyPartition = true;
          const found = usersList.find((u: any) => String(u?.username || "").toLowerCase().trim() === cleanUsername);
          if (found && found.active !== false) {
            const isValid =
              verifyPassword(found.password, String(password || "")) ||
              (!found.password && cleanPassword === "1234");
            if (isValid) {
              const isVendorAccount = String(found.role || "").toUpperCase() === "VENDOR" || cleanUsername === "vendor";
              const resolvedTenantId = isVendorAccount ? DEFAULT_TENANT_ID : part.tenantId;
              const isMasterAdminAccount =
                !isVendorAccount &&
                String(found.role || "").toUpperCase() === "ADMIN" &&
                cleanUsername === "admin" &&
                !found.businessName &&
                !found.userSubscription &&
                resolvedTenantId === DEFAULT_TENANT_ID;

              const effectiveAllowed = isMasterAdminAccount
                ? ALL_SYSTEM_B_TYPES
                : (Array.isArray(found.allowedBusinessTypes) && found.allowedBusinessTypes.length > 0
                    ? found.allowedBusinessTypes
                    : [part.businessType]);
              const effectiveBType =
                effectiveAllowed.length === 1
                  ? validateBusinessType(effectiveAllowed[0], part.businessType as any)
                  : (requestedBType && effectiveAllowed.includes(requestedBType)
                      ? requestedBType
                      : (preferredBType && effectiveAllowed.includes(preferredBType) ? preferredBType : part.businessType));

              const dedupeKey = isVendorAccount ? "VENDOR_SINGLETON" : resolvedTenantId;
              if (seenTenants.has(dedupeKey)) continue;
              seenTenants.add(dedupeKey);

              const safeUser = {
                ...found,
                tenantId: resolvedTenantId,
                allowedBusinessTypes: effectiveAllowed,
              };
              const bizName = isMasterAdminAccount
                ? 'Master Admin (All Business Types)'
                : String(
                    found.businessName ||
                    found.userSubscription?.businessName ||
                    store?.settings?.storeName ||
                    `Biashara (${effectiveBType})`
                  );
              const filteredBranches = Array.isArray(store?.settings?.branches)
                ? store.settings.branches
                    .filter((b: any) => {
                      if (!b || typeof b !== "object" || !b.id) return false;
                      const bt = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
                      if (bt && bt !== resolvedTenantId) return false;
                      return true;
                    })
                    .map((b: any) => ({ ...b, tenantId: resolvedTenantId }))
                : [];
              const candidateBranches =
                filteredBranches.length > 0
                  ? filteredBranches
                  : createDefaultTenantBranches({
                      tenantId: resolvedTenantId,
                      storeName: found.businessName || store?.settings?.storeName,
                      phone: store?.settings?.storePhone || found.phone,
                      email: store?.settings?.storeEmail || found.email,
                      address: store?.settings?.storeAddress || found.address,
                      managerName: found.name || found.username,
                    });
              matches.push({
                tenantId: resolvedTenantId,
                businessType: effectiveBType,
                businessName: bizName,
                ownerName: String(found.name || found.username || "Owner"),
                username: String(found.username || cleanUsername),
                safeUser,
                branches: candidateBranches,
                activeBranchId: String(
                  candidateBranches.some((b: any) => b.id === store?.settings?.activeBranchId)
                    ? store?.settings?.activeBranchId
                    : candidateBranches[0].id
                ),
                storeAddress: String(store?.settings?.storeAddress || found.address || ""),
              });
            }
          }
        } catch {}
      }

      if (matches.length === 0) {
        if (checkedAnyPartition) {
          res.setHeader("X-Auth-Checked", "1");
        }
        return res.status(401).json({ success: false, error: "Invalid username or password" });
      }

      // Deduplicate leaked "default" ghost copies when a matching real ten_* business exists
      let effectiveMatches = matches;
      const realTenantMatches = matches.filter((m) => m.tenantId !== DEFAULT_TENANT_ID);
      if (realTenantMatches.length > 0 && matches.some((m) => m.tenantId === DEFAULT_TENANT_ID)) {
        let foundLeakedDefaultGhost = false;
        effectiveMatches = matches.filter((m) => {
          if (m.tenantId !== DEFAULT_TENANT_ID) return true;
          const roleUpper = String(m.safeUser?.role || "").toUpperCase();
          const uname = String(m.username || "").toLowerCase().trim();
          if (roleUpper === "VENDOR" || uname === "vendor") return true;
          const isMasterAdmin =
            roleUpper === "ADMIN" &&
            uname === "admin" &&
            !m.safeUser?.businessName &&
            !m.safeUser?.userSubscription;
          if (isMasterAdmin) return true;

          const isGhostOfRealTenant = realTenantMatches.some((rt) => {
            const sameUserId = Boolean(m.safeUser?.id && rt.safeUser?.id && String(m.safeUser.id) === String(rt.safeUser.id));
            const sameBizAndOwner =
              m.businessName.trim().toLowerCase() === rt.businessName.trim().toLowerCase() &&
              m.ownerName.trim().toLowerCase() === rt.ownerName.trim().toLowerCase();
            return sameUserId || sameBizAndOwner;
          });
          if (isGhostOfRealTenant) {
            foundLeakedDefaultGhost = true;
            return false;
          }
          return true;
        });
        if (foundLeakedDefaultGhost) {
          void cleanupLeakedTenantUsersFromDefault().catch(() => {});
        }
      }

      if (effectiveMatches.length > 1 && !requestedTenant) {
        return res.json({
          success: false,
          requireTenantSelection: true,
          tenantMatches: effectiveMatches.map((m) => ({
            tenantId: m.tenantId,
            businessType: m.businessType,
            businessName: m.businessName,
            ownerName: m.ownerName,
            username: m.username,
          })),
        });
      }

      const chosen = effectiveMatches[0];
      const token = issueSessionToken(chosen.safeUser, chosen.tenantId);
      setSessionCookie(req, res, token);
      return res.json({
        success: true,
        user: chosen.safeUser,
        businessType: chosen.businessType,
        tenantId: chosen.tenantId,
        token,
        ...(Array.isArray(chosen.branches) && chosen.branches.length > 0 ? { branches: chosen.branches } : {}),
        ...(chosen.activeBranchId ? { activeBranchId: chosen.activeBranchId } : {}),
        ...(chosen.storeAddress ? { storeAddress: chosen.storeAddress } : {}),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e.message || "Login failed" });
    }
  });

  // ===========================================================================
  // Cryptographic Firebase Google ID Token Verification (RS256 via Google X.509)
  // ===========================================================================
  let cachedFirebaseProjectId: string | null = null;
  function getFirebaseProjectId(): string {
    if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
    const fromEnv = String(process.env.FIREBASE_PROJECT_ID || "").trim();
    if (fromEnv) {
      cachedFirebaseProjectId = fromEnv;
      return fromEnv;
    }
    try {
      const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
      if (fs.existsSync(cfgPath)) {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (typeof parsed?.projectId === "string" && parsed.projectId.trim()) {
          const pid = parsed.projectId.trim();
          cachedFirebaseProjectId = pid;
          return pid;
        }
      }
    } catch {
      // Fallback empty
    }
    return "";
  }

  let firebaseCertsCache: { certs: Record<string, string>; expiresAt: number } = {
    certs: {},
    expiresAt: 0,
  };

  async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
    const now = Date.now();
    if (!forceRefresh && firebaseCertsCache.expiresAt > now && Object.keys(firebaseCertsCache.certs).length > 0) {
      return firebaseCertsCache.certs;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(
        "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
        { signal: controller.signal }
      );
      if (!res.ok) {
        throw new Error(`Failed to fetch Google public keys (${res.status})`);
      }
      const certs = (await res.json()) as Record<string, string>;
      const cacheControl = res.headers.get("cache-control") || "";
      const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
      const maxAgeSec = maxAgeMatch ? Math.min(21600, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
      firebaseCertsCache = {
        certs: certs && typeof certs === "object" ? certs : {},
        expiresAt: Date.now() + maxAgeSec * 1000,
      };
      return firebaseCertsCache.certs;
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyFirebaseGoogleIdToken(idToken: string): Promise<{
    uid: string;
    email: string;
    name: string;
    picture?: string;
  }> {
    const raw = String(idToken || "").trim();
    if (!raw || raw.length > 8192) {
      throw new Error("Invalid Google authentication token.");
    }
    const parts = raw.split(".");
    if (parts.length !== 3) {
      throw new Error("Malformed Google authentication token.");
    }
    const [headerB64, payloadB64, sigB64] = parts;

    let header: any;
    let payload: any;
    try {
      header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf8"));
      payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    } catch {
      throw new Error("Unable to decode Google authentication token.");
    }

    if (header?.alg !== "RS256" || typeof header?.kid !== "string" || !header.kid.trim()) {
      throw new Error("Unsupported Google token signature algorithm.");
    }

    const projectId = getFirebaseProjectId();
    if (!projectId) {
      throw new Error("Firebase project ID is not configured on the server.");
    }

    let certs = await getFirebasePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await getFirebasePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem || typeof certPem !== "string") {
      throw new Error("Google signing certificate not found.");
    }

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureBuf = Buffer.from(sigB64, "base64url");
    const validSig = verifier.verify(certPem, signatureBuf);
    if (!validSig) {
      throw new Error("Google token signature verification failed.");
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expectedIssuer = `https://securetoken.google.com/${projectId}`;
    if (payload?.aud !== projectId || payload?.iss !== expectedIssuer) {
      throw new Error("Google token project audience mismatch.");
    }
    if (typeof payload?.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) {
      throw new Error("Invalid Google token subject.");
    }
    if (typeof payload?.exp !== "number" || payload.exp <= nowSec) {
      throw new Error("Google sign-in token expired. Please try again.");
    }
    if (typeof payload?.iat !== "number" || payload.iat > nowSec + 300) {
      throw new Error("Google token issued-at time is invalid.");
    }
    if (typeof payload?.auth_time === "number" && payload.auth_time > nowSec + 300) {
      throw new Error("Google token auth time is invalid.");
    }
    if (payload?.firebase?.sign_in_provider !== "google.com") {
      throw new Error("Only Google sign-in provider tokens are accepted.");
    }

    const verifiedEmail = String(payload?.email || "").toLowerCase().trim();
    if (!verifiedEmail || payload?.email_verified !== true || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(verifiedEmail)) {
      throw new Error("Google account email must be verified.");
    }

    return {
      uid: payload.sub.trim(),
      email: verifiedEmail,
      name: String(payload?.name || verifiedEmail.split("@")[0] || "Business Owner").trim(),
      picture: typeof payload?.picture === "string" ? payload.picture : undefined,
    };
  }

  // Business Owner Google Sign-In Endpoint (verifies Google/Firebase ID token cryptographically, matches registered business owner email)
  app.post("/api/auth/google-login", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      const { idToken, preferredBusinessType, chosenTenantId, chosenBusinessType } = req.body || {};
      if (typeof idToken !== "string" || !idToken.trim()) {
        return res.status(400).json({ success: false, error: "Google ID token is required." });
      }

      let verified: { uid: string; email: string; name: string; picture?: string };
      try {
        verified = await verifyFirebaseGoogleIdToken(idToken);
      } catch (verifyErr: any) {
        return res.status(401).json({
          success: false,
          code: "INVALID_GOOGLE_TOKEN",
          error: verifyErr?.message || "Uthibitisho wa akaunti ya Google umeshindikana. Jaribu tena.",
        });
      }

      const preferredBType = preferredBusinessType ? validateBusinessType(preferredBusinessType, "RETAIL") : null;
      const requestedBType = chosenBusinessType ? validateBusinessType(chosenBusinessType, "RETAIL") : null;
      const requestedTenant = chosenTenantId ? validateTenantId(chosenTenantId, "") : null;

      const allPartitions = await listAllTenantPartitions();
      allPartitions.sort((a, b) => {
        if (requestedTenant) {
          const aMatch = a.tenantId === requestedTenant ? 0 : 1;
          const bMatch = b.tenantId === requestedTenant ? 0 : 1;
          if (aMatch !== bMatch) return aMatch - bMatch;
        }
        const priorityBType = requestedBType || preferredBType;
        if (priorityBType) {
          const aBMatch = a.businessType === priorityBType ? 0 : 1;
          const bBMatch = b.businessType === priorityBType ? 0 : 1;
          if (aBMatch !== bBMatch) return aBMatch - bBMatch;
        }
        const aDefault = a.tenantId === DEFAULT_TENANT_ID ? 1 : 0;
        const bDefault = b.tenantId === DEFAULT_TENANT_ID ? 1 : 0;
        return aDefault - bDefault;
      });

      interface GoogleLoginCandidate {
        tenantId: string;
        businessType: string;
        businessName: string;
        ownerName: string;
        username: string;
        safeUser: any;
        branches?: any[];
        activeBranchId?: string;
        storeAddress?: string;
      }

      const matches: GoogleLoginCandidate[] = [];
      const seenTenants = new Set<string>();

      for (const part of allPartitions) {
        if (requestedTenant && part.tenantId !== requestedTenant) continue;
        try {
          const store = await loadCachedPartitionStore(part.businessType, part.tenantId);
          if (!store || typeof store !== "object") continue;
          const usersList: any[] = Array.isArray(store.users) ? store.users : [];
          const storeSettings = store.settings && typeof store.settings === "object" ? store.settings : {};
          const storeEmail = String(storeSettings.storeEmail || "").toLowerCase().trim();

          for (const u of usersList) {
            if (!u || typeof u !== "object") continue;
            const uname = String(u.username || "").toLowerCase().trim();
            const role = String(u.role || "").toUpperCase();
            // Strictly Business Owner (ADMIN) accounts only; never allow VENDOR or unconfigured default Master Admin
            if (role !== "ADMIN" || uname === "vendor" || u.active === false) continue;

            const isUnconfiguredTemplate =
              String(u.id) === "1" &&
              uname === "admin" &&
              !u.businessName &&
              !u.userSubscription &&
              part.tenantId === DEFAULT_TENANT_ID;
            if (isUnconfiguredTemplate) continue;

            const directEmail = String(u.email || "").toLowerCase().trim();
            const subEmail = String(u.userSubscription?.customerEmail || "").toLowerCase().trim();
            const emailMatches =
              directEmail === verified.email ||
              subEmail === verified.email ||
              (!directEmail && !subEmail && storeEmail === verified.email);

            if (!emailMatches) continue;

            const resolvedTenantId = part.tenantId;
            if (seenTenants.has(resolvedTenantId)) continue;
            seenTenants.add(resolvedTenantId);

            const effectiveAllowed =
              Array.isArray(u.allowedBusinessTypes) && u.allowedBusinessTypes.length > 0
                ? u.allowedBusinessTypes
                : [part.businessType];
            const effectiveBType =
              effectiveAllowed.length === 1
                ? validateBusinessType(effectiveAllowed[0], part.businessType as any)
                : requestedBType && effectiveAllowed.includes(requestedBType)
                  ? requestedBType
                  : preferredBType && effectiveAllowed.includes(preferredBType)
                    ? preferredBType
                    : part.businessType;

            const { password: _omittedPwd, ...userWithoutPwd } = u;
            const safeUser = {
              ...userWithoutPwd,
              tenantId: resolvedTenantId,
              allowedBusinessTypes: effectiveAllowed,
            };
            const bizName = String(
              u.businessName ||
                u.userSubscription?.businessName ||
                storeSettings.storeName ||
                `Biashara (${effectiveBType})`
            );

            const filteredGoogleBranches = Array.isArray(storeSettings.branches)
              ? storeSettings.branches
                  .filter((b: any) => {
                    if (!b || typeof b !== "object" || !b.id) return false;
                    const bt = typeof b.tenantId === "string" ? b.tenantId.trim() : "";
                    if (bt && bt !== resolvedTenantId) return false;
                    return true;
                  })
                  .map((b: any) => ({ ...b, tenantId: resolvedTenantId }))
              : [];
            const candidateBranches =
              filteredGoogleBranches.length > 0
                ? filteredGoogleBranches
                : createDefaultTenantBranches({
                    tenantId: resolvedTenantId,
                    storeName: u.businessName || storeSettings.storeName,
                    phone: storeSettings.storePhone || u.phone,
                    email: storeSettings.storeEmail || u.email,
                    address: storeSettings.storeAddress || u.address,
                    managerName: u.name || u.username,
                  });

            matches.push({
              tenantId: resolvedTenantId,
              businessType: effectiveBType,
              businessName: bizName,
              ownerName: String(u.name || u.username || "Owner"),
              username: String(u.username || ""),
              safeUser,
              branches: candidateBranches,
              activeBranchId: String(
                candidateBranches.some((b: any) => b.id === storeSettings.activeBranchId)
                  ? storeSettings.activeBranchId
                  : candidateBranches[0].id
              ),
              storeAddress: String(storeSettings.storeAddress || u.address || ""),
            });
          }
        } catch {
          // Ignore unreadable partitions
        }
      }

      if (matches.length === 0) {
        return res.status(404).json({
          success: false,
          code: "NO_BUSINESS_FOR_GOOGLE_EMAIL",
          email: verified.email,
          name: verified.name,
          error: `Hakuna akaunti ya mmiliki wa biashara iliyosajiliwa na email "${verified.email}". Hakikisha umetumia Gmail uliyojisajilia au sajili biashara mpya kwanza.`,
        });
      }

      // Deduplicate leaked "default" ghost copies when a real ten_* business exists
      let effectiveMatches = matches;
      const realTenantMatches = matches.filter((m) => m.tenantId !== DEFAULT_TENANT_ID);
      if (realTenantMatches.length > 0 && matches.some((m) => m.tenantId === DEFAULT_TENANT_ID)) {
        effectiveMatches = matches.filter((m) => {
          if (m.tenantId !== DEFAULT_TENANT_ID) return true;
          const isGhostOfRealTenant = realTenantMatches.some((rt) => {
            const sameUserId = Boolean(m.safeUser?.id && rt.safeUser?.id && String(m.safeUser.id) === String(rt.safeUser.id));
            const sameBizAndOwner =
              m.businessName.trim().toLowerCase() === rt.businessName.trim().toLowerCase() &&
              m.ownerName.trim().toLowerCase() === rt.ownerName.trim().toLowerCase();
            return sameUserId || sameBizAndOwner;
          });
          return !isGhostOfRealTenant;
        });
      }

      if (effectiveMatches.length > 1 && !requestedTenant) {
        return res.json({
          success: false,
          requireTenantSelection: true,
          tenantMatches: effectiveMatches.map((m) => ({
            tenantId: m.tenantId,
            businessType: m.businessType,
            businessName: m.businessName,
            ownerName: m.ownerName,
            username: m.username,
          })),
        });
      }

      const chosen = effectiveMatches[0];
      const token = issueSessionToken(chosen.safeUser, chosen.tenantId);
      setSessionCookie(req, res, token);
      return res.json({
        success: true,
        user: chosen.safeUser,
        businessType: chosen.businessType,
        tenantId: chosen.tenantId,
        token,
        ...(Array.isArray(chosen.branches) && chosen.branches.length > 0 ? { branches: chosen.branches } : {}),
        ...(chosen.activeBranchId ? { activeBranchId: chosen.activeBranchId } : {}),
        ...(chosen.storeAddress ? { storeAddress: chosen.storeAddress } : {}),
      });
    } catch (e: any) {
      res.status(500).json({ success: false, error: e?.message || "Google login failed." });
    }
  });

  // Restore active authenticated session after page refresh (reads verified HttpOnly session cookie or Bearer token)
  app.get("/api/auth/session", async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const authUser: AuthTokenPayload | null = (req as any).authUser || null;
    if (!authUser) {
      return res.json({ authenticated: false });
    }

    try {
      const ALL_SYSTEM_B_TYPES = ['RETAIL', 'CAR_WASH', 'RESTAURANT', 'PHARMACY', 'STATIONERY', 'MICROFINANCE'];
      const targetTenant = validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID);
      const preferredBType = Array.isArray(authUser.allowedBusinessTypes) && authUser.allowedBusinessTypes.length > 0
        ? validateBusinessType(authUser.allowedBusinessTypes[0], "RETAIL")
        : "RETAIL";

      const allPartitions = await listAllTenantPartitions();
      const candidatePartitions = allPartitions
        .filter((p) => p.tenantId === targetTenant)
        .sort((a, b) => (a.businessType === preferredBType ? -1 : b.businessType === preferredBType ? 1 : 0));

      let foundUser: any = null;
      let resolvedBType = preferredBType;

      for (const part of candidatePartitions) {
        try {
          const store = await loadCachedPartitionStore(part.businessType, part.tenantId);
          const usersList: any[] = Array.isArray(store?.users) ? store.users : [];
          const match = usersList.find((u: any) =>
            (authUser.userId && String(u?.id || "") === authUser.userId) ||
            (authUser.username && String(u?.username || "").toLowerCase().trim() === authUser.username)
          );
          if (match) {
            if (match.active === false) {
              clearSessionCookie(req, res);
              return res.json({ authenticated: false });
            }
            foundUser = match;
            resolvedBType = validateBusinessType(part.businessType, "RETAIL");
            break;
          }
        } catch {
          // try next partition
        }
      }

      if (!foundUser) {
        // Fallback if user was created before partition cache updated (still verified by HMAC cookie)
        const freshToken = issueSessionToken(
          { id: authUser.userId, username: authUser.username, role: authUser.role, allowedBusinessTypes: authUser.allowedBusinessTypes },
          targetTenant
        );
        setSessionCookie(req, res, freshToken);
        return res.json({
          authenticated: true,
          token: freshToken,
          tenantId: targetTenant,
          businessType: resolvedBType,
          user: null,
        });
      }

      const isVendorAccount = String(foundUser.role || "").toUpperCase() === "VENDOR" || authUser.username === "vendor";
      const isMasterAdminAccount =
        !isVendorAccount &&
        String(foundUser.role || "").toUpperCase() === "ADMIN" &&
        authUser.username === "admin" &&
        !foundUser.businessName &&
        !foundUser.userSubscription &&
        targetTenant === DEFAULT_TENANT_ID;

      const effectiveAllowed = isMasterAdminAccount
        ? ALL_SYSTEM_B_TYPES
        : (Array.isArray(foundUser.allowedBusinessTypes) && foundUser.allowedBusinessTypes.length > 0
            ? foundUser.allowedBusinessTypes
            : [resolvedBType]);

      const { password: _omittedPassword, ...userWithoutPassword } = foundUser;
      const safeUser = {
        ...userWithoutPassword,
        tenantId: targetTenant,
        allowedBusinessTypes: effectiveAllowed,
      };

      const freshToken = issueSessionToken(safeUser, targetTenant);
      setSessionCookie(req, res, freshToken);
      return res.json({
        authenticated: true,
        token: freshToken,
        tenantId: targetTenant,
        businessType: resolvedBType,
        user: safeUser,
      });
    } catch {
      return res.json({ authenticated: false });
    }
  });

  // Explicit logout clears HttpOnly session cookie
  app.post("/api/auth/logout", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  // Server-Sent Events (SSE) endpoint for active clients tracking changes
  app.get("/api/updates", (req, res) => {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");

    const authUser: AuthTokenPayload | null = (req as any).authUser || null;
    const entry: SseClientEntry = {
      res,
      tenantId: authUser ? validateTenantId(authUser.tenantId, DEFAULT_TENANT_ID) : null,
      isVendor: isVendorSession(authUser),
    };

    // Register this client
    clients.push(entry);

    // Keep-alive heartbeat every 20 seconds
    const heartbeat = setInterval(() => {
      try {
        res.write(`data: ${JSON.stringify({ type: "heartbeat" })}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 20000);

    req.on("close", () => {
      clearInterval(heartbeat);
      clients = clients.filter((c) => c !== entry);
    });
  });

  // Server-side Gemini Business Analytics Proxy route
  app.post("/api/analyze", async (req, res) => {
    try {
      const { sales, products, query } = req.body;
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "Gemini API key is not configured on the server." });
      }

      const ai = new GoogleGenAI({
        apiKey: apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      // Prepare a summary of data to send
      const salesSummary = (sales || []).slice(0, 50).map((s: any) => ({
        date: s.date ? s.date.split('T')[0] : '',
        total: s.totalAmount,
        items: s.items ? s.items.length : 0
      }));
      
      const lowStock = (products || []).filter((p: any) => p.stock < 10).map((p: any) => ({ name: p.name, stock: p.stock }));

      const prompt = `
        You are an AI Business Analyst for a retail POS system.
        Here is a snapshot of the recent data:
        
        Recent Sales (Last 50):
        ${JSON.stringify(salesSummary)}

        Low Stock Alerts:
        ${JSON.stringify(lowStock)}

        User Query: "${query || 'Provide a general business analysis.'}"

        Provide a concise, professional, and actionable insight or answer. 
        If asking for a report, summarize trends.
        Do not use markdown formatting extensively, keep it clean text.
      `;

      const aiPromise = ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("AI analysis timed out. Please try again.")), 25000)
      );

      const response = await Promise.race([aiPromise, timeoutPromise]);

      res.json({ text: response.text || "No insights generated." });
    } catch (error: any) {
      console.error("Gemini API Error on Server:", error);
      const statusCode = String(error?.message || "").includes("timed out") ? 504 : 500;
      res.status(statusCode).json({ error: error.message || "Failed to generate business insights from server" });
    }
  });

  // Endpoint to download localhost SSL certificate directly
  app.get("/api/ssl/cert", (req, res) => {
    const certPath = path.join(process.cwd(), "certs", "localhost.crt");
    if (fs.existsSync(certPath)) {
      res.setHeader("Content-Disposition", 'attachment; filename="localhost.crt"');
      res.setHeader("Content-Type", "application/x-x509-ca-cert");
      fs.createReadStream(certPath).pipe(res);
    } else {
      res.status(404).json({ error: "Certificate not found. Run: npm run generate-ssl" });
    }
  });

  // Endpoint to check SSL certificate status
  app.get("/api/ssl/status", (req, res) => {
    const certPath = path.join(process.cwd(), "certs", "localhost.crt");
    const keyPath = path.join(process.cwd(), "certs", "localhost.key");
    const exists = fs.existsSync(certPath) && fs.existsSync(keyPath);
    const interfaces = os.networkInterfaces();
    const serverIps: string[] = [];
    for (const devName of Object.keys(interfaces)) {
      const iface = interfaces[devName];
      if (iface) {
        for (const alias of iface) {
          if (alias.family === "IPv4" && !alias.internal) {
            serverIps.push(alias.address);
          }
        }
      }
    }

    const isCloudRun = Boolean(process.env.K_SERVICE);
    const httpsPort = Number(process.env.HTTPS_PORT) || 3443;
    const isHttpsActive = (process.env.USE_HTTPS === "true" || process.env.HTTPS === "true" || process.argv.includes("--https")) && !isCloudRun;

    res.json({
      configured: exists,
      certPath: exists ? certPath : null,
      isCloudRun,
      httpPort: 3000,
      httpsPort,
      isHttpsActive,
      serverIps,
      localhostHttpUrl: `http://localhost:3000`,
      localhostHttpsUrl: `https://localhost:${isHttpsActive ? 3000 : httpsPort}`,
      networkHttpUrls: serverIps.map(ip => `http://${ip}:3000`),
      networkHttpsUrls: serverIps.map(ip => `https://${ip}:${isHttpsActive ? 3000 : httpsPort}`),
      instructions: "To use POS on phones/tablets over LAN, open the HTTP URL (e.g. http://<IP>:3000) on your browser."
    });
  });

  // Silent client runtime error beacon (rate-limited, server-side diagnostics only)
  const clientErrorTimestamps: number[] = [];
  app.post("/api/client-error", (req, res) => {
    try {
      const now = Date.now();
      while (clientErrorTimestamps.length > 0 && now - clientErrorTimestamps[0] > 60_000) {
        clientErrorTimestamps.shift();
      }
      if (clientErrorTimestamps.length >= 30) {
        return res.status(204).end();
      }
      clientErrorTimestamps.push(now);

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const entry = {
        at: new Date().toISOString(),
        type: String(body.type || "error").slice(0, 40),
        message: String(body.message || "Unknown client error").slice(0, 500),
        stack: String(body.stack || "").slice(0, 1500),
        url: String(body.url || "").slice(0, 300),
        ua: String(req.headers["user-agent"] || "").slice(0, 220),
      };
      console.error("[ClientError]", entry.type, entry.message, "|", entry.url);
      try {
        const logFile = "/tmp/nexus_client_errors.json";
        let existing: any[] = [];
        if (fs.existsSync(logFile)) {
          const parsed = JSON.parse(fs.readFileSync(logFile, "utf8"));
          if (Array.isArray(parsed)) existing = parsed;
        }
        existing.push(entry);
        if (existing.length > 50) existing = existing.slice(-50);
        fs.writeFileSync(logFile, JSON.stringify(existing, null, 2));
      } catch {}
    } catch {}
    return res.status(204).end();
  });

  // Ensure unmapped /api/* routes and API middleware errors always return JSON (never HTML <!DOCTYPE>)
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found" });
  });

  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    if (req.path.startsWith("/api")) {
      console.error(`[API Error] ${req.method} ${req.originalUrl}:`, err?.message || err);
      return res.status(err?.status || 500).json({
        error: err?.message || "Internal server error",
      });
    }
    return next(err);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    // In dev/preview mode, serve a self-unregistering cleanup worker on /sw.js and /dev-sw.js
    // so any browser with a previously cached Service Worker immediately clears caches and stops intercepting dev assets.
    const devSwKillSwitch = [
      "self.addEventListener('install', function() { self.skipWaiting(); });",
      "self.addEventListener('activate', function(event) {",
      "  event.waitUntil((async function() {",
      "    try {",
      "      var keys = await caches.keys();",
      "      await Promise.all(keys.map(function(k) { return caches.delete(k); }));",
      "    } catch (e) {}",
      "    try { await self.registration.unregister(); } catch (e) {}",
      "    try {",
      "      var clientsList = await self.clients.matchAll({ type: 'window' });",
      "      clientsList.forEach(function(client) { client.navigate(client.url); });",
      "    } catch (e) {}",
      "  })());",
      "});",
    ].join("\n");

    app.get(["/sw.js", "/dev-sw.js"], (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
      res.send(devSwKillSwitch);
    });

    const disableHmr = process.env.DISABLE_HMR === "true" || Boolean(process.env.K_SERVICE);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : undefined,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");

    // Fast cache for hashed JavaScript and CSS bundles (immutable, cached locally by phones/browsers)
    app.use("/assets", express.static(path.join(distPath, "assets"), {
      maxAge: "1y",
      immutable: true,
      etag: true
    }));

    // Missing hashed assets must return 404 (never index.html) so dynamic module imports fail cleanly and recover
    app.use("/assets", (_req, res) => {
      res.status(404).type("text/plain").send("Asset not found");
    });

    // Static files with smart revalidation for index.html and service worker
    app.use(express.static(distPath, {
      maxAge: "1h",
      etag: true,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html") || filePath.endsWith("sw.js")) {
          // Never cache index.html or service worker permanently so new code updates apply immediately
          res.setHeader("Cache-Control", "no-cache, must-revalidate");
        }
      }
    }));

    // Serve VPS deployment templates referenced by Settings -> VPS Deployment Guide
    app.get("/deploy_vps.sh", (_req, res) => {
      const filePath = path.join(process.cwd(), "deploy_vps.sh");
      if (fs.existsSync(filePath)) return res.download(filePath, "deploy_vps.sh");
      return res.status(404).type("text/plain").send("Not found");
    });
    app.get("/nginx-pos.conf", (_req, res) => {
      const filePath = path.join(process.cwd(), "nginx-pos.conf");
      if (fs.existsSync(filePath)) return res.download(filePath, "nginx-pos.conf");
      return res.status(404).type("text/plain").send("Not found");
    });

    // Support Express v5 router syntax for catch-all (SPA HTML routes only, never missing JS/CSS/source files)
    app.get("*all", (req, res) => {
      if (/\.(js|mjs|cjs|css|map|json|png|jpg|jpeg|svg|ico|webp|woff2?|ttf)$/i.test(req.path)) {
        return res.status(404).type("text/plain").send("File not found");
      }
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  const certPath = path.join(process.cwd(), "certs", "localhost.crt");
  const keyPath = path.join(process.cwd(), "certs", "localhost.key");
  const hasCerts = fs.existsSync(certPath) && fs.existsSync(keyPath);

  // Check if HTTPS is explicitly requested or enabled
  const isCloudRun = Boolean(process.env.K_SERVICE);
  const useHttps = (process.env.USE_HTTPS === "true" || process.env.HTTPS === "true" || process.argv.includes("--https")) && !isCloudRun;
  const activeServers: Array<http.Server | https.Server> = [];

  function printServerUrls(protocol: string, port: number) {
    const interfaces = os.networkInterfaces();
    const ips: string[] = [];
    for (const devName of Object.keys(interfaces)) {
      const iface = interfaces[devName];
      if (iface) {
        for (const alias of iface) {
          if (alias.family === "IPv4" && !alias.internal) {
            ips.push(alias.address);
          }
        }
      }
    }

    console.log(`\n=============================================================`);
    console.log(`🚀 NEXUS POS SERVER IS RUNNING (${protocol.toUpperCase()})`);
    console.log(`=============================================================`);
    console.log(` > Localhost URL:      ${protocol}://localhost:${port}`);
    console.log(` > Local Loopback:     ${protocol}://127.0.0.1:${port}`);
    if (ips.length > 0) {
      console.log(`\n 📱 NETWORK / SIMU & DEVICES KWENYE WI-FI / LAN:`);
      ips.forEach((ip, idx) => {
        console.log(` > Server IP #${idx + 1}:        ${protocol}://${ip}:${port}`);
      });
    } else {
      console.log(` > Network URL:        ${protocol}://0.0.0.0:${port}`);
    }
    console.log(`=============================================================\n`);
  }

  if (useHttps && hasCerts) {
    // Dedicated HTTPS on PORT (3000) for localhost
    const credentials = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
    const httpsServer = https.createServer(credentials, app);
    activeServers.push(httpsServer);
    httpsServer.listen(PORT, "0.0.0.0", () => {
      printServerUrls("https", PORT);
    });

    // Also start a secondary plain HTTP server on port 3080 so devices on LAN without SSL can connect seamlessly!
    try {
      const HTTP_PORT = 3080;
      const secondaryHttpServer = http.createServer(app);
      activeServers.push(secondaryHttpServer);
      secondaryHttpServer.listen(HTTP_PORT, "0.0.0.0", () => {
        console.log(`[HTTP] Secondary Plain HTTP Listener (for LAN phones/tablets) running on:`);
        printServerUrls("http", HTTP_PORT);
      });
    } catch (e: any) {
      console.warn("[HTTP] Could not start secondary HTTP listener on port 3080:", e.message);
    }
  } else {
    // Standard HTTP on PORT (3000) - Required for Cloud Run dev proxy & Nginx reverse proxy
    const httpServer = http.createServer(app);
    activeServers.push(httpServer);
    httpServer.listen(PORT, "0.0.0.0", () => {
      if (isCloudRun) {
        console.log(`Server running on http://0.0.0.0:${PORT}`);
      } else {
        printServerUrls("http", PORT);
      }
    });

    // If running locally (outside Cloud Run, outside production reverse proxy) and certificates exist, also open HTTPS on port 3443
    if (!isCloudRun && hasCerts && process.env.NODE_ENV !== "production") {
      try {
        const HTTPS_PORT = Number(process.env.HTTPS_PORT) || 3443;
        const credentials = {
          key: fs.readFileSync(keyPath),
          cert: fs.readFileSync(certPath)
        };
        const httpsServer = https.createServer(credentials, app);
        activeServers.push(httpsServer);
        httpsServer.listen(HTTPS_PORT, "0.0.0.0", () => {
          console.log(`[HTTPS] Dual-mode Secure Localhost Server running on:`);
          console.log(` > https://localhost:${HTTPS_PORT}`);
        });
      } catch (sslErr: any) {
        console.warn("[HTTPS] Could not start secondary HTTPS listener on port 3443:", sslErr.message);
      }
    }

    // Automatically purge any previously leaked ten_* user copies from default partitions on startup
    setTimeout(() => {
      void cleanupLeakedTenantUsersFromDefault().catch(() => {});
    }, 2500).unref();
  }

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Server] Received ${signal}. Closing connections gracefully...`);

    for (const client of clients) {
      try {
        client.res.end();
      } catch {
        // Ignore SSE close errors
      }
    }
    clients = [];

    await Promise.all(
      activeServers.map(
        (srv) =>
          new Promise<void>((resolve) => {
            srv.close(() => resolve());
            setTimeout(resolve, 4000).unref();
          })
      )
    );

    await closeMySQLPool();
    process.exit(0);
  };

  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
}

startServer();
