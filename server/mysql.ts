import mysql from 'mysql2/promise';
import fs from 'fs';
import path from 'path';

export interface MySQLConfig {
  host: string;
  port: number;
  user: string;
  password?: string;
  database: string;
  ssl?: boolean;
}

export interface MySQLStatus {
  connected: boolean;
  driver: string;
  host: string;
  port: number;
  user: string;
  database: string;
  tableCount: number;
  recordCounts: {
    products: number;
    sales: number;
    customers: number;
    expenses: number;
    users: number;
    logs: number;
    images: number;
    complaints: number;
  };
  lastSync: string | null;
  message: string;
  error?: string;
}

const CONFIG_FILE = path.join(process.cwd(), 'mysql_config.json');

// Helper to format dates safely for MySQL DATE columns (YYYY-MM-DD or NULL)
function formatMySQLDate(val: any): string | null {
  if (!val) return null;
  const str = String(val).trim();
  if (!str || str === 'null' || str === 'undefined') return null;
  try {
    const d = new Date(str);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().split('T')[0];
  } catch {
    return null;
  }
}

// Helper to format timestamps safely for MySQL DATETIME columns (YYYY-MM-DD HH:mm:ss)
function formatMySQLDateTime(val: any): string {
  if (!val) return new Date().toISOString().slice(0, 19).replace('T', ' ');
  const str = String(val).trim();
  if (!str || str === 'null' || str === 'undefined') {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }
  try {
    const d = new Date(str);
    if (isNaN(d.getTime())) return new Date().toISOString().slice(0, 19).replace('T', ' ');
    return d.toISOString().slice(0, 19).replace('T', ' ');
  } catch {
    return new Date().toISOString().slice(0, 19).replace('T', ' ');
  }
}

function safeNumber(val: any, fallback = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return isNaN(n) ? fallback : n;
}

export const DEFAULT_MYSQL_TENANT_ID = 'default';

export function normalizeTenantId(raw?: unknown): string {
  if (raw === null || raw === undefined) return DEFAULT_MYSQL_TENANT_ID;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') return DEFAULT_MYSQL_TENANT_ID;
  return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed) ? trimmed : DEFAULT_MYSQL_TENANT_ID;
}

export function getSystemStoreKey(bType: string = 'RETAIL', tenantId: string = DEFAULT_MYSQL_TENANT_ID): string {
  const t = normalizeTenantId(tenantId);
  return t === DEFAULT_MYSQL_TENANT_ID ? `main_store_${bType}` : `main_store_${t}_${bType}`;
}

export function getSettingsConfigKey(bType: string = 'RETAIL', tenantId: string = DEFAULT_MYSQL_TENANT_ID): string {
  const t = normalizeTenantId(tenantId);
  return t === DEFAULT_MYSQL_TENANT_ID ? `config_${bType}` : `config_${t}_${bType}`;
}

function ensureMySQLEnvLoaded(envPath = path.join(process.cwd(), '.env')): void {
  try {
    if (!fs.existsSync(envPath)) return;
    const raw = fs.readFileSync(envPath, 'utf-8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const withoutExport = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
      const eqIndex = withoutExport.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = withoutExport.slice(0, eqIndex).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      let value = withoutExport.slice(eqIndex + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
        (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
      ) {
        value = value.slice(1, -1);
      } else {
        const hashIdx = value.indexOf(' #');
        if (hashIdx !== -1) value = value.slice(0, hashIdx).trim();
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch (err: any) {
    console.warn('[MySQL] Could not load .env file:', err?.message || err);
  }
}

// Default XAMPP / VPS Configuration (.env overrides blank default mysql_config.json)
function loadInitialConfig(): MySQLConfig {
  ensureMySQLEnvLoaded();

  const envHost = process.env.MYSQL_HOST?.trim();
  const envPort = process.env.MYSQL_PORT ? parseInt(process.env.MYSQL_PORT, 10) : NaN;
  const envUser = process.env.MYSQL_USER?.trim();
  const envPassword = process.env.MYSQL_PASSWORD;
  const envDatabase = process.env.MYSQL_DATABASE?.trim();

  const envSsl =
    process.env.MYSQL_SSL === 'true' ||
    process.env.MYSQL_SSL === '1';

  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const fileData = fs.readFileSync(CONFIG_FILE, 'utf-8');
      if (fileData.trim()) {
        const parsed = JSON.parse(fileData);
        const fileIsDefaultTemplate =
          (!parsed.password || parsed.password === '') &&
          (!parsed.user || parsed.user === 'root') &&
          Boolean(envPassword || (envUser && envUser !== 'root'));

        if (!fileIsDefaultTemplate) {
          return {
            host: parsed.host || envHost || '127.0.0.1',
            port: parseInt(parsed.port || process.env.MYSQL_PORT || '3306', 10),
            user: parsed.user || envUser || 'root',
            password: parsed.password !== undefined ? parsed.password : (envPassword || ''),
            database: parsed.database || envDatabase || 'nexus_pos',
            ssl: parsed.ssl !== undefined ? Boolean(parsed.ssl) : envSsl,
          };
        }
      }
    }
  } catch (e) {
    console.warn('[MySQL] Could not read mysql_config.json:', e);
  }

  return {
    host: envHost || '127.0.0.1',
    port: !isNaN(envPort) ? envPort : 3306,
    user: envUser || 'root',
    password: envPassword !== undefined ? envPassword : '',
    database: envDatabase || 'nexus_pos',
    ssl: envSsl,
  };
}

let currentConfig: MySQLConfig = loadInitialConfig();
let pool: mysql.Pool | null = null;
let lastSyncTimestamp: string | null = null;
let connectionError: string | null = null;
let isConnected = false;
let isInitializing = false;

export function isMySQLConnected(): boolean {
  return isConnected && pool !== null;
}

/**
 * Persists config to file
 */
function saveConfigToFile(config: MySQLConfig) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
  } catch (err) {
    console.error('[MySQL] Failed to save config to file:', err);
  }
}

/**
 * Creates or refreshes the MySQL connection pool
 */
export async function getMySQLPool(config?: MySQLConfig): Promise<mysql.Pool | null> {
  if (isInitializing) {
    return pool;
  }

  try {
    if (pool && isConnected && !config) {
      return pool;
    }

    isInitializing = true;
    currentConfig = config ? { ...config } : loadInitialConfig();

    // 1. First connect with a safe timeout without selecting a database to ensure database creation
    const sslOption = currentConfig.ssl ? { rejectUnauthorized: false } : undefined;
    try {
      const rootConnection = await mysql.createConnection({
        host: currentConfig.host,
        port: currentConfig.port,
        user: currentConfig.user,
        password: currentConfig.password,
        charset: 'utf8mb4',
        connectTimeout: 4000,
        ...(sslOption ? { ssl: sslOption } : {}),
      });

      await rootConnection.query(
        `CREATE DATABASE IF NOT EXISTS \`${currentConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`
      );
      await rootConnection.end();
    } catch (rootErr: any) {
      // Pre-database check may fail if restricted user only has privileges on target DB
    }

    // 2. Create connection pool connected to target database
    if (pool) {
      try {
        await pool.end();
      } catch {
        // Ignore cleanup error
      }
    }

    pool = mysql.createPool({
      host: currentConfig.host,
      port: currentConfig.port,
      user: currentConfig.user,
      password: currentConfig.password,
      database: currentConfig.database,
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: Math.max(10, Number(process.env.MYSQL_POOL_LIMIT) || 25),
      maxIdle: 10,
      idleTimeout: 60000,
      queueLimit: 200,
      connectTimeout: 5000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10000,
      multipleStatements: false,
      ...(sslOption ? { ssl: sslOption } : {}),
    });

    // 3. Test query
    await pool.query('SELECT 1');
    isConnected = true;
    connectionError = null;

    // 4. Initialize all tables with full schema and run auto-migrations
    try {
      await initMySQLTables(pool);
    } catch (e: any) {
      console.warn('[MySQL] Table init warning:', e.message);
    }

    console.log(`[MySQL] Successfully connected to '${currentConfig.database}' on ${currentConfig.host}:${currentConfig.port}`);
    isInitializing = false;
    return pool;
  } catch (err: any) {
    isConnected = false;
    connectionError = err.message || 'Failed to connect to MySQL Server';
    pool = null;
    isInitializing = false;
    return null;
  }
}

/**
 * Background auto-reconnect timer
 * Non-blocking check every 30s
 */
const reconnectTimer = setInterval(async () => {
  if (!isConnected && !isInitializing) {
    try {
      const p = await getMySQLPool();
      if (p) {
        const DB_FILE = path.join(process.cwd(), 'db.json');
        if (fs.existsSync(DB_FILE)) {
          const content = fs.readFileSync(DB_FILE, 'utf-8');
          if (content.trim()) {
            const data = JSON.parse(content);
            saveStoreToMySQL(data, data?.settings?.businessType || 'RETAIL').catch(() => {});
          }
        }
      }
    } catch {
      // Silent retry in background
    }
  }
}, 30000);
reconnectTimer.unref();

/**
 * Helper to ensure a specific column exists in a MySQL table
 */
async function ensureColumnExists(
  pool: mysql.Pool,
  table: string,
  column: string,
  definition: string
): Promise<void> {
  try {
    const [rows]: any = await pool.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    if (!rows || rows.length === 0) {
      console.log(`[MySQL Migration] Adding missing column '${column}' to table '${table}'...`);
      await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
    }
  } catch (err: any) {
    console.warn(`[MySQL Migration] Note on '${column}' in '${table}':`, err.message);
  }
}

/**
 * Safely creates a composite index if it does not already exist (zero impact on existing rows)
 */
async function ensureIndexExists(
  activePool: mysql.Pool,
  table: string,
  indexName: string,
  columnsSql: string
): Promise<void> {
  try {
    const [rows]: any = await activePool.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
      [table, indexName]
    );
    if (!rows || rows.length === 0) {
      await activePool.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (${columnsSql})`);
    }
  } catch (err: any) {
    // Ignore duplicate index errors on older MySQL versions
    if (!String(err?.message || '').toLowerCase().includes('duplicate')) {
      console.warn(`[MySQL Index] Note on ${table}.${indexName}:`, err.message);
    }
  }
}

/**
 * Executes chunked multi-row batch upserts (250 rows/batch) to eliminate N+1 sequential write loops.
 */
async function batchUpsert(
  conn: mysql.PoolConnection | mysql.Pool,
  sqlPrefix: string,
  sqlSuffix: string,
  rows: any[][],
  batchSize = 250
): Promise<void> {
  if (!rows || rows.length === 0) return;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    await conn.query(`${sqlPrefix} VALUES ? ${sqlSuffix}`, [chunk]);
  }
}

/**
 * Initializes MySQL tables if they don't exist and migrates schema
 */
export async function initMySQLTables(activePool: mysql.Pool): Promise<void> {
  try {
    // 1. Unified state snapshot table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_system_store\` (
        \`id\` VARCHAR(160) PRIMARY KEY,
        \`payload\` LONGTEXT NOT NULL,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await activePool.query(`ALTER TABLE \`nexus_system_store\` MODIFY COLUMN \`id\` VARCHAR(160) NOT NULL`).catch(() => {});

    // 2. Users table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_users\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`username\` VARCHAR(100) NOT NULL,
        \`name\` VARCHAR(255) NOT NULL,
        \`role\` VARCHAR(50) NOT NULL,
        \`pin\` VARCHAR(20) DEFAULT NULL,
        \`password\` VARCHAR(255) DEFAULT NULL,
        \`active\` TINYINT(1) DEFAULT 1,
        \`requires_password_change\` TINYINT(1) DEFAULT 0,
        \`permissions_json\` LONGTEXT,
        \`profile_image\` LONGTEXT,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_user_username\` (\`username\`),
        KEY \`idx_user_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 3. Categories table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_categories\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`name\` VARCHAR(255) NOT NULL,
        \`color\` VARCHAR(50) DEFAULT NULL,
        \`icon\` VARCHAR(50) DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_category_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 4. Units table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_units\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`name\` VARCHAR(100) NOT NULL,
        \`symbol\` VARCHAR(50) DEFAULT NULL,
        \`ratio\` DECIMAL(10,4) DEFAULT 1.0000,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_unit_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 5. Products table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_products\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`name\` VARCHAR(255) NOT NULL,
        \`barcode\` VARCHAR(100) DEFAULT NULL,
        \`sku\` VARCHAR(100) DEFAULT NULL,
        \`category_id\` VARCHAR(64) DEFAULT NULL,
        \`buy_price\` DECIMAL(15,2) DEFAULT 0.00,
        \`price\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`stock\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`open_balance\` DECIMAL(15,2) DEFAULT 0.00,
        \`min_stock\` DECIMAL(15,2) DEFAULT 5.00,
        \`max_stock\` DECIMAL(15,2) DEFAULT 100.00,
        \`unit\` VARCHAR(50) DEFAULT 'pcs',
        \`track_stock\` TINYINT(1) DEFAULT 1,
        \`is_available\` TINYINT(1) DEFAULT 1,
        \`allow_decimal\` TINYINT(1) DEFAULT 0,
        \`requires_prescription\` TINYINT(1) DEFAULT 0,
        \`expire_date\` DATE DEFAULT NULL,
        \`supplier\` VARCHAR(255) DEFAULT NULL,
        \`supplier_contact\` VARCHAR(100) DEFAULT NULL,
        \`image\` LONGTEXT DEFAULT NULL,
        \`description\` TEXT DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_prod_barcode\` (\`barcode\`),
        KEY \`idx_prod_sku\` (\`sku\`),
        KEY \`idx_prod_category\` (\`category_id\`),
        KEY \`idx_prod_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 6. Batches table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_batches\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`product_id\` VARCHAR(64) NOT NULL,
        \`batch_number\` VARCHAR(100) NOT NULL,
        \`quantity\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`expiry_date\` DATE DEFAULT NULL,
        \`manufacturing_date\` DATE DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_batch_product\` (\`product_id\`),
        KEY \`idx_batch_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 7. Customers table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_customers\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`name\` VARCHAR(255) NOT NULL,
        \`phone\` VARCHAR(50) DEFAULT NULL,
        \`email\` VARCHAR(150) DEFAULT NULL,
        \`address\` TEXT DEFAULT NULL,
        \`balance\` DECIMAL(15,2) DEFAULT 0.00,
        \`total_spent\` DECIMAL(15,2) DEFAULT 0.00,
        \`loyalty_points\` INT DEFAULT 0,
        \`tin_number\` VARCHAR(50) DEFAULT NULL,
        \`nida_number\` VARCHAR(50) DEFAULT NULL,
        \`customer_business_type\` VARCHAR(100) DEFAULT NULL,
        \`borrower_status\` VARCHAR(50) DEFAULT 'ACTIVE',
        \`gender\` VARCHAR(20) DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_cust_phone\` (\`phone\`),
        KEY \`idx_cust_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 8. Sales table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_sales\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`invoice_number\` VARCHAR(100) DEFAULT NULL,
        \`customer_id\` VARCHAR(64) DEFAULT NULL,
        \`customer_name\` VARCHAR(255) DEFAULT NULL,
        \`total_amount\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`amount_tendered\` DECIMAL(15,2) DEFAULT 0.00,
        \`change_amount\` DECIMAL(15,2) DEFAULT 0.00,
        \`refunded_amount\` DECIMAL(15,2) DEFAULT 0.00,
        \`credit_applied\` DECIMAL(15,2) DEFAULT 0.00,
        \`payment_method\` VARCHAR(50) DEFAULT 'CASH',
        \`payment_channel\` VARCHAR(50) DEFAULT NULL,
        \`status\` VARCHAR(50) DEFAULT 'COMPLETED',
        \`is_debt\` TINYINT(1) DEFAULT 0,
        \`is_loan\` TINYINT(1) DEFAULT 0,
        \`dining_option\` VARCHAR(50) DEFAULT NULL,
        \`table_number\` VARCHAR(50) DEFAULT NULL,
        \`cashier_name\` VARCHAR(255) DEFAULT NULL,
        \`date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`items_json\` LONGTEXT,
        \`debt_payments_json\` LONGTEXT,
        \`notes\` TEXT DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_sale_invoice\` (\`invoice_number\`),
        KEY \`idx_sale_date\` (\`date\`),
        KEY \`idx_sale_customer\` (\`customer_id\`),
        KEY \`idx_sale_cashier\` (\`cashier_name\`),
        KEY \`idx_sale_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 9. Normalized Sale Items table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_sale_items\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`sale_id\` VARCHAR(64) NOT NULL,
        \`product_id\` VARCHAR(64) NOT NULL,
        \`product_name\` VARCHAR(255) NOT NULL,
        \`quantity\` DECIMAL(15,2) NOT NULL DEFAULT 1.00,
        \`price_at_sale\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`discount\` DECIMAL(15,2) DEFAULT 0.00,
        \`total_line_price\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`sale_date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_item_sale\` (\`sale_id\`),
        KEY \`idx_item_product\` (\`product_id\`),
        KEY \`idx_item_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 10. Expenses table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_expenses\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`title\` VARCHAR(255) NOT NULL,
        \`amount\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`category_id\` VARCHAR(64) DEFAULT NULL,
        \`date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`description\` TEXT DEFAULT NULL,
        \`recipient\` VARCHAR(255) DEFAULT NULL,
        \`paid_by\` VARCHAR(255) DEFAULT NULL,
        \`reference\` VARCHAR(100) DEFAULT NULL,
        \`recorded_by\` VARCHAR(255) DEFAULT NULL,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_expense_date\` (\`date\`),
        KEY \`idx_expense_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 11. Suppliers table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_suppliers\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`name\` VARCHAR(255) NOT NULL,
        \`contact_person\` VARCHAR(255) DEFAULT NULL,
        \`phone\` VARCHAR(50) DEFAULT NULL,
        \`email\` VARCHAR(150) DEFAULT NULL,
        \`address\` TEXT DEFAULT NULL,
        \`balance\` DECIMAL(15,2) DEFAULT 0.00,
        \`notes\` TEXT DEFAULT NULL,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_supplier_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 12. Purchase Orders table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_purchase_orders\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`po_number\` VARCHAR(100) NOT NULL,
        \`supplier_id\` VARCHAR(64) NOT NULL,
        \`supplier_name\` VARCHAR(255) NOT NULL,
        \`total_cost\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`status\` VARCHAR(50) DEFAULT 'PENDING',
        \`date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`expected_date\` DATE DEFAULT NULL,
        \`items_json\` LONGTEXT,
        \`notes\` TEXT DEFAULT NULL,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_po_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 13. Returns table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_returns\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`sale_id\` VARCHAR(64) NOT NULL,
        \`total_refund\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`action\` VARCHAR(50) DEFAULT 'REFUND',
        \`processed_by\` VARCHAR(255) DEFAULT NULL,
        \`date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`notes\` TEXT DEFAULT NULL,
        \`items_json\` LONGTEXT,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_return_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 14. Attendance table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_attendance\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`employee_id\` VARCHAR(64) NOT NULL,
        \`employee_name\` VARCHAR(255) NOT NULL,
        \`date\` DATE NOT NULL,
        \`check_in\` VARCHAR(64) DEFAULT NULL,
        \`check_out\` VARCHAR(64) DEFAULT NULL,
        \`status\` VARCHAR(50) DEFAULT 'PRESENT',
        \`notes\` TEXT DEFAULT NULL,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_attendance_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await activePool.query(`ALTER TABLE \`nexus_attendance\` MODIFY COLUMN \`check_in\` VARCHAR(64) DEFAULT NULL, MODIFY COLUMN \`check_out\` VARCHAR(64) DEFAULT NULL`).catch(() => {});

    // 15. Payroll table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_payroll\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`employee_id\` VARCHAR(64) NOT NULL,
        \`employee_name\` VARCHAR(255) NOT NULL,
        \`month_year\` VARCHAR(50) NOT NULL,
        \`basic_salary\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`allowances\` DECIMAL(15,2) DEFAULT 0.00,
        \`deductions\` DECIMAL(15,2) DEFAULT 0.00,
        \`net_salary\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`payment_status\` VARCHAR(50) DEFAULT 'PAID',
        \`payment_date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`notes\` TEXT DEFAULT NULL,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_payroll_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 16. Logs table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_logs\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`action\` VARCHAR(100) NOT NULL,
        \`type\` VARCHAR(50) DEFAULT 'SYSTEM',
        \`details\` TEXT,
        \`user_id\` VARCHAR(64) DEFAULT NULL,
        \`user_name\` VARCHAR(255) DEFAULT NULL,
        \`timestamp\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_log_timestamp\` (\`timestamp\`),
        KEY \`idx_log_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 17. Stock Adjustments table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_stock_adjustments\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`product_id\` VARCHAR(64) NOT NULL,
        \`product_name\` VARCHAR(255) NOT NULL,
        \`sku\` VARCHAR(100) DEFAULT NULL,
        \`type\` VARCHAR(50) NOT NULL,
        \`custom_reason\` VARCHAR(255) DEFAULT NULL,
        \`direction\` VARCHAR(20) DEFAULT 'INCREASE',
        \`quantity\` DECIMAL(15,2) NOT NULL DEFAULT 0.00,
        \`previous_stock\` DECIMAL(15,2) DEFAULT 0.00,
        \`new_stock\` DECIMAL(15,2) DEFAULT 0.00,
        \`date\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`adjusted_by\` VARCHAR(255) DEFAULT NULL,
        \`notes\` TEXT DEFAULT NULL,
        \`cost_impact\` DECIMAL(15,2) DEFAULT 0.00,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_stock_adj_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 18. Settings table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_settings\` (
        \`id\` VARCHAR(160) PRIMARY KEY,
        \`settings_json\` LONGTEXT NOT NULL,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);
    await activePool.query(`ALTER TABLE \`nexus_settings\` MODIFY COLUMN \`id\` VARCHAR(160) NOT NULL`).catch(() => {});

    // 19. Images & Media Storage table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_images\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'RETAIL',
        \`title\` VARCHAR(255) NOT NULL,
        \`entity_type\` VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
        \`entity_id\` VARCHAR(64) DEFAULT NULL,
        \`file_name\` VARCHAR(255) NOT NULL,
        \`mime_type\` VARCHAR(100) NOT NULL DEFAULT 'image/jpeg',
        \`file_size_kb\` DECIMAL(10,2) DEFAULT 0.00,
        \`dimensions\` VARCHAR(50) DEFAULT NULL,
        \`image_data\` LONGTEXT NOT NULL,
        \`thumbnail_data\` LONGTEXT DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_image_entity\` (\`entity_type\`, \`entity_id\`),
        KEY \`idx_image_created\` (\`created_at\`),
        KEY \`idx_image_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // 20. Customer Complaints & Suggestions table
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_customer_complaints\` (
        \`id\` VARCHAR(64) NOT NULL,
        \`business_type\` VARCHAR(50) NOT NULL DEFAULT 'CAR_WASH',
        \`type\` VARCHAR(50) NOT NULL DEFAULT 'COMPLAINT',
        \`source_type\` VARCHAR(50) NOT NULL DEFAULT 'CUSTOMER',
        \`customer_name\` VARCHAR(255) NOT NULL,
        \`customer_id\` VARCHAR(64) DEFAULT NULL,
        \`customer_phone\` VARCHAR(50) DEFAULT NULL,
        \`target_role\` VARCHAR(50) DEFAULT NULL,
        \`target_user_id\` VARCHAR(64) DEFAULT NULL,
        \`target_user_name\` VARCHAR(255) DEFAULT NULL,
        \`washer_staff_name\` VARCHAR(255) DEFAULT NULL,
        \`washer_staff_id\` VARCHAR(64) DEFAULT NULL,
        \`incident_type\` VARCHAR(255) NOT NULL,
        \`description\` TEXT NOT NULL,
        \`vehicle_plate_number\` VARCHAR(50) DEFAULT NULL,
        \`date_time\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`severity\` VARCHAR(50) DEFAULT 'MEDIUM',
        \`status\` VARCHAR(50) DEFAULT 'PENDING',
        \`resolution_notes\` TEXT DEFAULT NULL,
        \`resolved_at\` DATETIME DEFAULT NULL,
        \`resolved_by\` VARCHAR(255) DEFAULT NULL,
        \`created_at\` DATETIME DEFAULT CURRENT_TIMESTAMP,
        \`updated_at\` DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (\`id\`, \`business_type\`),
        KEY \`idx_complaint_type\` (\`type\`),
        KEY \`idx_complaint_status\` (\`status\`),
        KEY \`idx_complaint_datetime\` (\`date_time\`),
        KEY \`idx_complaint_customer\` (\`customer_id\`),
        KEY \`idx_complaint_business\` (\`business_type\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    // Auto-migration for existing databases: Ensure 'business_type' exists on all relational tables
    const tablesToMigrate = [
      'nexus_users',
      'nexus_categories',
      'nexus_units',
      'nexus_products',
      'nexus_batches',
      'nexus_customers',
      'nexus_sales',
      'nexus_sale_items',
      'nexus_expenses',
      'nexus_suppliers',
      'nexus_purchase_orders',
      'nexus_returns',
      'nexus_attendance',
      'nexus_payroll',
      'nexus_logs',
      'nexus_stock_adjustments',
      'nexus_images',
      'nexus_customer_complaints'
    ];

    for (const tbl of tablesToMigrate) {
      await ensureColumnExists(activePool, tbl, 'business_type', "VARCHAR(50) NOT NULL DEFAULT 'RETAIL'");
      await ensureColumnExists(activePool, tbl, 'tenant_id', "VARCHAR(64) NOT NULL DEFAULT 'default'");
      await ensureIndexExists(activePool, tbl, 'idx_business_type', '`business_type`');
      await ensureIndexExists(activePool, tbl, 'idx_tenant_business', '`tenant_id`, `business_type`');
    }

    // Ensure customer_business_type exists on nexus_customers
    await ensureColumnExists(activePool, 'nexus_customers', 'customer_business_type', "VARCHAR(100) DEFAULT NULL");

    // Remove legacy single-column unique constraint on nexus_users.username if present to allow multi-tenant users
    try {
      const [userUniq]: any = await activePool.query(
        `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS 
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'nexus_users' AND CONSTRAINT_TYPE = 'UNIQUE'`
      );
      if (userUniq && userUniq.length > 0) {
        for (const uq of userUniq) {
          if (uq.CONSTRAINT_NAME === 'username' || uq.CONSTRAINT_NAME.toLowerCase().includes('user')) {
            try {
              await activePool.query(`ALTER TABLE \`nexus_users\` DROP INDEX \`${uq.CONSTRAINT_NAME}\``);
            } catch {}
          }
        }
      }
    } catch {}

    // Upgrade primary keys to composite (id, business_type, tenant_id) so each tenant is strictly isolated in MySQL
    for (const tbl of tablesToMigrate) {
      try {
        const [pkRows]: any = await activePool.query(
          `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE 
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = 'PRIMARY'
           ORDER BY ORDINAL_POSITION ASC`,
          [tbl]
        );
        const existingPkCols: string[] = pkRows ? pkRows.map((r: any) => r.COLUMN_NAME) : [];
        if (!existingPkCols.includes('tenant_id') && existingPkCols.includes('id')) {
          await activePool.query(`ALTER TABLE \`${tbl}\` DROP PRIMARY KEY, ADD PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`)`);
        }
      } catch {
        // Table operates safely with existing primary key if composite update is restricted
      }
    }

    // 21. Non-destructive archive tables for historical data retention (keeps hot tables fast)
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_sales_archive\` LIKE \`nexus_sales\`;
    `).catch(() => {});
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_logs_archive\` LIKE \`nexus_logs\`;
    `).catch(() => {});
    await ensureColumnExists(activePool, 'nexus_sales_archive', 'tenant_id', "VARCHAR(64) NOT NULL DEFAULT 'default'");
    await ensureColumnExists(activePool, 'nexus_logs_archive', 'tenant_id', "VARCHAR(64) NOT NULL DEFAULT 'default'");

    // 21b. Platform Visitor Analytics table (tracks visits by continent, country, and Tanzania regions)
    await activePool.query(`
      CREATE TABLE IF NOT EXISTS \`nexus_visitor_logs\` (
        \`id\` VARCHAR(64) PRIMARY KEY,
        \`visitor_hash\` VARCHAR(64) NOT NULL,
        \`visited_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        \`continent\` VARCHAR(50) NOT NULL DEFAULT 'Unknown',
        \`country_code\` VARCHAR(10) DEFAULT NULL,
        \`country_name\` VARCHAR(120) DEFAULT NULL,
        \`region\` VARCHAR(120) DEFAULT NULL,
        \`city\` VARCHAR(120) DEFAULT NULL,
        \`is_tanzania\` TINYINT(1) NOT NULL DEFAULT 0,
        \`tanzania_region\` VARCHAR(100) DEFAULT NULL,
        \`page_path\` VARCHAR(255) DEFAULT '/',
        \`device_type\` VARCHAR(32) DEFAULT 'desktop',
        \`referrer\` VARCHAR(255) DEFAULT NULL,
        \`timezone\` VARCHAR(80) DEFAULT NULL,
        \`language\` VARCHAR(32) DEFAULT NULL,
        KEY \`idx_visitor_date\` (\`visited_at\`),
        KEY \`idx_visitor_continent\` (\`continent\`),
        KEY \`idx_visitor_country\` (\`country_code\`),
        KEY \`idx_visitor_tz_region\` (\`is_tanzania\`, \`tanzania_region\`),
        KEY \`idx_visitor_hash_date\` (\`visitor_hash\`, \`visited_at\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `).catch(() => {});

    // 22. High-impact composite indexes for WHERE, JOIN, and ORDER BY hot paths
    const compositeIndexes: Array<[string, string, string]> = [
      ['nexus_sales', 'idx_sales_btype_date', '`tenant_id`, `business_type`, `date` DESC'],
      ['nexus_sales', 'idx_sales_btype_status_date', '`tenant_id`, `business_type`, `status`, `date` DESC'],
      ['nexus_sales', 'idx_sales_btype_customer_date', '`tenant_id`, `business_type`, `customer_id`, `date` DESC'],
      ['nexus_sales', 'idx_sales_btype_invoice', '`tenant_id`, `business_type`, `invoice_number`'],
      ['nexus_sale_items', 'idx_items_btype_sale', '`tenant_id`, `business_type`, `sale_id`'],
      ['nexus_sale_items', 'idx_items_btype_prod_date', '`tenant_id`, `business_type`, `product_id`, `sale_date` DESC'],
      ['nexus_products', 'idx_prod_btype_cat_name', '`tenant_id`, `business_type`, `category_id`, `name`'],
      ['nexus_products', 'idx_prod_btype_barcode', '`tenant_id`, `business_type`, `barcode`'],
      ['nexus_products', 'idx_prod_btype_stock', '`tenant_id`, `business_type`, `stock`'],
      ['nexus_customers', 'idx_cust_btype_phone', '`tenant_id`, `business_type`, `phone`'],
      ['nexus_customers', 'idx_cust_btype_name', '`tenant_id`, `business_type`, `name`'],
      ['nexus_expenses', 'idx_exp_btype_date', '`tenant_id`, `business_type`, `date` DESC'],
      ['nexus_logs', 'idx_logs_btype_ts', '`tenant_id`, `business_type`, `timestamp` DESC'],
      ['nexus_batches', 'idx_batch_btype_prod_exp', '`tenant_id`, `business_type`, `product_id`, `expiry_date`'],
      ['nexus_attendance', 'idx_att_btype_date_emp', '`tenant_id`, `business_type`, `date`, `employee_id`'],
      ['nexus_customer_complaints', 'idx_comp_btype_status_dt', '`tenant_id`, `business_type`, `status`, `date_time` DESC'],
    ];

    await Promise.all(
      compositeIndexes.map(([tbl, idxName, cols]) => ensureIndexExists(activePool, tbl, idxName, cols))
    );

  } catch (err: any) {
    console.error('[MySQL XAMPP] Error creating tables:', err.message);
  }
}

/**
 * Loads store data from MySQL with fast timeout and strict tenant_id + business_type partitioning
 */
export async function getStoreFromMySQL(bType: string = 'RETAIL', tenantId: string = DEFAULT_MYSQL_TENANT_ID): Promise<any | null> {
  const tId = normalizeTenantId(tenantId);
  try {
    if (!isConnected && !pool) {
      return null;
    }

    const activePool = await getMySQLPool();
    if (!activePool) return null;

    // 1. First check partitioned snapshot in nexus_system_store for this specific tenant + business_type
    const storeKey = getSystemStoreKey(bType, tId);
    const queryPromise = activePool.query(
      'SELECT payload, updated_at FROM nexus_system_store WHERE id = ? LIMIT 1',
      [storeKey]
    );

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('MySQL Query Timeout')), 1500)
    );

    const [rows]: any = await Promise.race([queryPromise, timeoutPromise]);

    if (rows && rows.length > 0) {
      lastSyncTimestamp = rows[0].updated_at ? new Date(rows[0].updated_at).toISOString() : new Date().toISOString();
      const payload = typeof rows[0].payload === 'string' ? JSON.parse(rows[0].payload) : rows[0].payload;
      // Strict guard: ensure the payload does not belong to another business type or tenant
      if (
        payload &&
        (!payload.settings?.businessType || payload.settings?.businessType === bType) &&
        (!payload.settings?.tenantId || normalizeTenantId(payload.settings.tenantId) === tId)
      ) {
        return payload;
      }
    }

    // 2. Fallback to legacy single-store ID ONLY IF bType is strictly 'RETAIL' and tenant is 'default'
    if (bType === 'RETAIL' && tId === DEFAULT_MYSQL_TENANT_ID) {
      const [legacyRows]: any = await activePool.query(
        'SELECT payload, updated_at FROM nexus_system_store WHERE id = ? LIMIT 1',
        ['main_store']
      );
      if (legacyRows && legacyRows.length > 0) {
        lastSyncTimestamp = legacyRows[0].updated_at ? new Date(legacyRows[0].updated_at).toISOString() : new Date().toISOString();
        const payload = typeof legacyRows[0].payload === 'string' ? JSON.parse(legacyRows[0].payload) : legacyRows[0].payload;
        if (payload && (!payload.settings?.businessType || payload.settings?.businessType === 'RETAIL')) {
          return payload;
        }
      }
    }

    // 3. Fallback: Reconstruct store directly from relational tables filtered strictly by tenant_id + business_type
    try {
      const [
        [products],
        [categories],
        [units],
        [customers],
        [sales],
        [expenses],
        [suppliers],
        [purchaseOrders],
        [returns],
        [adjustments],
        [attendance],
        [payroll],
        [logs],
        [usersRows],
      ]: any = await Promise.all([
        activePool.query('SELECT * FROM nexus_products WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
        activePool.query('SELECT * FROM nexus_categories WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
        activePool.query('SELECT * FROM nexus_units WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
        activePool.query('SELECT * FROM nexus_customers WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
        activePool.query('SELECT * FROM nexus_sales WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 500', [tId, bType]),
        activePool.query('SELECT * FROM nexus_expenses WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 500', [tId, bType]),
        activePool.query('SELECT * FROM nexus_suppliers WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
        activePool.query('SELECT * FROM nexus_purchase_orders WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 300', [tId, bType]),
        activePool.query('SELECT * FROM nexus_returns WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 300', [tId, bType]),
        activePool.query('SELECT * FROM nexus_stock_adjustments WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 300', [tId, bType]),
        activePool.query('SELECT * FROM nexus_attendance WHERE tenant_id = ? AND business_type = ? ORDER BY date DESC LIMIT 500', [tId, bType]),
        activePool.query('SELECT * FROM nexus_payroll WHERE tenant_id = ? AND business_type = ? ORDER BY payment_date DESC LIMIT 300', [tId, bType]),
        activePool.query('SELECT * FROM nexus_logs WHERE tenant_id = ? AND business_type = ? ORDER BY timestamp DESC LIMIT 200', [tId, bType]),
        activePool.query('SELECT * FROM nexus_users WHERE tenant_id = ? AND business_type = ?', [tId, bType]),
      ]);

      // Fetch sale items ONLY for the loaded sales (eliminates full-table scan)
      let saleItems: any[] = [];
      const loadedSaleIds = Array.isArray(sales) ? sales.map((s: any) => s.id).filter(Boolean) : [];
      if (loadedSaleIds.length > 0) {
        const [itemRows]: any = await activePool.query(
          'SELECT * FROM nexus_sale_items WHERE tenant_id = ? AND business_type = ? AND sale_id IN (?)',
          [tId, bType, loadedSaleIds]
        );
        saleItems = itemRows || [];
      }

      let complaints: any[] = [];
      try {
        const [compRows]: any = await activePool.query(
          'SELECT * FROM nexus_customer_complaints WHERE tenant_id = ? AND business_type = ? ORDER BY date_time DESC LIMIT 300',
          [tId, bType]
        );
        complaints = compRows || [];
      } catch {}

      let settingsRows: any[] = [];
      const cfgKey = getSettingsConfigKey(bType, tId);
      try {
        const [rows]: any = await activePool.query(
          'SELECT settings_json FROM nexus_settings WHERE id = ? LIMIT 1',
          [cfgKey]
        );
        settingsRows = rows || [];
      } catch {}

      if (products.length > 0 || categories.length > 0 || sales.length > 0 || usersRows.length > 0) {
        const itemsBySaleId: Record<string, any[]> = {};
        for (const it of saleItems) {
          if (!itemsBySaleId[it.sale_id]) itemsBySaleId[it.sale_id] = [];
          itemsBySaleId[it.sale_id].push({
            productId: it.product_id,
            productName: it.product_name,
            quantity: Number(it.quantity),
            priceAtSale: Number(it.price_at_sale ?? it.unit_price ?? 0),
            discount: Number(it.discount || 0),
          });
        }

        const mappedSales = sales.map((s: any) => {
          let parsedItems = itemsBySaleId[s.id] || [];
          if (parsedItems.length === 0 && s.items_json) {
            try {
              parsedItems = typeof s.items_json === 'string' ? JSON.parse(s.items_json) : s.items_json;
            } catch {}
          }
          let parsedDebtPayments: any = undefined;
          if (s.debt_payments_json) {
            try {
              parsedDebtPayments = typeof s.debt_payments_json === 'string' ? JSON.parse(s.debt_payments_json) : s.debt_payments_json;
            } catch {}
          }
          return {
            id: s.id,
            invoiceNumber: s.invoice_number || s.id,
            date: (s.date || s.sale_date) ? new Date(s.date || s.sale_date).toISOString() : new Date().toISOString(),
            items: Array.isArray(parsedItems) ? parsedItems : [],
            totalAmount: Number(s.total_amount),
            amountTendered: Number(s.amount_tendered || 0),
            change: Number(s.change_amount || 0),
            refundedAmount: Number(s.refunded_amount || 0),
            creditApplied: Number(s.credit_applied || 0),
            paymentMethod: s.payment_method || 'CASH',
            paymentChannel: s.payment_channel || undefined,
            status: s.status || 'COMPLETED',
            isDebt: Boolean(s.is_debt),
            isLoan: Boolean(s.is_loan),
            diningOption: s.dining_option || undefined,
            tableNumber: s.table_number || undefined,
            cashierName: s.cashier_name || 'Cashier',
            customerId: s.customer_id || undefined,
            customerName: s.customer_name || undefined,
            debtPayments: parsedDebtPayments,
            notes: s.notes || undefined,
            businessType: bType,
            tenantId: tId,
          };
        });

        let parsedSettings: any = null;
        if (settingsRows && settingsRows.length > 0) {
          try {
            parsedSettings = typeof settingsRows[0].settings_json === 'string'
              ? JSON.parse(settingsRows[0].settings_json)
              : settingsRows[0].settings_json;
          } catch {}
        }

        const mappedUsers = (usersRows || []).map((u: any) => {
          let perms: string[] = [];
          if (u.permissions_json) {
            try {
              perms = typeof u.permissions_json === 'string' ? JSON.parse(u.permissions_json) : u.permissions_json;
            } catch {}
          }
          return {
            id: u.id,
            username: u.username,
            name: u.name || u.username,
            role: u.role || 'CASHIER',
            pin: u.pin || undefined,
            password: u.password || undefined,
            active: u.active !== 0,
            requiresPasswordChange: Boolean(u.requires_password_change),
            permissions: Array.isArray(perms) ? perms : [],
            profileImage: u.profile_image || undefined,
            allowedBusinessTypes: [bType],
            tenantId: tId,
          };
        });

        return {
          users: mappedUsers,
          products: products.map((p: any) => ({
            id: p.id,
            name: p.name,
            categoryId: p.category_id,
            price: Number(p.price),
            buyingPrice: Number(p.buy_price ?? p.buying_price ?? 0),
            stock: Number(p.stock),
            openBalance: Number(p.open_balance ?? p.stock),
            sku: p.sku || '',
            barcode: p.barcode || '',
            unit: p.unit || 'Pcs',
            lowStockThreshold: Number(p.min_stock ?? p.low_stock_threshold ?? 5),
            trackStock: p.track_stock !== 0,
            imageUrl: p.image || p.image_url || undefined,
            isAvailable: p.is_available !== 0,
            allowDecimal: Boolean(p.allow_decimal),
            requiresPrescription: Boolean(p.requires_prescription),
            expiryDate: p.expire_date ? formatMySQLDate(p.expire_date) || undefined : undefined,
            supplier: p.supplier || undefined,
            supplierContact: p.supplier_contact || undefined,
            description: p.description || undefined,
            businessType: bType,
            tenantId: tId,
          })),
          categories: categories.map((c: any) => ({ id: c.id, name: c.name, color: c.color, icon: c.icon, businessType: bType, tenantId: tId })),
          units: units.map((u: any) => ({ id: u.id, name: u.name, symbol: u.symbol, ratio: Number(u.ratio || 1), businessType: bType, tenantId: tId })),
          customers: customers.map((cu: any) => ({
            id: cu.id,
            name: cu.name,
            phone: cu.phone || '',
            email: cu.email || '',
            residentialAddress: cu.address || undefined,
            balance: Number(cu.balance ?? cu.debt_amount ?? 0),
            totalSpent: Number(cu.total_spent || 0),
            loyaltyPoints: Number(cu.loyalty_points || 0),
            tinNumber: cu.tin_number || undefined,
            nidaNumber: cu.nida_number || undefined,
            borrowerStatus: cu.borrower_status || 'ACTIVE',
            gender: cu.gender || undefined,
            businessType: bType,
            customerBusinessType: cu.customer_business_type || bType,
            tenantId: tId,
          })),
          sales: mappedSales,
          expenses: expenses.map((e: any) => ({
            id: e.id,
            description: e.description || e.title || 'Expense',
            amount: Number(e.amount),
            category: e.category_id || e.category || 'General',
            date: e.date ? new Date(e.date).toISOString() : new Date().toISOString(),
            recipient: e.recipient || undefined,
            paidBy: e.paid_by || undefined,
            reference: e.reference || undefined,
            recordedBy: e.recorded_by || 'Admin',
            businessType: bType,
            tenantId: tId,
          })),
          suppliers: suppliers.map((su: any) => ({
            id: su.id,
            name: su.name,
            contactPerson: su.contact_person || '',
            phone: su.phone || '',
            email: su.email || '',
            address: su.address || '',
            notes: su.notes || undefined,
          })),
          purchaseOrders: purchaseOrders.map((po: any) => {
            let poItems: any[] = [];
            try { poItems = typeof po.items_json === 'string' ? JSON.parse(po.items_json) : (po.items_json || []); } catch {}
            return {
              id: po.id,
              supplierId: po.supplier_id,
              supplierName: po.supplier_name,
              date: po.date ? new Date(po.date).toISOString() : new Date().toISOString(),
              expectedDate: po.expected_date ? formatMySQLDate(po.expected_date) || undefined : undefined,
              status: po.status,
              totalCost: Number(po.total_cost || 0),
              items: Array.isArray(poItems) ? poItems : [],
              notes: po.notes || undefined,
            };
          }),
          returns: returns.map((r: any) => {
            let retItems: any[] = [];
            try { retItems = typeof r.items_json === 'string' ? JSON.parse(r.items_json) : (r.items_json || []); } catch {}
            return {
              id: r.id,
              saleId: r.sale_id,
              totalRefundAmount: Number(r.total_refund ?? r.refund_amount ?? 0),
              action: r.action || 'REFUND',
              processedBy: r.processed_by || 'Admin',
              notes: r.notes || undefined,
              date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
              items: Array.isArray(retItems) ? retItems : [],
            };
          }),
          stockAdjustments: adjustments.map((a: any) => ({
            id: a.id,
            productId: a.product_id,
            productName: a.product_name,
            sku: a.sku || '',
            type: a.type,
            customReason: a.custom_reason || undefined,
            direction: a.direction || 'DECREASE',
            quantity: Number(a.quantity),
            previousStock: Number(a.previous_stock || 0),
            newStock: Number(a.new_stock || 0),
            adjustedBy: a.adjusted_by || 'Admin',
            notes: a.notes || undefined,
            costImpact: Number(a.cost_impact || 0),
            date: a.date ? new Date(a.date).toISOString() : new Date().toISOString(),
          })),
          attendanceRecords: attendance.map((at: any) => ({
            id: at.id,
            userId: at.employee_id,
            employeeName: at.employee_name,
            date: formatMySQLDate(at.date) || new Date().toISOString().split('T')[0],
            signInTime: at.check_in || at.sign_in_time || '',
            signOutTime: at.check_out || at.sign_out_time || undefined,
            status: at.status || 'PRESENT',
          })),
          payrollRecords: payroll.map((pr: any) => ({
            id: pr.id,
            employeeId: pr.employee_id,
            employeeName: pr.employee_name,
            netSalary: Number(pr.net_salary || 0),
            amount: Number(pr.net_salary || 0),
            status: pr.payment_status || pr.status || 'PAID',
          })),
          logs: logs.map((l: any) => ({
            id: l.id,
            type: l.type,
            description: l.details || l.description || '',
            userId: l.user_id || 'system',
            userName: l.user_name || 'System',
            timestamp: l.timestamp ? new Date(l.timestamp).toISOString() : new Date().toISOString(),
          })),
          customerComplaints: (complaints || []).map((c: any) => ({
            id: c.id,
            type: c.type || 'COMPLAINT',
            sourceType: c.source_type || 'CUSTOMER',
            customerName: c.customer_name || '',
            customerId: c.customer_id || undefined,
            customerPhone: c.customer_phone || undefined,
            targetRole: c.target_role || undefined,
            targetUserId: c.target_user_id || undefined,
            targetUserName: c.target_user_name || undefined,
            washerStaffName: c.washer_staff_name || '',
            washerStaffId: c.washer_staff_id || undefined,
            incidentType: c.incident_type || '',
            description: c.description || '',
            vehiclePlateNumber: c.vehicle_plate_number || undefined,
            dateTime: c.date_time ? new Date(c.date_time).toISOString() : new Date().toISOString(),
            severity: c.severity || 'MEDIUM',
            status: c.status || 'PENDING',
            resolutionNotes: c.resolution_notes || undefined,
            resolvedAt: c.resolved_at ? new Date(c.resolved_at).toISOString() : undefined,
            resolvedBy: c.resolved_by || undefined,
            createdAt: c.created_at ? new Date(c.created_at).toISOString() : new Date().toISOString()
          })),
          settings: { ...(parsedSettings || {}), businessType: bType, tenantId: tId }
        };
      }
    } catch (relErr) {
      console.warn('[MySQL XAMPP] Relational store fallback note:', relErr);
    }

    return null;
  } catch (err: any) {
    return null;
  }
}

/**
 * Resets and purges MySQL tables inside an atomic transaction, strictly scoped by tenantId and/or businessType
 */
export async function resetMySQLDatabase(bType?: string, tenantId?: string): Promise<boolean> {
  const tId = tenantId ? normalizeTenantId(tenantId) : undefined;
  try {
    const activePool = pool || (await getMySQLPool());
    if (!activePool) {
      console.log(`[MySQL XAMPP] MySQL not currently connected, skipping table purge for ${tId || 'ALL'}:${bType || 'ALL'}.`);
      return true;
    }

    console.log(`[MySQL XAMPP] Performing transactional database purge & reset for tenant=${tId || 'ALL'} bType=${bType || 'ALL'}...`);

    const tables = [
      'nexus_sale_items',
      'nexus_sales',
      'nexus_batches',
      'nexus_products',
      'nexus_categories',
      'nexus_units',
      'nexus_expenses',
      'nexus_customers',
      'nexus_customer_complaints',
      'nexus_suppliers',
      'nexus_purchase_orders',
      'nexus_returns',
      'nexus_attendance',
      'nexus_payroll',
      'nexus_stock_adjustments',
      'nexus_images',
      'nexus_logs'
    ];

    const conn = await activePool.getConnection();
    try {
      await conn.beginTransaction();

      if (tId && bType) {
        for (const tbl of tables) {
          await conn.query(`DELETE FROM \`${tbl}\` WHERE tenant_id = ? AND business_type = ?`, [tId, bType]).catch(() => {});
        }
        await conn.query(`DELETE FROM nexus_system_store WHERE id = ?`, [getSystemStoreKey(bType, tId)]).catch(() => {});
        await conn.query(`DELETE FROM nexus_settings WHERE id = ?`, [getSettingsConfigKey(bType, tId)]).catch(() => {});
      } else if (tId) {
        for (const tbl of tables) {
          await conn.query(`DELETE FROM \`${tbl}\` WHERE tenant_id = ?`, [tId]).catch(() => {});
        }
        await conn.query(`DELETE FROM nexus_users WHERE tenant_id = ?`, [tId]).catch(() => {});
        if (tId === DEFAULT_MYSQL_TENANT_ID) {
          await conn.query(`DELETE FROM nexus_system_store WHERE id = 'main_store' OR id LIKE 'main_store_%' AND id NOT LIKE 'main_store_ten_%'`).catch(() => {});
        } else {
          await conn.query(`DELETE FROM nexus_system_store WHERE id LIKE ?`, [`main_store_${tId}_%`]).catch(() => {});
          await conn.query(`DELETE FROM nexus_settings WHERE id LIKE ?`, [`config_${tId}_%`]).catch(() => {});
        }
      } else if (bType) {
        for (const tbl of tables) {
          await conn.query(`DELETE FROM \`${tbl}\` WHERE tenant_id = ? AND business_type = ?`, [DEFAULT_MYSQL_TENANT_ID, bType]).catch(() => {});
        }
        await conn.query(`DELETE FROM nexus_system_store WHERE id = ?`, [getSystemStoreKey(bType, DEFAULT_MYSQL_TENANT_ID)]).catch(() => {});
      } else {
        for (const tbl of tables) {
          await conn.query(`DELETE FROM \`${tbl}\``).catch(() => {});
        }
        await conn.query(`DELETE FROM nexus_system_store WHERE id LIKE 'main_store%'`).catch(() => {});
      }

      await conn.commit();
    } catch (txErr) {
      await conn.rollback().catch(() => {});
      throw txErr;
    } finally {
      conn.release();
    }

    lastSyncTimestamp = new Date().toISOString();
    console.log(`[MySQL XAMPP] Database purge for tenant=${tId || 'ALL'} bType=${bType || 'ALL'} completed successfully.`);
    return true;
  } catch (err: any) {
    console.error('[MySQL XAMPP] Error during database reset:', err.message);
    return false;
  }
}

/**
 * Fast snapshot-only save (<15ms) scoped strictly to tenantId + businessType.
 */
export async function saveStoreSnapshotToMySQL(
  data: any,
  bType: string = 'RETAIL',
  tenantId: string = DEFAULT_MYSQL_TENANT_ID
): Promise<boolean> {
  if (!data || typeof data !== 'object') return false;
  const finalBType = (bType && bType !== 'RETAIL') ? bType : (data?.settings?.businessType || bType || 'RETAIL');
  const finalTenantId = normalizeTenantId(tenantId || data?.settings?.tenantId);

  try {
    const activePool = await getMySQLPool();
    if (!activePool) return false;

    const payloadString = JSON.stringify(data);
    await activePool.query(
      `INSERT INTO nexus_system_store (id, payload, updated_at)
       VALUES (?, ?, NOW())
       ON DUPLICATE KEY UPDATE payload = VALUES(payload), updated_at = NOW()`,
      [getSystemStoreKey(finalBType, finalTenantId), payloadString]
    );

    lastSyncTimestamp = new Date().toISOString();
    return true;
  } catch (err: any) {
    console.error('[MySQL XAMPP] Error writing store snapshot to MySQL:', err.message);
    return false;
  }
}

/**
 * Synchronizes relational tables in MySQL using chunked batch upserts inside a transaction.
 */
export async function syncRelationalTablesOnly(
  data: any,
  bType: string = 'RETAIL',
  tenantId: string = DEFAULT_MYSQL_TENANT_ID
): Promise<boolean> {
  if (!data || typeof data !== 'object') return false;
  const finalBType = (bType && bType !== 'RETAIL') ? bType : (data?.settings?.businessType || bType || 'RETAIL');
  const finalTenantId = normalizeTenantId(tenantId || data?.settings?.tenantId);

  try {
    const activePool = await getMySQLPool();
    if (!activePool) return false;
    await syncRelationalTables(activePool, data, finalBType, finalTenantId);
    lastSyncTimestamp = new Date().toISOString();
    return true;
  } catch (err: any) {
    console.error('[MySQL XAMPP] Error syncing relational tables:', err.message);
    return false;
  }
}

/**
 * Saves store data to MySQL and optionally synchronizes ALL relational tables immediately.
 */
export async function saveStoreToMySQL(
  data: any,
  bType: string = 'RETAIL',
  optionsOrTenant: { syncRelational?: boolean; tenantId?: string } | string = { syncRelational: true }
): Promise<boolean> {
  const opts = typeof optionsOrTenant === 'string'
    ? { syncRelational: true, tenantId: optionsOrTenant }
    : (optionsOrTenant || {});
  const tId = normalizeTenantId(opts.tenantId || data?.settings?.tenantId);
  const snapshotOk = await saveStoreSnapshotToMySQL(data, bType, tId);
  if (!snapshotOk) return false;

  if (opts.syncRelational !== false) {
    await syncRelationalTablesOnly(data, bType, tId);
  }
  return true;
}

/**
 * Fully synchronizes relational tables in MySQL using transactional chunked multi-row batch upserts
 * (eliminates N+1 row-by-row queries: 9,500 queries -> ~40 batched queries).
 */
async function syncRelationalTables(
  activePool: mysql.Pool,
  data: any,
  bType: string,
  tenantId: string = DEFAULT_MYSQL_TENANT_ID
): Promise<void> {
  const finalTenantId = normalizeTenantId(tenantId || data?.settings?.tenantId);
  const conn = await activePool.getConnection();
  try {
    await conn.beginTransaction();

    // 1. Sync Categories (Batch)
    if (Array.isArray(data.categories)) {
      const validCategoryIds = data.categories.map((c: any) => c?.id).filter(Boolean);
      if (validCategoryIds.length > 0) {
        await conn.query(`DELETE FROM nexus_categories WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validCategoryIds]);
        const rows = data.categories
          .filter((cat: any) => cat && (cat.id || cat.name))
          .map((cat: any) => [finalTenantId, bType, cat.id || `cat_${Date.now()}`, cat.name || '', cat.color || null, cat.icon || null]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_categories (tenant_id, business_type, id, name, color, icon)`,
          `ON DUPLICATE KEY UPDATE name = VALUES(name), color = VALUES(color), icon = VALUES(icon)`,
          rows
        );
      } else {
        await conn.query(`DELETE FROM nexus_categories WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 2. Sync Units (Batch)
    if (Array.isArray(data.units)) {
      const validUnitIds = data.units.map((u: any) => u?.id).filter(Boolean);
      if (validUnitIds.length > 0) {
        await conn.query(`DELETE FROM nexus_units WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validUnitIds]);
        const rows = data.units
          .filter((u: any) => u && (u.id || u.name))
          .map((u: any) => [finalTenantId, bType, u.id || `unit_${Date.now()}`, u.name || '', u.symbol || u.name || '', safeNumber(u.ratio, 1)]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_units (tenant_id, business_type, id, name, symbol, ratio)`,
          `ON DUPLICATE KEY UPDATE name = VALUES(name), symbol = VALUES(symbol), ratio = VALUES(ratio)`,
          rows
        );
      } else {
        await conn.query(`DELETE FROM nexus_units WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 3. Sync Products & Batches (Batch)
    if (Array.isArray(data.products)) {
      const validProductIds = data.products.map((p: any) => p?.id).filter(Boolean);
      if (validProductIds.length > 0) {
        await conn.query(`DELETE FROM nexus_batches WHERE tenant_id = ? AND business_type = ? AND product_id NOT IN (?)`, [finalTenantId, bType, validProductIds]);
        await conn.query(`DELETE FROM nexus_products WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validProductIds]);

        const productRows: any[][] = [];
        const batchRows: any[][] = [];

        for (const p of data.products) {
          if (!p || (!p.id && !p.name)) continue;
          const prodId = p.id || `prod_${Date.now()}`;
          productRows.push([
            finalTenantId,
            bType,
            prodId,
            p.name || 'Unnamed Product',
            p.barcode || null,
            p.sku || null,
            p.categoryId || null,
            safeNumber(p.buyingPrice ?? p.buyPrice, 0),
            safeNumber(p.price, 0),
            safeNumber(p.stock, 0),
            safeNumber(p.openBalance, 0),
            safeNumber(p.lowStockThreshold ?? p.minStock, 5),
            p.unit || 'pcs',
            p.trackStock !== false ? 1 : 0,
            p.isAvailable !== false ? 1 : 0,
            p.allowDecimal ? 1 : 0,
            p.requiresPrescription ? 1 : 0,
            formatMySQLDate(p.expiryDate || p.expireDate),
            p.supplier || null,
            p.supplierContact || null,
            p.imageUrl || p.image || null,
            p.description || null,
          ]);

          if (Array.isArray(p.batches) && p.batches.length > 0) {
            for (const b of p.batches) {
              batchRows.push([
                finalTenantId,
                bType,
                b.id || `${prodId}_${b.batchNumber || 'B1'}`,
                prodId,
                b.batchNumber || 'BATCH-1',
                safeNumber(b.stock ?? b.quantity, 0),
                formatMySQLDate(b.expiryDate || b.expireDate),
              ]);
            }
          }
        }

        await batchUpsert(
          conn,
          `INSERT INTO nexus_products (
            tenant_id, business_type, id, name, barcode, sku, category_id, buy_price, price, stock,
            open_balance, min_stock, unit, track_stock, is_available, allow_decimal,
            requires_prescription, expire_date, supplier, supplier_contact, image, description
          )`,
          `ON DUPLICATE KEY UPDATE
            name = VALUES(name), barcode = VALUES(barcode), sku = VALUES(sku), category_id = VALUES(category_id),
            buy_price = VALUES(buy_price), price = VALUES(price), stock = VALUES(stock), open_balance = VALUES(open_balance),
            min_stock = VALUES(min_stock), unit = VALUES(unit), track_stock = VALUES(track_stock), is_available = VALUES(is_available),
            allow_decimal = VALUES(allow_decimal), requires_prescription = VALUES(requires_prescription), expire_date = VALUES(expire_date),
            supplier = VALUES(supplier), supplier_contact = VALUES(supplier_contact), image = VALUES(image), description = VALUES(description)`,
          productRows
        );

        await batchUpsert(
          conn,
          `INSERT INTO nexus_batches (tenant_id, business_type, id, product_id, batch_number, quantity, expiry_date)`,
          `ON DUPLICATE KEY UPDATE quantity = VALUES(quantity), expiry_date = VALUES(expiry_date)`,
          batchRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_batches WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
        await conn.query(`DELETE FROM nexus_products WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 4. Sync Customers (Batch)
    if (Array.isArray(data.customers)) {
      const validCustIds = data.customers.map((c: any) => c?.id).filter(Boolean);
      if (validCustIds.length > 0) {
        await conn.query(`DELETE FROM nexus_customers WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validCustIds]);
        const custRows = data.customers
          .filter((c: any) => c && (c.id || c.name))
          .map((c: any) => [
            finalTenantId,
            bType,
            c.id || `cust_${Date.now()}`,
            c.name || 'Customer',
            c.phone || null,
            c.email || null,
            c.residentialAddress || c.address || null,
            safeNumber(c.balance, 0),
            safeNumber(c.totalSpent, 0),
            parseInt(c.loyaltyPoints, 10) || 0,
            c.tinNumber || null,
            c.nidaNumber || null,
            c.businessType || null,
            c.borrowerStatus || 'ACTIVE',
            c.gender || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_customers (
            tenant_id, business_type, id, name, phone, email, address, balance, total_spent,
            loyalty_points, tin_number, nida_number, customer_business_type, borrower_status, gender
          )`,
          `ON DUPLICATE KEY UPDATE
            name = VALUES(name), phone = VALUES(phone), email = VALUES(email), address = VALUES(address),
            balance = VALUES(balance), total_spent = VALUES(total_spent), loyalty_points = VALUES(loyalty_points),
            tin_number = VALUES(tin_number), nida_number = VALUES(nida_number),
            customer_business_type = VALUES(customer_business_type), borrower_status = VALUES(borrower_status), gender = VALUES(gender)`,
          custRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_customers WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 5. Sync Sales & Sale Items (Batch — eliminates nested O(S*I) individual SQL round-trips!)
    if (Array.isArray(data.sales)) {
      const validSaleIds = data.sales.map((s: any) => s?.id).filter(Boolean);
      if (validSaleIds.length > 0) {
        await conn.query(`DELETE FROM nexus_sale_items WHERE tenant_id = ? AND business_type = ? AND sale_id NOT IN (?)`, [finalTenantId, bType, validSaleIds]);
        await conn.query(`DELETE FROM nexus_sales WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validSaleIds]);

        const saleRows: any[][] = [];
        const saleItemRows: any[][] = [];

        for (const s of data.sales) {
          if (!s?.id) continue;
          const formattedDate = formatMySQLDateTime(s.date);
          const itemsJson = typeof s.items === 'object' ? JSON.stringify(s.items) : (s.items || '[]');
          const debtJson = s.debtPayments ? JSON.stringify(s.debtPayments) : null;

          saleRows.push([
            finalTenantId,
            bType,
            s.id,
            s.invoiceNumber || s.id,
            s.customerId || null,
            s.customerName || null,
            safeNumber(s.totalAmount ?? s.total, 0),
            safeNumber(s.amountTendered, 0),
            safeNumber(s.change ?? s.changeAmount, 0),
            safeNumber(s.refundedAmount, 0),
            safeNumber(s.creditApplied, 0),
            s.paymentMethod || 'CASH',
            s.paymentChannel || null,
            s.status || 'COMPLETED',
            s.isDebt ? 1 : 0,
            s.isLoan ? 1 : 0,
            s.diningOption || null,
            s.tableNumber || null,
            s.cashierName || 'Cashier',
            formattedDate,
            itemsJson,
            debtJson,
            s.notes || null,
          ]);

          if (Array.isArray(s.items)) {
            for (let i = 0; i < s.items.length; i++) {
              const item = s.items[i];
              if (!item) continue;
              const qty = safeNumber(item.quantity, 1);
              const priceAtSale = safeNumber(item.priceAtSale ?? item.price, 0);
              const discount = safeNumber(item.discount, 0);
              const lineTotal = qty * priceAtSale * (1 - discount / 100);
              saleItemRows.push([
                finalTenantId,
                bType,
                `${s.id}_item_${i}_${item.productId || i}`,
                s.id,
                item.productId || 'UNKNOWN',
                item.productName || item.name || 'Product',
                qty,
                priceAtSale,
                discount,
                lineTotal,
                formattedDate,
              ]);
            }
          }
        }

        await batchUpsert(
          conn,
          `INSERT INTO nexus_sales (
            tenant_id, business_type, id, invoice_number, customer_id, customer_name, total_amount,
            amount_tendered, change_amount, refunded_amount, credit_applied, payment_method,
            payment_channel, status, is_debt, is_loan, dining_option, table_number,
            cashier_name, date, items_json, debt_payments_json, notes
          )`,
          `ON DUPLICATE KEY UPDATE
            invoice_number = VALUES(invoice_number), customer_id = VALUES(customer_id), customer_name = VALUES(customer_name),
            total_amount = VALUES(total_amount), amount_tendered = VALUES(amount_tendered), change_amount = VALUES(change_amount),
            refunded_amount = VALUES(refunded_amount), credit_applied = VALUES(credit_applied), payment_method = VALUES(payment_method),
            payment_channel = VALUES(payment_channel), status = VALUES(status), is_debt = VALUES(is_debt), is_loan = VALUES(is_loan),
            dining_option = VALUES(dining_option), table_number = VALUES(table_number), cashier_name = VALUES(cashier_name),
            date = VALUES(date), items_json = VALUES(items_json), debt_payments_json = VALUES(debt_payments_json), notes = VALUES(notes)`,
          saleRows
        );

        await batchUpsert(
          conn,
          `INSERT INTO nexus_sale_items (
            tenant_id, business_type, id, sale_id, product_id, product_name, quantity, price_at_sale, discount, total_line_price, sale_date
          )`,
          `ON DUPLICATE KEY UPDATE
            product_name = VALUES(product_name), quantity = VALUES(quantity), price_at_sale = VALUES(price_at_sale),
            discount = VALUES(discount), total_line_price = VALUES(total_line_price)`,
          saleItemRows,
          300
        );
      } else {
        await conn.query(`DELETE FROM nexus_sale_items WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
        await conn.query(`DELETE FROM nexus_sales WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 6. Sync Expenses (Batch)
    if (Array.isArray(data.expenses)) {
      const validExpenseIds = data.expenses.map((e: any) => e?.id).filter(Boolean);
      if (validExpenseIds.length > 0) {
        await conn.query(`DELETE FROM nexus_expenses WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validExpenseIds]);
        const expRows = data.expenses
          .filter((exp: any) => exp?.id)
          .map((exp: any) => [
            finalTenantId,
            bType,
            exp.id,
            exp.description || exp.title || 'Expense',
            safeNumber(exp.amount, 0),
            exp.category || null,
            formatMySQLDateTime(exp.date),
            exp.description || null,
            exp.recipient || null,
            exp.paidBy || null,
            exp.reference || null,
            exp.recordedBy || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_expenses (
            tenant_id, business_type, id, title, amount, category_id, date, description, recipient, paid_by, reference, recorded_by
          )`,
          `ON DUPLICATE KEY UPDATE
            title = VALUES(title), amount = VALUES(amount), category_id = VALUES(category_id), date = VALUES(date),
            description = VALUES(description), recipient = VALUES(recipient), paid_by = VALUES(paid_by),
            reference = VALUES(reference), recorded_by = VALUES(recorded_by)`,
          expRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_expenses WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 7. Sync Users (Batch)
    if (Array.isArray(data.users) && data.users.length > 0) {
      const validUserIds = data.users.map((u: any) => u?.id).filter(Boolean);
      if (validUserIds.length > 0) {
        await conn.query(`DELETE FROM nexus_users WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validUserIds]);
      }
      const userRows = data.users
        .filter((u: any) => u && (u.id || u.username))
        .map((u: any) => [
          finalTenantId,
          bType,
          u.id || `user_${Date.now()}`,
          u.username || 'user',
          u.name || u.username || 'User',
          u.role || 'CASHIER',
          u.pin || null,
          u.password || null,
          u.active !== false ? 1 : 0,
          u.requiresPasswordChange ? 1 : 0,
          u.permissions ? JSON.stringify(u.permissions) : null,
          u.profileImage || null,
        ]);
      await batchUpsert(
        conn,
        `INSERT INTO nexus_users (
          tenant_id, business_type, id, username, name, role, pin, password, active, requires_password_change, permissions_json, profile_image
        )`,
        `ON DUPLICATE KEY UPDATE
          username = VALUES(username), name = VALUES(name), role = VALUES(role), pin = VALUES(pin),
          password = VALUES(password), active = VALUES(active), requires_password_change = VALUES(requires_password_change),
          permissions_json = VALUES(permissions_json), profile_image = VALUES(profile_image)`,
        userRows
      );
    }

    // 8. Sync Suppliers (Batch)
    if (Array.isArray(data.suppliers)) {
      const validSupIds = data.suppliers.map((s: any) => s?.id).filter(Boolean);
      if (validSupIds.length > 0) {
        await conn.query(`DELETE FROM nexus_suppliers WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validSupIds]);
        const supRows = data.suppliers
          .filter((sup: any) => sup && (sup.id || sup.name))
          .map((sup: any) => [
            finalTenantId,
            bType,
            sup.id || `sup_${Date.now()}`,
            sup.name || '',
            sup.contactPerson || null,
            sup.phone || null,
            sup.email || null,
            sup.address || null,
            safeNumber(sup.balance, 0),
            sup.notes || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_suppliers (tenant_id, business_type, id, name, contact_person, phone, email, address, balance, notes)`,
          `ON DUPLICATE KEY UPDATE
            name = VALUES(name), contact_person = VALUES(contact_person), phone = VALUES(phone),
            email = VALUES(email), address = VALUES(address), balance = VALUES(balance), notes = VALUES(notes)`,
          supRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_suppliers WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 9. Sync Purchase Orders (Batch)
    if (Array.isArray(data.purchaseOrders)) {
      const validPoIds = data.purchaseOrders.map((p: any) => p?.id).filter(Boolean);
      if (validPoIds.length > 0) {
        await conn.query(`DELETE FROM nexus_purchase_orders WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validPoIds]);
        const poRows = data.purchaseOrders
          .filter((po: any) => po?.id)
          .map((po: any) => [
            finalTenantId,
            bType,
            po.id,
            po.poNumber || po.id || 'PO-1',
            po.supplierId || '',
            po.supplierName || '',
            safeNumber(po.totalCost, 0),
            po.status || 'PENDING',
            formatMySQLDateTime(po.date),
            formatMySQLDate(po.expectedDate),
            JSON.stringify(po.items || []),
            po.notes || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_purchase_orders (
            tenant_id, business_type, id, po_number, supplier_id, supplier_name, total_cost, status, date, expected_date, items_json, notes
          )`,
          `ON DUPLICATE KEY UPDATE
            po_number = VALUES(po_number), supplier_id = VALUES(supplier_id), supplier_name = VALUES(supplier_name),
            total_cost = VALUES(total_cost), status = VALUES(status), date = VALUES(date),
            expected_date = VALUES(expected_date), items_json = VALUES(items_json), notes = VALUES(notes)`,
          poRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_purchase_orders WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 10. Sync Returns (Batch)
    if (Array.isArray(data.returns)) {
      const validRetIds = data.returns.map((r: any) => r?.id).filter(Boolean);
      if (validRetIds.length > 0) {
        await conn.query(`DELETE FROM nexus_returns WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validRetIds]);
        const retRows = data.returns
          .filter((ret: any) => ret?.id)
          .map((ret: any) => [
            finalTenantId,
            bType,
            ret.id,
            ret.saleId || '',
            safeNumber(ret.totalRefundAmount ?? ret.totalRefund, 0),
            ret.action || 'REFUND',
            ret.processedBy || 'Admin',
            formatMySQLDateTime(ret.date),
            ret.notes || null,
            JSON.stringify(ret.items || []),
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_returns (tenant_id, business_type, id, sale_id, total_refund, action, processed_by, date, notes, items_json)`,
          `ON DUPLICATE KEY UPDATE
            total_refund = VALUES(total_refund), action = VALUES(action), processed_by = VALUES(processed_by),
            date = VALUES(date), notes = VALUES(notes), items_json = VALUES(items_json)`,
          retRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_returns WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 11. Sync Attendance (Batch)
    const attendanceList = Array.isArray(data.attendanceRecords) ? data.attendanceRecords : data.attendance;
    if (Array.isArray(attendanceList)) {
      const validAttIds = attendanceList.map((a: any) => a?.id).filter(Boolean);
      if (validAttIds.length > 0) {
        await conn.query(`DELETE FROM nexus_attendance WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validAttIds]);
        const attRows = attendanceList
          .filter((att: any) => att?.id)
          .map((att: any) => [
            finalTenantId,
            bType,
            att.id,
            att.employeeId || att.userId || '',
            att.employeeName || '',
            formatMySQLDate(att.date) || new Date().toISOString().split('T')[0],
            att.checkIn ? String(att.checkIn).slice(0, 64) : (att.signInTime ? String(att.signInTime).slice(0, 64) : null),
            att.checkOut ? String(att.checkOut).slice(0, 64) : (att.signOutTime ? String(att.signOutTime).slice(0, 64) : null),
            att.status || 'PRESENT',
            att.notes || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_attendance (tenant_id, business_type, id, employee_id, employee_name, date, check_in, check_out, status, notes)`,
          `ON DUPLICATE KEY UPDATE
            employee_name = VALUES(employee_name), date = VALUES(date), check_in = VALUES(check_in),
            check_out = VALUES(check_out), status = VALUES(status), notes = VALUES(notes)`,
          attRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_attendance WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 12. Sync Payroll (Batch)
    const payrollList = Array.isArray(data.payrollRecords) ? data.payrollRecords : data.payroll;
    if (Array.isArray(payrollList)) {
      const validPayIds = payrollList.map((p: any) => p?.id).filter(Boolean);
      if (validPayIds.length > 0) {
        await conn.query(`DELETE FROM nexus_payroll WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validPayIds]);
        const payRows = payrollList
          .filter((pay: any) => pay?.id)
          .map((pay: any) => [
            finalTenantId,
            bType,
            pay.id,
            pay.employeeId || '',
            pay.employeeName || '',
            pay.monthYear || '2026-08',
            safeNumber(pay.basicSalary, 0),
            safeNumber(pay.allowances, 0),
            safeNumber(pay.deductions, 0),
            safeNumber(pay.netSalary, 0),
            pay.paymentStatus || 'PAID',
            formatMySQLDateTime(pay.paymentDate),
            pay.notes || null,
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_payroll (
            tenant_id, business_type, id, employee_id, employee_name, month_year, basic_salary, allowances, deductions, net_salary, payment_status, payment_date, notes
          )`,
          `ON DUPLICATE KEY UPDATE
            employee_name = VALUES(employee_name), month_year = VALUES(month_year), basic_salary = VALUES(basic_salary),
            allowances = VALUES(allowances), deductions = VALUES(deductions), net_salary = VALUES(net_salary),
            payment_status = VALUES(payment_status), payment_date = VALUES(payment_date), notes = VALUES(notes)`,
          payRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_payroll WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 13. Sync Stock Adjustments (Batch)
    if (Array.isArray(data.stockAdjustments)) {
      const validAdjIds = data.stockAdjustments.map((a: any) => a?.id).filter(Boolean);
      if (validAdjIds.length > 0) {
        await conn.query(`DELETE FROM nexus_stock_adjustments WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validAdjIds]);
        const adjRows = data.stockAdjustments
          .filter((adj: any) => adj?.id)
          .map((adj: any) => [
            finalTenantId,
            bType,
            adj.id,
            adj.productId || '',
            adj.productName || 'Product',
            adj.sku || null,
            adj.type || 'DAMAGED',
            adj.customReason || null,
            adj.direction || 'DECREASE',
            safeNumber(adj.quantity, 0),
            safeNumber(adj.previousStock, 0),
            safeNumber(adj.newStock, 0),
            formatMySQLDateTime(adj.date),
            adj.adjustedBy || null,
            adj.notes || null,
            safeNumber(adj.costImpact, 0),
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_stock_adjustments (
            tenant_id, business_type, id, product_id, product_name, sku, type, custom_reason, direction, quantity, previous_stock, new_stock, date, adjusted_by, notes, cost_impact
          )`,
          `ON DUPLICATE KEY UPDATE
            product_name = VALUES(product_name), sku = VALUES(sku), type = VALUES(type), custom_reason = VALUES(custom_reason),
            direction = VALUES(direction), quantity = VALUES(quantity), previous_stock = VALUES(previous_stock),
            new_stock = VALUES(new_stock), date = VALUES(date), adjusted_by = VALUES(adjusted_by),
            notes = VALUES(notes), cost_impact = VALUES(cost_impact)`,
          adjRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_stock_adjustments WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    // 14. Sync Logs (Batch — capped at 300 most recent per sync)
    if (Array.isArray(data.logs)) {
      if (data.logs.length === 0) {
        await conn.query(`DELETE FROM nexus_logs WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      } else {
        const logRows = data.logs.slice(0, 300).map((log: any) => [
          finalTenantId,
          bType,
          log.id || `log_${Math.random().toString(36).slice(2, 11)}`,
          log.action || log.type || 'SYSTEM',
          log.type || 'SYSTEM',
          log.description || log.details || '',
          log.userId || null,
          log.userName || null,
          formatMySQLDateTime(log.timestamp),
        ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_logs (tenant_id, business_type, id, action, type, details, user_id, user_name, timestamp)`,
          `ON DUPLICATE KEY UPDATE action = VALUES(action), type = VALUES(type), details = VALUES(details)`,
          logRows
        );
      }
    }

    // 15. Sync Tenant-Scoped Settings (NEVER overwrite 'global_config' from tenant sync!)
    if (data.settings) {
      const settingsJson = JSON.stringify({ ...data.settings, businessType: bType, tenantId: finalTenantId });
      await conn.query(
        `INSERT INTO nexus_settings (id, settings_json, updated_at)
         VALUES (?, ?, NOW())
         ON DUPLICATE KEY UPDATE settings_json = VALUES(settings_json), updated_at = NOW()`,
        [getSettingsConfigKey(bType, finalTenantId), settingsJson]
      );
    }

    // 16. Sync Images (Batch)
    const imageRows: any[][] = [];
    const validImageIds: string[] = [];

    if (Array.isArray(data.products)) {
      for (const p of data.products) {
        const rawImg = p?.imageUrl || p?.image;
        if (rawImg && typeof rawImg === 'string' && rawImg.length > 5) {
          const imgId = `img_prod_${p.id}`;
          validImageIds.push(imgId);
          const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
          const fileName = `${(p.sku || p.name || p.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
          imageRows.push([finalTenantId, bType, imgId, p.name || 'Product Image', 'PRODUCT', p.id, fileName, mimeType, sizeKb, '300x300', rawImg, rawImg]);
        }
      }
    }

    if (Array.isArray(data.users)) {
      for (const u of data.users) {
        const rawImg = u?.profileImage;
        if (rawImg && typeof rawImg === 'string' && rawImg.length > 5) {
          const imgId = `img_user_${u.id}`;
          validImageIds.push(imgId);
          const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
          const fileName = `${(u.username || u.name || u.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_avatar.jpg`;
          imageRows.push([finalTenantId, bType, imgId, u.name || u.username || 'User Profile', 'USER', u.id, fileName, mimeType, sizeKb, '200x200', rawImg, rawImg]);
        }
      }
    }

    if (data.settings?.logoUrl && typeof data.settings.logoUrl === 'string' && data.settings.logoUrl.length > 5) {
      const imgId = 'img_store_logo';
      validImageIds.push(imgId);
      const rawImg = data.settings.logoUrl;
      const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
      const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
      imageRows.push([
        finalTenantId,
        bType,
        imgId,
        data.settings.storeName ? `${data.settings.storeName} Logo` : 'Store Logo',
        'STORE_LOGO',
        getSettingsConfigKey(bType, finalTenantId),
        'store_logo.png',
        mimeType,
        sizeKb,
        '400x400',
        rawImg,
        rawImg,
      ]);
    }

    if (validImageIds.length > 0) {
      await batchUpsert(
        conn,
        `INSERT INTO nexus_images (tenant_id, business_type, id, title, entity_type, entity_id, file_name, mime_type, file_size_kb, dimensions, image_data, thumbnail_data)`,
        `ON DUPLICATE KEY UPDATE
          title = VALUES(title), entity_id = VALUES(entity_id), file_name = VALUES(file_name),
          mime_type = VALUES(mime_type), file_size_kb = VALUES(file_size_kb),
          image_data = VALUES(image_data), thumbnail_data = VALUES(thumbnail_data), updated_at = NOW()`,
        imageRows,
        50
      );
      await conn.query(`DELETE FROM nexus_images WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validImageIds]);
    } else {
      await conn.query(`DELETE FROM nexus_images WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
    }

    // 17. Sync Customer Complaints (Batch)
    if (Array.isArray(data.customerComplaints)) {
      const validComplaintIds = data.customerComplaints.map((c: any) => c?.id).filter(Boolean);
      if (validComplaintIds.length > 0) {
        await conn.query(`DELETE FROM nexus_customer_complaints WHERE tenant_id = ? AND business_type = ? AND id NOT IN (?)`, [finalTenantId, bType, validComplaintIds]);
        const compRows = data.customerComplaints
          .filter((comp: any) => comp?.id)
          .map((comp: any) => [
            finalTenantId,
            bType,
            comp.id,
            comp.type || 'COMPLAINT',
            comp.sourceType || 'CUSTOMER',
            comp.customerName || 'Anonymous',
            comp.customerId || null,
            comp.customerPhone || null,
            comp.targetRole || null,
            comp.targetUserId || null,
            comp.targetUserName || null,
            comp.washerStaffName || null,
            comp.washerStaffId || null,
            comp.incidentType || 'General',
            comp.description || '',
            comp.vehiclePlateNumber || null,
            formatMySQLDateTime(comp.dateTime),
            comp.severity || 'MEDIUM',
            comp.status || 'PENDING',
            comp.resolutionNotes || null,
            comp.resolvedAt ? formatMySQLDateTime(comp.resolvedAt) : null,
            comp.resolvedBy || null,
            formatMySQLDateTime(comp.createdAt),
          ]);
        await batchUpsert(
          conn,
          `INSERT INTO nexus_customer_complaints (
            tenant_id, business_type, id, type, source_type, customer_name, customer_id, customer_phone,
            target_role, target_user_id, target_user_name, washer_staff_name, washer_staff_id,
            incident_type, description, vehicle_plate_number, date_time, severity, status,
            resolution_notes, resolved_at, resolved_by, created_at
          )`,
          `ON DUPLICATE KEY UPDATE
            type = VALUES(type), source_type = VALUES(source_type), customer_name = VALUES(customer_name),
            customer_id = VALUES(customer_id), customer_phone = VALUES(customer_phone), target_role = VALUES(target_role),
            target_user_id = VALUES(target_user_id), target_user_name = VALUES(target_user_name),
            washer_staff_name = VALUES(washer_staff_name), washer_staff_id = VALUES(washer_staff_id),
            incident_type = VALUES(incident_type), description = VALUES(description),
            vehicle_plate_number = VALUES(vehicle_plate_number), date_time = VALUES(date_time),
            severity = VALUES(severity), status = VALUES(status), resolution_notes = VALUES(resolution_notes),
            resolved_at = VALUES(resolved_at), resolved_by = VALUES(resolved_by)`,
          compRows
        );
      } else {
        await conn.query(`DELETE FROM nexus_customer_complaints WHERE tenant_id = ? AND business_type = ?`, [finalTenantId, bType]);
      }
    }

    await conn.commit();
  } catch (err: any) {
    await conn.rollback().catch(() => {});
    console.warn('[MySQL Sync] Transaction rolled back:', err.message);
  } finally {
    conn.release();
  }
}

/**
 * Tests connection to MySQL with given or current configuration
 */
export async function testMySQLConnection(config?: Partial<MySQLConfig>): Promise<{ success: boolean; message: string; version?: string }> {
  const testConfig: MySQLConfig = {
    ...currentConfig,
    ...(config || {}),
  };

  try {
    const sslOption = testConfig.ssl ? { rejectUnauthorized: false } : undefined;
    const conn = await mysql.createConnection({
      host: testConfig.host,
      port: testConfig.port,
      user: testConfig.user,
      password: testConfig.password,
      charset: 'utf8mb4',
      connectTimeout: 5000,
      ...(sslOption ? { ssl: sslOption } : {}),
    });

    const [rows]: any = await conn.query('SELECT VERSION() as version');
    const version = rows && rows[0] ? rows[0].version : 'Unknown';
    await conn.end();

    return {
      success: true,
      message: `Successfully connected to MySQL server (${version}) at ${testConfig.host}:${testConfig.port}`,
      version,
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || `Failed to connect to MySQL on ${testConfig.host}:${testConfig.port}`,
    };
  }
}

/**
 * Updates MySQL configuration, saves to file, and reconnects
 */
export async function updateMySQLConfig(newConfig: Partial<MySQLConfig>): Promise<MySQLStatus> {
  if (pool) {
    try {
      await pool.end();
    } catch {
      // Ignore cleanup error
    }
    pool = null;
  }

  currentConfig = {
    ...currentConfig,
    ...newConfig,
  };

  saveConfigToFile(currentConfig);
  await getMySQLPool(currentConfig);
  return getMySQLStatus();
}

/**
 * Returns current status and record counts of MySQL connection
 */
export async function getMySQLStatus(tenantId?: string, bType?: string): Promise<MySQLStatus> {
  let tableCount = 0;
  const recordCounts = {
    products: 0,
    sales: 0,
    customers: 0,
    expenses: 0,
    users: 0,
    logs: 0,
    images: 0,
    complaints: 0,
  };

  const activePool = pool || (await getMySQLPool());
  const normalizedTenant = tenantId ? normalizeTenantId(tenantId) : null;
  const filterWhere = normalizedTenant
    ? (bType ? ' WHERE tenant_id = ? AND business_type = ?' : ' WHERE tenant_id = ?')
    : (bType ? ' WHERE business_type = ?' : '');
  const filterParams = normalizedTenant
    ? (bType ? [normalizedTenant, bType] : [normalizedTenant])
    : (bType ? [bType] : []);

  if (activePool) {
    try {
      const safeCount = async (sql: string, params: any[] = []): Promise<number> => {
        try {
          const [rows]: any = await activePool.query(sql, params);
          return Number(rows?.[0]?.count || 0);
        } catch {
          return 0;
        }
      };

      const [tCount, pCount, sCount, cCount, eCount, uCount, lCount, imgCount, cmpCount] = await Promise.all([
        safeCount("SELECT COUNT(*) as count FROM information_schema.tables WHERE table_schema = ?", [currentConfig.database]),
        safeCount(`SELECT COUNT(*) as count FROM nexus_products${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_sales${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_customers${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_expenses${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_users${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_logs${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_images${filterWhere}`, filterParams),
        safeCount(`SELECT COUNT(*) as count FROM nexus_customer_complaints${filterWhere}`, filterParams),
      ]);

      tableCount = tCount;
      recordCounts.products = pCount;
      recordCounts.sales = sCount;
      recordCounts.customers = cCount;
      recordCounts.expenses = eCount;
      recordCounts.users = uCount;
      recordCounts.logs = lCount;
      recordCounts.images = imgCount;
      recordCounts.complaints = cmpCount;

      isConnected = true;
      connectionError = null;
    } catch (err: any) {
      isConnected = false;
      connectionError = err.message;
    }
  }

  return {
    connected: isConnected,
    driver: 'mysql2 (MySQL 8 / MariaDB / XAMPP)',
    host: currentConfig.host,
    port: currentConfig.port,
    user: currentConfig.user,
    database: currentConfig.database,
    tableCount,
    recordCounts,
    lastSync: lastSyncTimestamp,
    message: isConnected
      ? `Connected to MySQL database '${currentConfig.database}' on ${currentConfig.host}:${currentConfig.port} (Auto-Sync Active)`
      : connectionError || 'Disconnected from MySQL server. Auto-reconnecting in background...',
    error: connectionError || undefined,
  };
}

/**
 * Generates a complete standalone SQL file content ready to be imported into phpMyAdmin
 */
export function generateSQLDump(storeData?: any, bType: string = 'RETAIL', tenantId: string = DEFAULT_MYSQL_TENANT_ID): string {
  const dbName = currentConfig.database || 'nexus_pos';
  const timestamp = new Date().toISOString();
  const finalBType = (storeData?.settings?.businessType || bType || 'RETAIL').toString().toUpperCase();
  const finalTenantId = normalizeTenantId(tenantId || storeData?.settings?.tenantId);

  let sql = `-- =======================================================
-- NEXUS POS SYSTEM - MySQL Database Schema & Full Data Dump
-- Target Server: XAMPP / MariaDB / MySQL 5.7+ / MySQL 8.0+
-- Generated At: ${timestamp}
-- Web Interface: http://localhost/phpmyadmin
-- =======================================================

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: \`${dbName}\`
--
CREATE DATABASE IF NOT EXISTS \`${dbName}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE \`${dbName}\`;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_system_store\`
--
CREATE TABLE IF NOT EXISTS \`nexus_system_store\` (
  \`id\` varchar(160) NOT NULL,
  \`payload\` longtext NOT NULL,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_users\`
--
CREATE TABLE IF NOT EXISTS \`nexus_users\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`username\` varchar(100) NOT NULL,
  \`name\` varchar(255) NOT NULL,
  \`role\` varchar(50) NOT NULL,
  \`pin\` varchar(20) DEFAULT NULL,
  \`password\` varchar(255) DEFAULT NULL,
  \`active\` tinyint(1) DEFAULT 1,
  \`requires_password_change\` tinyint(1) DEFAULT 0,
  \`permissions_json\` longtext,
  \`profile_image\` longtext,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`idx_user_username\` (\`username\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_categories\`
--
CREATE TABLE IF NOT EXISTS \`nexus_categories\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`name\` varchar(255) NOT NULL,
  \`color\` varchar(50) DEFAULT NULL,
  \`icon\` varchar(50) DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_units\`
--
CREATE TABLE IF NOT EXISTS \`nexus_units\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`name\` varchar(100) NOT NULL,
  \`symbol\` varchar(50) DEFAULT NULL,
  \`ratio\` decimal(10,4) DEFAULT 1.0000,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_products\`
--
CREATE TABLE IF NOT EXISTS \`nexus_products\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`name\` varchar(255) NOT NULL,
  \`barcode\` varchar(100) DEFAULT NULL,
  \`sku\` varchar(100) DEFAULT NULL,
  \`category_id\` varchar(64) DEFAULT NULL,
  \`buy_price\` decimal(15,2) DEFAULT 0.00,
  \`price\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`stock\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`open_balance\` decimal(15,2) DEFAULT 0.00,
  \`min_stock\` decimal(15,2) DEFAULT 5.00,
  \`max_stock\` decimal(15,2) DEFAULT 100.00,
  \`unit\` varchar(50) DEFAULT 'pcs',
  \`track_stock\` tinyint(1) DEFAULT 1,
  \`is_available\` tinyint(1) DEFAULT 1,
  \`allow_decimal\` tinyint(1) DEFAULT 0,
  \`requires_prescription\` tinyint(1) DEFAULT 0,
  \`expire_date\` date DEFAULT NULL,
  \`supplier\` varchar(255) DEFAULT NULL,
  \`supplier_contact\` varchar(100) DEFAULT NULL,
  \`image\` longtext DEFAULT NULL,
  \`description\` text DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`barcode\` (\`barcode\`),
  KEY \`sku\` (\`sku\`),
  KEY \`category_id\` (\`category_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_batches\`
--
CREATE TABLE IF NOT EXISTS \`nexus_batches\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`product_id\` varchar(64) NOT NULL,
  \`batch_number\` varchar(100) NOT NULL,
  \`quantity\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`expiry_date\` date DEFAULT NULL,
  \`manufacturing_date\` date DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`product_id\` (\`product_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_customers\`
--
CREATE TABLE IF NOT EXISTS \`nexus_customers\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`name\` varchar(255) NOT NULL,
  \`phone\` varchar(50) DEFAULT NULL,
  \`email\` varchar(150) DEFAULT NULL,
  \`address\` text DEFAULT NULL,
  \`balance\` decimal(15,2) DEFAULT 0.00,
  \`total_spent\` decimal(15,2) DEFAULT 0.00,
  \`loyalty_points\` int DEFAULT 0,
  \`tin_number\` varchar(50) DEFAULT NULL,
  \`nida_number\` varchar(50) DEFAULT NULL,
  \`customer_business_type\` varchar(100) DEFAULT NULL,
  \`borrower_status\` varchar(50) DEFAULT 'ACTIVE',
  \`gender\` varchar(20) DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`phone\` (\`phone\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_sales\`
--
CREATE TABLE IF NOT EXISTS \`nexus_sales\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`invoice_number\` varchar(100) DEFAULT NULL,
  \`customer_id\` varchar(64) DEFAULT NULL,
  \`customer_name\` varchar(255) DEFAULT NULL,
  \`total_amount\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`amount_tendered\` decimal(15,2) DEFAULT 0.00,
  \`change_amount\` decimal(15,2) DEFAULT 0.00,
  \`refunded_amount\` decimal(15,2) DEFAULT 0.00,
  \`credit_applied\` decimal(15,2) DEFAULT 0.00,
  \`payment_method\` varchar(50) DEFAULT 'CASH',
  \`payment_channel\` varchar(50) DEFAULT NULL,
  \`status\` varchar(50) DEFAULT 'COMPLETED',
  \`is_debt\` tinyint(1) DEFAULT 0,
  \`is_loan\` tinyint(1) DEFAULT 0,
  \`dining_option\` varchar(50) DEFAULT NULL,
  \`table_number\` varchar(50) DEFAULT NULL,
  \`cashier_name\` varchar(255) DEFAULT NULL,
  \`date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`items_json\` longtext,
  \`debt_payments_json\` longtext,
  \`notes\` text DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`invoice_number\` (\`invoice_number\`),
  KEY \`customer_id\` (\`customer_id\`),
  KEY \`date\` (\`date\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_sale_items\`
--
CREATE TABLE IF NOT EXISTS \`nexus_sale_items\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`sale_id\` varchar(64) NOT NULL,
  \`product_id\` varchar(64) NOT NULL,
  \`product_name\` varchar(255) NOT NULL,
  \`quantity\` decimal(15,2) NOT NULL DEFAULT 1.00,
  \`price_at_sale\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`discount\` decimal(15,2) DEFAULT 0.00,
  \`total_line_price\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`sale_date\` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`sale_id\` (\`sale_id\`),
  KEY \`product_id\` (\`product_id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_expenses\`
--
CREATE TABLE IF NOT EXISTS \`nexus_expenses\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`title\` varchar(255) NOT NULL,
  \`amount\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`category_id\` varchar(64) DEFAULT NULL,
  \`date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`description\` text DEFAULT NULL,
  \`recipient\` varchar(255) DEFAULT NULL,
  \`paid_by\` varchar(255) DEFAULT NULL,
  \`reference\` varchar(100) DEFAULT NULL,
  \`recorded_by\` varchar(255) DEFAULT NULL,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`date\` (\`date\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_suppliers\`
--
CREATE TABLE IF NOT EXISTS \`nexus_suppliers\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`name\` varchar(255) NOT NULL,
  \`contact_person\` varchar(255) DEFAULT NULL,
  \`phone\` varchar(50) DEFAULT NULL,
  \`email\` varchar(150) DEFAULT NULL,
  \`address\` text DEFAULT NULL,
  \`balance\` decimal(15,2) DEFAULT 0.00,
  \`notes\` text DEFAULT NULL,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_purchase_orders\`
--
CREATE TABLE IF NOT EXISTS \`nexus_purchase_orders\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`po_number\` varchar(100) NOT NULL,
  \`supplier_id\` varchar(64) NOT NULL,
  \`supplier_name\` varchar(255) NOT NULL,
  \`total_cost\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`status\` varchar(50) DEFAULT 'PENDING',
  \`date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`expected_date\` date DEFAULT NULL,
  \`items_json\` longtext,
  \`notes\` text DEFAULT NULL,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_returns\`
--
CREATE TABLE IF NOT EXISTS \`nexus_returns\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`sale_id\` varchar(64) NOT NULL,
  \`total_refund\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`action\` varchar(50) DEFAULT 'REFUND',
  \`processed_by\` varchar(255) DEFAULT NULL,
  \`date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`notes\` text DEFAULT NULL,
  \`items_json\` longtext,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_attendance\`
--
CREATE TABLE IF NOT EXISTS \`nexus_attendance\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`employee_id\` varchar(64) NOT NULL,
  \`employee_name\` varchar(255) NOT NULL,
  \`date\` date NOT NULL,
  \`check_in\` varchar(64) DEFAULT NULL,
  \`check_out\` varchar(64) DEFAULT NULL,
  \`status\` varchar(50) DEFAULT 'PRESENT',
  \`notes\` text DEFAULT NULL,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_payroll\`
--
CREATE TABLE IF NOT EXISTS \`nexus_payroll\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`employee_id\` varchar(64) NOT NULL,
  \`employee_name\` varchar(255) NOT NULL,
  \`month_year\` varchar(50) NOT NULL,
  \`basic_salary\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`allowances\` decimal(15,2) DEFAULT 0.00,
  \`deductions\` decimal(15,2) DEFAULT 0.00,
  \`net_salary\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`payment_status\` varchar(50) DEFAULT 'PAID',
  \`payment_date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`notes\` text DEFAULT NULL,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_stock_adjustments\`
--
CREATE TABLE IF NOT EXISTS \`nexus_stock_adjustments\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`product_id\` varchar(64) NOT NULL,
  \`product_name\` varchar(255) NOT NULL,
  \`sku\` varchar(100) DEFAULT NULL,
  \`type\` varchar(50) NOT NULL,
  \`custom_reason\` varchar(255) DEFAULT NULL,
  \`direction\` varchar(20) DEFAULT 'INCREASE',
  \`quantity\` decimal(15,2) NOT NULL DEFAULT 0.00,
  \`previous_stock\` decimal(15,2) DEFAULT 0.00,
  \`new_stock\` decimal(15,2) DEFAULT 0.00,
  \`date\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`adjusted_by\` varchar(255) DEFAULT NULL,
  \`notes\` text DEFAULT NULL,
  \`cost_impact\` decimal(15,2) DEFAULT 0.00,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_logs\`
--
CREATE TABLE IF NOT EXISTS \`nexus_logs\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`action\` varchar(100) NOT NULL,
  \`type\` varchar(50) DEFAULT 'SYSTEM',
  \`details\` text,
  \`user_id\` varchar(64) DEFAULT NULL,
  \`user_name\` varchar(255) DEFAULT NULL,
  \`timestamp\` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`timestamp\` (\`timestamp\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_settings\`
--
CREATE TABLE IF NOT EXISTS \`nexus_settings\` (
  \`id\` varchar(160) NOT NULL,
  \`settings_json\` longtext NOT NULL,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_images\`
--
CREATE TABLE IF NOT EXISTS \`nexus_images\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'RETAIL',
  \`id\` varchar(64) NOT NULL,
  \`title\` varchar(255) NOT NULL,
  \`entity_type\` varchar(50) NOT NULL DEFAULT 'GENERAL',
  \`entity_id\` varchar(64) DEFAULT NULL,
  \`file_name\` varchar(255) NOT NULL,
  \`mime_type\` varchar(100) NOT NULL DEFAULT 'image/jpeg',
  \`file_size_kb\` decimal(10,2) DEFAULT 0.00,
  \`dimensions\` varchar(50) DEFAULT NULL,
  \`image_data\` longtext NOT NULL,
  \`thumbnail_data\` longtext DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`entity_type\` (\`entity_type\`, \`entity_id\`),
  KEY \`created_at\` (\`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table \`nexus_customer_complaints\`
--
CREATE TABLE IF NOT EXISTS \`nexus_customer_complaints\` (
  \`tenant_id\` varchar(64) NOT NULL DEFAULT 'default',
  \`business_type\` varchar(50) NOT NULL DEFAULT 'CAR_WASH',
  \`id\` varchar(64) NOT NULL,
  \`type\` varchar(50) NOT NULL DEFAULT 'COMPLAINT',
  \`source_type\` varchar(50) NOT NULL DEFAULT 'CUSTOMER',
  \`customer_name\` varchar(255) NOT NULL,
  \`customer_id\` varchar(64) DEFAULT NULL,
  \`customer_phone\` varchar(50) DEFAULT NULL,
  \`target_role\` varchar(50) DEFAULT NULL,
  \`target_user_id\` varchar(64) DEFAULT NULL,
  \`target_user_name\` varchar(255) DEFAULT NULL,
  \`washer_staff_name\` varchar(255) DEFAULT NULL,
  \`washer_staff_id\` varchar(64) DEFAULT NULL,
  \`incident_type\` varchar(255) NOT NULL,
  \`description\` text NOT NULL,
  \`vehicle_plate_number\` varchar(50) DEFAULT NULL,
  \`date_time\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`severity\` varchar(50) DEFAULT 'MEDIUM',
  \`status\` varchar(50) DEFAULT 'PENDING',
  \`resolution_notes\` text DEFAULT NULL,
  \`resolved_at\` datetime DEFAULT NULL,
  \`resolved_by\` varchar(255) DEFAULT NULL,
  \`created_at\` datetime DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`, \`business_type\`, \`tenant_id\`),
  KEY \`idx_tenant_business\` (\`tenant_id\`, \`business_type\`),
  KEY \`idx_comp_type\` (\`type\`),
  KEY \`idx_comp_status\` (\`status\`),
  KEY \`idx_comp_datetime\` (\`date_time\`),
  KEY \`idx_comp_business\` (\`business_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

  if (storeData && typeof storeData === 'object') {
    function esc(val: any): string {
      if (val === null || val === undefined) return 'NULL';
      if (typeof val === 'number') return isNaN(val) ? '0' : String(val);
      if (typeof val === 'boolean') return val ? '1' : '0';
      const str = String(val);
      return "'" + str.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r') + "'";
    }

    // Dump Categories
    if (Array.isArray(storeData.categories) && storeData.categories.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_categories\`\n`;
      for (const cat of storeData.categories) {
        if (!cat.id && !cat.name) continue;
        sql += `INSERT INTO \`nexus_categories\` (\`tenant_id\`, \`business_type\`, \`id\`, \`name\`, \`color\`, \`icon\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(cat.id)}, ${esc(cat.name)}, ${esc(cat.color)}, ${esc(cat.icon)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`);\n`;
      }
    }

    // Dump Units
    if (Array.isArray(storeData.units) && storeData.units.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_units\`\n`;
      for (const u of storeData.units) {
        if (!u.id && !u.name) continue;
        sql += `INSERT INTO \`nexus_units\` (\`tenant_id\`, \`business_type\`, \`id\`, \`name\`, \`symbol\`, \`ratio\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(u.id)}, ${esc(u.name)}, ${esc(u.symbol || u.name)}, ${safeNumber(u.ratio, 1)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`);\n`;
      }
    }

    // Dump Products & Batches
    if (Array.isArray(storeData.products) && storeData.products.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_products\`\n`;
      for (const p of storeData.products) {
        if (!p.id && !p.name) continue;
        const expireDate = formatMySQLDate(p.expiryDate || p.expireDate);
        const rawImg = p.imageUrl || p.image || null;
        sql += `INSERT INTO \`nexus_products\` (\`tenant_id\`, \`business_type\`, \`id\`, \`name\`, \`barcode\`, \`sku\`, \`category_id\`, \`buy_price\`, \`price\`, \`stock\`, \`open_balance\`, \`min_stock\`, \`unit\`, \`track_stock\`, \`is_available\`, \`allow_decimal\`, \`requires_prescription\`, \`expire_date\`, \`supplier\`, \`supplier_contact\`, \`image\`, \`description\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(p.id)}, ${esc(p.name)}, ${esc(p.barcode)}, ${esc(p.sku)}, ${esc(p.categoryId)}, ${safeNumber(p.buyingPrice ?? p.buyPrice, 0)}, ${safeNumber(p.price, 0)}, ${safeNumber(p.stock, 0)}, ${safeNumber(p.openBalance, 0)}, ${safeNumber(p.lowStockThreshold ?? p.minStock, 5)}, ${esc(p.unit || 'pcs')}, ${p.trackStock !== false ? 1 : 0}, ${p.isAvailable !== false ? 1 : 0}, ${p.allowDecimal ? 1 : 0}, ${p.requiresPrescription ? 1 : 0}, ${expireDate ? esc(expireDate) : 'NULL'}, ${esc(p.supplier)}, ${esc(p.supplierContact)}, ${esc(rawImg)}, ${esc(p.description)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`), \`image\`=VALUES(\`image\`), \`stock\`=VALUES(\`stock\`);\n`;

        if (Array.isArray(p.batches) && p.batches.length > 0) {
          for (const b of p.batches) {
            sql += `INSERT INTO \`nexus_batches\` (\`tenant_id\`, \`business_type\`, \`id\`, \`product_id\`, \`batch_number\`, \`quantity\`, \`expiry_date\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(b.id || `${p.id}_${b.batchNumber || 'B1'}`)}, ${esc(p.id)}, ${esc(b.batchNumber || 'BATCH-1')}, ${safeNumber(b.stock ?? b.quantity, 0)}, ${formatMySQLDate(b.expiryDate || b.expireDate) ? esc(formatMySQLDate(b.expiryDate || b.expireDate)) : 'NULL'}) ON DUPLICATE KEY UPDATE \`quantity\`=VALUES(\`quantity\`);\n`;
          }
        }
      }
    }

    // Dump Customers
    if (Array.isArray(storeData.customers) && storeData.customers.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_customers\`\n`;
      for (const c of storeData.customers) {
        if (!c.id && !c.name) continue;
        sql += `INSERT INTO \`nexus_customers\` (\`tenant_id\`, \`business_type\`, \`id\`, \`name\`, \`phone\`, \`email\`, \`address\`, \`balance\`, \`total_spent\`, \`loyalty_points\`, \`tin_number\`, \`nida_number\`, \`customer_business_type\`, \`borrower_status\`, \`gender\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(c.id)}, ${esc(c.name)}, ${esc(c.phone)}, ${esc(c.email)}, ${esc(c.residentialAddress || c.address)}, ${safeNumber(c.balance, 0)}, ${safeNumber(c.totalSpent, 0)}, ${parseInt(c.loyaltyPoints, 10) || 0}, ${esc(c.tinNumber)}, ${esc(c.nidaNumber)}, ${esc(c.businessType)}, ${esc(c.borrowerStatus || 'ACTIVE')}, ${esc(c.gender)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`);\n`;
      }
    }

    // Dump Users
    if (Array.isArray(storeData.users) && storeData.users.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_users\`\n`;
      for (const u of storeData.users) {
        if (!u.id && !u.username) continue;
        const perms = u.permissions ? JSON.stringify(u.permissions) : null;
        sql += `INSERT INTO \`nexus_users\` (\`tenant_id\`, \`business_type\`, \`id\`, \`username\`, \`name\`, \`role\`, \`pin\`, \`password\`, \`active\`, \`requires_password_change\`, \`permissions_json\`, \`profile_image\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(u.id)}, ${esc(u.username)}, ${esc(u.name || u.username)}, ${esc(u.role || 'CASHIER')}, ${esc(u.pin)}, ${esc(u.password)}, ${u.active !== false ? 1 : 0}, ${u.requiresPasswordChange ? 1 : 0}, ${esc(perms)}, ${esc(u.profileImage)}) ON DUPLICATE KEY UPDATE \`name\`=VALUES(\`name\`), \`profile_image\`=VALUES(\`profile_image\`);\n`;
      }
    }

    // Dump Sales & Sale Items
    if (Array.isArray(storeData.sales) && storeData.sales.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_sales\`\n`;
      for (const s of storeData.sales) {
        if (!s.id) continue;
        const formattedDate = formatMySQLDateTime(s.date);
        const itemsJson = typeof s.items === 'object' ? JSON.stringify(s.items) : (s.items || '[]');
        const debtJson = s.debtPayments ? JSON.stringify(s.debtPayments) : null;
        sql += `INSERT INTO \`nexus_sales\` (\`tenant_id\`, \`business_type\`, \`id\`, \`invoice_number\`, \`customer_id\`, \`customer_name\`, \`total_amount\`, \`amount_tendered\`, \`change_amount\`, \`refunded_amount\`, \`credit_applied\`, \`payment_method\`, \`payment_channel\`, \`status\`, \`is_debt\`, \`is_loan\`, \`dining_option\`, \`table_number\`, \`cashier_name\`, \`date\`, \`items_json\`, \`debt_payments_json\`, \`notes\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(s.id)}, ${esc(s.invoiceNumber || s.id)}, ${esc(s.customerId)}, ${esc(s.customerName)}, ${safeNumber(s.totalAmount ?? s.total, 0)}, ${safeNumber(s.amountTendered, 0)}, ${safeNumber(s.change ?? s.changeAmount, 0)}, ${safeNumber(s.refundedAmount, 0)}, ${safeNumber(s.creditApplied, 0)}, ${esc(s.paymentMethod || 'CASH')}, ${esc(s.paymentChannel)}, ${esc(s.status || 'COMPLETED')}, ${s.isDebt ? 1 : 0}, ${s.isLoan ? 1 : 0}, ${esc(s.diningOption)}, ${esc(s.tableNumber)}, ${esc(s.cashierName || 'Cashier')}, ${esc(formattedDate)}, ${esc(itemsJson)}, ${esc(debtJson)}, ${esc(s.notes)}) ON DUPLICATE KEY UPDATE \`total_amount\`=VALUES(\`total_amount\`);\n`;

        if (Array.isArray(s.items)) {
          for (let i = 0; i < s.items.length; i++) {
            const item = s.items[i];
            const itemId = `${s.id}_item_${i}_${item.productId || i}`;
            const qty = safeNumber(item.quantity, 1);
            const priceAtSale = safeNumber(item.priceAtSale ?? item.price, 0);
            const discount = safeNumber(item.discount, 0);
            const lineTotal = qty * priceAtSale * (1 - (discount / 100));
            sql += `INSERT INTO \`nexus_sale_items\` (\`tenant_id\`, \`business_type\`, \`id\`, \`sale_id\`, \`product_id\`, \`product_name\`, \`quantity\`, \`price_at_sale\`, \`discount\`, \`total_line_price\`, \`sale_date\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(itemId)}, ${esc(s.id)}, ${esc(item.productId || 'UNKNOWN')}, ${esc(item.productName || item.name || 'Product')}, ${qty}, ${priceAtSale}, ${discount}, ${lineTotal}, ${esc(formattedDate)}) ON DUPLICATE KEY UPDATE \`quantity\`=VALUES(\`quantity\`);\n`;
          }
        }
      }
    }

    // Dump Expenses
    if (Array.isArray(storeData.expenses) && storeData.expenses.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_expenses\`\n`;
      for (const exp of storeData.expenses) {
        if (!exp.id) continue;
        sql += `INSERT INTO \`nexus_expenses\` (\`tenant_id\`, \`business_type\`, \`id\`, \`title\`, \`amount\`, \`category_id\`, \`date\`, \`description\`, \`recipient\`, \`paid_by\`, \`reference\`, \`recorded_by\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(exp.id)}, ${esc(exp.description || exp.title || 'Expense')}, ${safeNumber(exp.amount, 0)}, ${esc(exp.category)}, ${esc(formatMySQLDateTime(exp.date))}, ${esc(exp.description)}, ${esc(exp.recipient)}, ${esc(exp.paidBy)}, ${esc(exp.reference)}, ${esc(exp.recordedBy)}) ON DUPLICATE KEY UPDATE \`amount\`=VALUES(\`amount\`);\n`;
      }
    }

    // Dump Settings (strictly tenant-scoped config key)
    if (storeData.settings) {
      sql += `\n-- Dumping data for table \`nexus_settings\`\n`;
      sql += `INSERT INTO \`nexus_settings\` (\`id\`, \`settings_json\`, \`updated_at\`) VALUES (${esc(getSettingsConfigKey(finalBType, finalTenantId))}, ${esc(JSON.stringify(storeData.settings))}, NOW()) ON DUPLICATE KEY UPDATE \`settings_json\`=VALUES(\`settings_json\`), \`updated_at\`=NOW();\n`;
    }

    // Dump Customer Complaints & Suggestions
    if (Array.isArray(storeData.customerComplaints) && storeData.customerComplaints.length > 0) {
      sql += `\n-- Dumping data for table \`nexus_customer_complaints\`\n`;
      for (const comp of storeData.customerComplaints) {
        if (!comp.id) continue;
        sql += `INSERT INTO \`nexus_customer_complaints\` (\`tenant_id\`, \`business_type\`, \`id\`, \`type\`, \`source_type\`, \`customer_name\`, \`customer_id\`, \`customer_phone\`, \`target_role\`, \`target_user_id\`, \`target_user_name\`, \`washer_staff_name\`, \`washer_staff_id\`, \`incident_type\`, \`description\`, \`vehicle_plate_number\`, \`date_time\`, \`severity\`, \`status\`, \`resolution_notes\`, \`resolved_at\`, \`resolved_by\`, \`created_at\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(comp.id)}, ${esc(comp.type || 'COMPLAINT')}, ${esc(comp.sourceType || 'CUSTOMER')}, ${esc(comp.customerName)}, ${esc(comp.customerId)}, ${esc(comp.customerPhone)}, ${esc(comp.targetRole)}, ${esc(comp.targetUserId)}, ${esc(comp.targetUserName)}, ${esc(comp.washerStaffName)}, ${esc(comp.washerStaffId)}, ${esc(comp.incidentType)}, ${esc(comp.description)}, ${esc(comp.vehiclePlateNumber)}, ${esc(formatMySQLDateTime(comp.dateTime))}, ${esc(comp.severity || 'MEDIUM')}, ${esc(comp.status || 'PENDING')}, ${esc(comp.resolutionNotes)}, ${comp.resolvedAt ? esc(formatMySQLDateTime(comp.resolvedAt)) : 'NULL'}, ${esc(comp.resolvedBy)}, ${esc(formatMySQLDateTime(comp.createdAt))}) ON DUPLICATE KEY UPDATE \`status\`=VALUES(\`status\`), \`resolution_notes\`=VALUES(\`resolution_notes\`);\n`;
      }
    }

    // Dump Images (Products, User Avatars, Store Logo)
    sql += `\n-- Dumping data for table \`nexus_images\`\n`;
    if (Array.isArray(storeData.products)) {
      for (const p of storeData.products) {
        const rawImg = p.imageUrl || p.image;
        if (rawImg && typeof rawImg === 'string' && rawImg.length > 5) {
          const imgId = `img_prod_${p.id}`;
          const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
          const fileName = `${(p.sku || p.name || p.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`;
          sql += `INSERT INTO \`nexus_images\` (\`tenant_id\`, \`business_type\`, \`id\`, \`title\`, \`entity_type\`, \`entity_id\`, \`file_name\`, \`mime_type\`, \`file_size_kb\`, \`dimensions\`, \`image_data\`, \`thumbnail_data\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(imgId)}, ${esc(p.name || 'Product Image')}, 'PRODUCT', ${esc(p.id)}, ${esc(fileName)}, ${esc(mimeType)}, ${sizeKb}, '300x300', ${esc(rawImg)}, ${esc(rawImg)}) ON DUPLICATE KEY UPDATE \`image_data\`=VALUES(\`image_data\`);\n`;
        }
      }
    }
    if (Array.isArray(storeData.users)) {
      for (const u of storeData.users) {
        const rawImg = u.profileImage;
        if (rawImg && typeof rawImg === 'string' && rawImg.length > 5) {
          const imgId = `img_user_${u.id}`;
          const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
          const fileName = `${(u.username || u.name || u.id).replace(/[^a-zA-Z0-9_-]/g, '_')}_avatar.jpg`;
          sql += `INSERT INTO \`nexus_images\` (\`tenant_id\`, \`business_type\`, \`id\`, \`title\`, \`entity_type\`, \`entity_id\`, \`file_name\`, \`mime_type\`, \`file_size_kb\`, \`dimensions\`, \`image_data\`, \`thumbnail_data\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(imgId)}, ${esc(u.name || u.username || 'User Profile')}, 'USER', ${esc(u.id)}, ${esc(fileName)}, ${esc(mimeType)}, ${sizeKb}, '200x200', ${esc(rawImg)}, ${esc(rawImg)}) ON DUPLICATE KEY UPDATE \`image_data\`=VALUES(\`image_data\`);\n`;
        }
      }
    }
    if (storeData.settings?.logoUrl && typeof storeData.settings.logoUrl === 'string' && storeData.settings.logoUrl.length > 5) {
      const imgId = 'img_store_logo';
      const rawImg = storeData.settings.logoUrl;
      const mimeMatch = rawImg.match(/^data:(image\/[a-zA-Z0-9+]+);base64,/);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
      const sizeKb = Math.round(((rawImg.length * 0.75) / 1024) * 100) / 100;
      const fileName = 'store_logo.png';
      sql += `INSERT INTO \`nexus_images\` (\`tenant_id\`, \`business_type\`, \`id\`, \`title\`, \`entity_type\`, \`entity_id\`, \`file_name\`, \`mime_type\`, \`file_size_kb\`, \`dimensions\`, \`image_data\`, \`thumbnail_data\`) VALUES (${esc(finalTenantId)}, ${esc(finalBType)}, ${esc(imgId)}, ${esc(storeData.settings.storeName ? `${storeData.settings.storeName} Logo` : 'Store Logo')}, 'STORE_LOGO', ${esc(getSettingsConfigKey(finalBType, finalTenantId))}, ${esc(fileName)}, ${esc(mimeType)}, ${sizeKb}, '400x400', ${esc(rawImg)}, ${esc(rawImg)}) ON DUPLICATE KEY UPDATE \`image_data\`=VALUES(\`image_data\`);\n`;
    }

    const serialized = JSON.stringify(storeData).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    sql += `
-- --------------------------------------------------------
-- Dumping store snapshot into \`nexus_system_store\`
-- --------------------------------------------------------
INSERT INTO \`nexus_system_store\` (\`id\`, \`payload\`, \`updated_at\`)
VALUES (${esc(getSystemStoreKey(finalBType, finalTenantId))}, '${serialized}', NOW())
ON DUPLICATE KEY UPDATE \`payload\` = VALUES(\`payload\`), \`updated_at\` = NOW();
`;
  }

  sql += `
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
`;

  return sql;
}

/**
 * Safely parses MySQL/phpMyAdmin SQL value tuples (supports escaped quotes, multi-row VALUES, NULL, numbers)
 */
function parseSQLValueTuples(valuesBody: string): any[][] {
  const rows: any[][] = [];
  let i = 0;
  const len = valuesBody.length;

  const skipWs = () => {
    while (i < len && /[\s,]/.test(valuesBody[i])) i++;
  };

  while (i < len) {
    skipWs();
    if (i >= len) break;
    if (valuesBody[i] !== '(') {
      i++;
      continue;
    }
    i++; // consume '('
    const row: any[] = [];
    while (i < len) {
      while (i < len && /\s/.test(valuesBody[i])) i++;
      if (i >= len) break;
      if (valuesBody[i] === ')') {
        i++;
        break;
      }
      if (valuesBody[i] === ',') {
        i++;
        continue;
      }

      const ch = valuesBody[i];
      if (ch === "'" || ch === '"') {
        const quote = ch;
        i++;
        let str = '';
        while (i < len) {
          const c = valuesBody[i];
          if (c === '\\') {
            i++;
            if (i >= len) break;
            const escChar = valuesBody[i];
            if (escChar === 'n') str += '\n';
            else if (escChar === 'r') str += '\r';
            else if (escChar === 't') str += '\t';
            else if (escChar === '0') str += '\0';
            else str += escChar;
            i++;
          } else if (c === quote) {
            if (i + 1 < len && valuesBody[i + 1] === quote) {
              str += quote;
              i += 2;
            } else {
              i++;
              break;
            }
          } else {
            str += c;
            i++;
          }
        }
        row.push(str);
      } else {
        let token = '';
        while (i < len && valuesBody[i] !== ',' && valuesBody[i] !== ')') {
          token += valuesBody[i];
          i++;
        }
        const trimmed = token.trim();
        if (!trimmed || /^NULL$/i.test(trimmed)) {
          row.push(null);
        } else if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
          row.push(Number(trimmed));
        } else {
          row.push(trimmed);
        }
      }
    }
    if (row.length > 0) rows.push(row);
  }
  return rows;
}

/**
 * Splits a SQL script into individual top-level statements respecting quotes and comments
 */
function splitSQLStatements(sqlScript: string): string[] {
  const stmts: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  const len = sqlScript.length;

  for (let i = 0; i < len; i++) {
    const c = sqlScript[i];
    const next = i + 1 < len ? sqlScript[i + 1] : '';

    if (inLineComment) {
      if (c === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (c === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }

    if (!inSingle && !inDouble && !inBacktick) {
      if (c === '-' && next === '-' && (i + 2 >= len || /\s/.test(sqlScript[i + 2]))) {
        inLineComment = true;
        i++;
        continue;
      }
      if (c === '#') {
        inLineComment = true;
        continue;
      }
      if (c === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (c === ';') {
        const trimmed = current.trim();
        if (trimmed) stmts.push(trimmed);
        current = '';
        continue;
      }
    }

    if (c === '\\' && (inSingle || inDouble)) {
      current += c;
      if (next) {
        current += next;
        i++;
      }
      continue;
    }

    if (c === "'" && !inDouble && !inBacktick) inSingle = !inSingle;
    else if (c === '"' && !inSingle && !inBacktick) inDouble = !inDouble;
    else if (c === '`' && !inSingle && !inDouble) inBacktick = !inBacktick;

    current += c;
  }

  const tail = current.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

/**
 * Safely parses an offline XAMPP / phpMyAdmin / Nexus .sql dump IN MEMORY without executing raw DDL/unscoped SQL
 * against the shared multi-tenant database. Supports both `nexus_system_store` snapshots and raw `nexus_*` table INSERTs.
 */
export function parseNexusSQLDumpToStore(
  sqlScript: string,
  fallbackBType: string = 'RETAIL'
): { store: any | null; statementCount: number; detectedBusinessType: string } {
  const statements = splitSQLStatements(sqlScript);
  const tableRows: Record<string, Array<Record<string, any>>> = {};
  let parsedStatements = 0;
  let bestSnapshot: any = null;
  let snapshotScore = -1;

  for (const stmt of statements) {
    const insertMatch = stmt.match(
      /^(?:INSERT(?:\s+IGNORE)?|REPLACE)\s+INTO\s+(?:`?[a-zA-Z0-9_]+`?\.)?`?(nexus_[a-zA-Z0-9_]+)`?\s*(?:\(([^)]+)\))?\s+VALUES\s+([\s\S]*?)(?:\s+ON\s+DUPLICATE\s+KEY\s+UPDATE[\s\S]*)?$/i
    );
    if (!insertMatch) continue;

    const tableName = insertMatch[1].toLowerCase();
    const colsRaw = insertMatch[2];
    const valuesRaw = insertMatch[3];
    const columns = colsRaw
      ? colsRaw.split(',').map((col) => col.replace(/[`\s]/g, '').toLowerCase())
      : null;

    const tuples = parseSQLValueTuples(valuesRaw);
    if (tuples.length === 0) continue;
    parsedStatements++;

    if (!tableRows[tableName]) tableRows[tableName] = [];
    for (const tuple of tuples) {
      if (columns && columns.length > 0) {
        const obj: Record<string, any> = {};
        for (let idx = 0; idx < columns.length && idx < tuple.length; idx++) {
          obj[columns[idx]] = tuple[idx];
        }
        tableRows[tableName].push(obj);
      } else {
        tableRows[tableName].push({ _positional: tuple });
      }
    }
  }

  // 1. Check nexus_system_store JSON payloads
  const storeEntries = tableRows['nexus_system_store'] || [];
  for (const entry of storeEntries) {
    const key = String(entry.id ?? entry._positional?.[0] ?? '');
    const rawPayload = entry.payload ?? entry._positional?.[1];
    if (typeof rawPayload === 'string' && rawPayload.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(rawPayload);
        const isPreferredBType =
          key.toUpperCase().includes(fallbackBType.toUpperCase()) ||
          String(parsed?.settings?.businessType || '').toUpperCase() === fallbackBType.toUpperCase();
        const itemRichness =
          (Array.isArray(parsed.products) ? parsed.products.length : 0) +
          (Array.isArray(parsed.sales) ? parsed.sales.length : 0) +
          (Array.isArray(parsed.customers) ? parsed.customers.length : 0);
        const score = (isPreferredBType ? 100000 : 0) + itemRichness;
        if (score > snapshotScore) {
          snapshotScore = score;
          bestSnapshot = parsed;
        }
      } catch {
        // Ignore malformed JSON snippet
      }
    }
  }

  // 2. Reconstruct relational tables as structured Store arrays
  const parseJsonSafe = (val: any, def: any) => {
    if (val === null || val === undefined) return def;
    if (typeof val === 'object') return val;
    if (typeof val === 'string' && val.trim()) {
      try { return JSON.parse(val); } catch { return def; }
    }
    return def;
  };

  const relCategories = (tableRows['nexus_categories'] || [])
    .filter((r) => r.id || r.name)
    .map((r) => ({
      id: r.id || `cat_${Math.random().toString(36).slice(2, 8)}`,
      name: r.name || '',
      color: r.color || undefined,
      icon: r.icon || undefined,
      businessType: r.business_type || fallbackBType,
    }));

  const relUnits = (tableRows['nexus_units'] || [])
    .filter((r) => r.id || r.name)
    .map((r) => ({
      id: r.id || `unit_${Math.random().toString(36).slice(2, 8)}`,
      name: r.name || '',
      symbol: r.symbol || r.name || '',
      ratio: safeNumber(r.ratio, 1),
    }));

  const batchesByProduct = new Map<string, any[]>();
  for (const b of tableRows['nexus_batches'] || []) {
    if (!b.product_id) continue;
    const list = batchesByProduct.get(b.product_id) || [];
    list.push({
      id: b.id || `${b.product_id}_${b.batch_number || 'B1'}`,
      batchNumber: b.batch_number || 'BATCH-1',
      stock: safeNumber(b.quantity, 0),
      expiryDate: b.expiry_date || undefined,
    });
    batchesByProduct.set(b.product_id, list);
  }

  const relProducts = (tableRows['nexus_products'] || [])
    .filter((r) => r.id || r.name)
    .map((r) => ({
      id: r.id || `prod_${Math.random().toString(36).slice(2, 8)}`,
      name: r.name || 'Unnamed Product',
      barcode: r.barcode || '',
      sku: r.sku || '',
      categoryId: r.category_id || '',
      buyingPrice: safeNumber(r.buy_price, 0),
      price: safeNumber(r.price, 0),
      stock: safeNumber(r.stock, 0),
      openBalance: safeNumber(r.open_balance, 0),
      lowStockThreshold: safeNumber(r.min_stock, 5),
      unit: r.unit || 'pcs',
      trackStock: r.track_stock !== 0,
      isAvailable: r.is_available !== 0,
      allowDecimal: Boolean(r.allow_decimal),
      requiresPrescription: Boolean(r.requires_prescription),
      expiryDate: r.expire_date || undefined,
      supplier: r.supplier || '',
      supplierContact: r.supplier_contact || '',
      imageUrl: r.image || undefined,
      description: r.description || undefined,
      batches: batchesByProduct.get(r.id) || [],
      businessType: r.business_type || fallbackBType,
    }));

  const relCustomers = (tableRows['nexus_customers'] || [])
    .filter((r) => r.id || r.name)
    .map((r) => ({
      id: r.id || `cust_${Math.random().toString(36).slice(2, 8)}`,
      name: r.name || 'Customer',
      phone: r.phone || '',
      email: r.email || undefined,
      address: r.address || undefined,
      balance: safeNumber(r.balance, 0),
      totalSpent: safeNumber(r.total_spent, 0),
      loyaltyPoints: parseInt(r.loyalty_points, 10) || 0,
      tinNumber: r.tin_number || undefined,
      nidaNumber: r.nida_number || undefined,
      customerBusinessType: r.customer_business_type || r.business_type || undefined,
      businessType: r.business_type || fallbackBType,
      borrowerStatus: r.borrower_status || 'ACTIVE',
      gender: r.gender || undefined,
    }));

  const saleItemsBySale = new Map<string, any[]>();
  for (const it of tableRows['nexus_sale_items'] || []) {
    if (!it.sale_id) continue;
    const list = saleItemsBySale.get(it.sale_id) || [];
    list.push({
      productId: it.product_id || 'UNKNOWN',
      productName: it.product_name || 'Product',
      quantity: safeNumber(it.quantity, 1),
      priceAtSale: safeNumber(it.price_at_sale, 0),
      discount: safeNumber(it.discount, 0),
    });
    saleItemsBySale.set(it.sale_id, list);
  }

  const relSales = (tableRows['nexus_sales'] || [])
    .filter((r) => r.id)
    .map((r) => {
      const parsedItems = parseJsonSafe(r.items_json, null);
      return {
        id: r.id,
        invoiceNumber: r.invoice_number || r.id,
        customerId: r.customer_id || undefined,
        customerName: r.customer_name || undefined,
        totalAmount: safeNumber(r.total_amount, 0),
        amountTendered: safeNumber(r.amount_tendered, 0),
        change: safeNumber(r.change_amount, 0),
        refundedAmount: safeNumber(r.refunded_amount, 0),
        creditApplied: safeNumber(r.credit_applied, 0),
        paymentMethod: r.payment_method || 'CASH',
        paymentChannel: r.payment_channel || undefined,
        status: r.status || 'COMPLETED',
        isDebt: Boolean(r.is_debt),
        isLoan: Boolean(r.is_loan),
        diningOption: r.dining_option || undefined,
        tableNumber: r.table_number || undefined,
        cashierName: r.cashier_name || 'Cashier',
        date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
        items: Array.isArray(parsedItems) && parsedItems.length > 0 ? parsedItems : (saleItemsBySale.get(r.id) || []),
        debtPayments: parseJsonSafe(r.debt_payments_json, undefined),
        notes: r.notes || undefined,
        businessType: r.business_type || fallbackBType,
      };
    });

  const relExpenses = (tableRows['nexus_expenses'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      description: r.description || r.title || 'Expense',
      title: r.title || r.description || 'Expense',
      amount: safeNumber(r.amount, 0),
      category: r.category_id || 'Other',
      date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
      recipient: r.recipient || undefined,
      paidBy: r.paid_by || undefined,
      reference: r.reference || undefined,
      recordedBy: r.recorded_by || undefined,
      businessType: r.business_type || fallbackBType,
    }));

  const relUsers = (tableRows['nexus_users'] || [])
    .filter((r) => r.id || r.username)
    .map((r) => ({
      id: r.id || `usr_${Math.random().toString(36).slice(2, 8)}`,
      username: r.username || 'user',
      name: r.name || r.username || 'User',
      role: r.role || 'CASHIER',
      pin: r.pin || undefined,
      password: r.password || undefined,
      active: r.active !== 0,
      requiresPasswordChange: Boolean(r.requires_password_change),
      permissions: parseJsonSafe(r.permissions_json, []),
      profileImage: r.profile_image || undefined,
      allowedBusinessTypes: [r.business_type || fallbackBType],
    }));

  const relSuppliers = (tableRows['nexus_suppliers'] || [])
    .filter((r) => r.id || r.name)
    .map((r) => ({
      id: r.id || `sup_${Math.random().toString(36).slice(2, 8)}`,
      name: r.name || '',
      contactPerson: r.contact_person || undefined,
      phone: r.phone || undefined,
      email: r.email || undefined,
      address: r.address || undefined,
      balance: safeNumber(r.balance, 0),
      notes: r.notes || undefined,
    }));

  const relPOs = (tableRows['nexus_purchase_orders'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      poNumber: r.po_number || r.id,
      supplierId: r.supplier_id || '',
      supplierName: r.supplier_name || '',
      totalCost: safeNumber(r.total_cost, 0),
      status: r.status || 'PENDING',
      date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
      expectedDate: r.expected_date || undefined,
      items: parseJsonSafe(r.items_json, []),
      notes: r.notes || undefined,
    }));

  const relReturns = (tableRows['nexus_returns'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      saleId: r.sale_id || '',
      totalRefundAmount: safeNumber(r.total_refund, 0),
      action: r.action || 'REFUND',
      processedBy: r.processed_by || 'Admin',
      date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
      notes: r.notes || undefined,
      items: parseJsonSafe(r.items_json, []),
    }));

  const relAttendance = (tableRows['nexus_attendance'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      employeeId: r.employee_id || '',
      employeeName: r.employee_name || '',
      date: r.date || new Date().toISOString().split('T')[0],
      checkIn: r.check_in || undefined,
      checkOut: r.check_out || undefined,
      status: r.status || 'PRESENT',
      notes: r.notes || undefined,
    }));

  const relPayroll = (tableRows['nexus_payroll'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      employeeId: r.employee_id || '',
      employeeName: r.employee_name || '',
      monthYear: r.month_year || '2026-01',
      basicSalary: safeNumber(r.basic_salary, 0),
      allowances: safeNumber(r.allowances, 0),
      deductions: safeNumber(r.deductions, 0),
      netSalary: safeNumber(r.net_salary, 0),
      paymentStatus: r.payment_status || 'PAID',
      paymentDate: r.payment_date ? new Date(r.payment_date).toISOString() : new Date().toISOString(),
      notes: r.notes || undefined,
    }));

  const relAdjustments = (tableRows['nexus_stock_adjustments'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      productId: r.product_id || '',
      productName: r.product_name || 'Product',
      sku: r.sku || undefined,
      type: r.type || 'DAMAGED',
      customReason: r.custom_reason || undefined,
      direction: r.direction || 'DECREASE',
      quantity: safeNumber(r.quantity, 0),
      previousStock: safeNumber(r.previous_stock, 0),
      newStock: safeNumber(r.new_stock, 0),
      date: r.date ? new Date(r.date).toISOString() : new Date().toISOString(),
      adjustedBy: r.adjusted_by || undefined,
      notes: r.notes || undefined,
      costImpact: safeNumber(r.cost_impact, 0),
    }));

  const relLogs = (tableRows['nexus_logs'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      action: r.action || r.type || 'SYSTEM',
      type: r.type || 'SYSTEM',
      description: r.details || '',
      userId: r.user_id || undefined,
      userName: r.user_name || undefined,
      timestamp: r.timestamp ? new Date(r.timestamp).toISOString() : new Date().toISOString(),
    }));

  const relComplaints = (tableRows['nexus_customer_complaints'] || [])
    .filter((r) => r.id)
    .map((r) => ({
      id: r.id,
      type: r.type || 'COMPLAINT',
      sourceType: r.source_type || 'CUSTOMER',
      customerName: r.customer_name || 'Anonymous',
      customerId: r.customer_id || undefined,
      customerPhone: r.customer_phone || undefined,
      targetRole: r.target_role || undefined,
      targetUserId: r.target_user_id || undefined,
      targetUserName: r.target_user_name || undefined,
      washerStaffName: r.washer_staff_name || undefined,
      washerStaffId: r.washer_staff_id || undefined,
      incidentType: r.incident_type || 'General',
      description: r.description || '',
      vehiclePlateNumber: r.vehicle_plate_number || undefined,
      dateTime: r.date_time ? new Date(r.date_time).toISOString() : new Date().toISOString(),
      severity: r.severity || 'MEDIUM',
      status: r.status || 'PENDING',
      resolutionNotes: r.resolution_notes || undefined,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : undefined,
      resolvedBy: r.resolved_by || undefined,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
    }));

  let relSettings: any = null;
  for (const sRow of tableRows['nexus_settings'] || []) {
    const rawS = sRow.settings_json ?? sRow._positional?.[1];
    const parsedS = parseJsonSafe(rawS, null);
    if (parsedS && typeof parsedS === 'object') {
      relSettings = parsedS;
      if (String(parsedS.businessType || '').toUpperCase() === fallbackBType.toUpperCase()) break;
    }
  }

  const hasRelationalData =
    relCategories.length > 0 ||
    relUnits.length > 0 ||
    relProducts.length > 0 ||
    relCustomers.length > 0 ||
    relSales.length > 0 ||
    relExpenses.length > 0 ||
    relUsers.length > 0 ||
    relSuppliers.length > 0 ||
    relPOs.length > 0 ||
    relReturns.length > 0 ||
    relAttendance.length > 0 ||
    relPayroll.length > 0 ||
    relAdjustments.length > 0 ||
    relLogs.length > 0 ||
    relComplaints.length > 0 ||
    Boolean(relSettings);

  if (!bestSnapshot && !hasRelationalData) {
    return { store: null, statementCount: parsedStatements, detectedBusinessType: fallbackBType };
  }

  const base = bestSnapshot && typeof bestSnapshot === 'object' ? bestSnapshot : {};
  const pickArray = (snapArr: any, relArr: any[]) =>
    Array.isArray(snapArr) && snapArr.length > 0 ? snapArr : relArr;

  const detectedBusinessType = String(
    base?.settings?.businessType ||
    relSettings?.businessType ||
    relProducts[0]?.businessType ||
    relSales[0]?.businessType ||
    fallbackBType
  ).toUpperCase();

  const mergedStore = {
    ...base,
    categories: pickArray(base.categories, relCategories),
    units: pickArray(base.units, relUnits),
    products: pickArray(base.products, relProducts),
    customers: pickArray(base.customers, relCustomers),
    sales: pickArray(base.sales, relSales),
    expenses: pickArray(base.expenses, relExpenses),
    users: pickArray(base.users, relUsers),
    suppliers: pickArray(base.suppliers, relSuppliers),
    purchaseOrders: pickArray(base.purchaseOrders, relPOs),
    returns: pickArray(base.returns, relReturns),
    attendanceRecords: pickArray(base.attendanceRecords || base.attendance, relAttendance),
    payrollRecords: pickArray(base.payrollRecords || base.payroll, relPayroll),
    stockAdjustments: pickArray(base.stockAdjustments, relAdjustments),
    logs: pickArray(base.logs, relLogs),
    customerComplaints: pickArray(base.customerComplaints, relComplaints),
    settings: {
      ...(relSettings || {}),
      ...(base.settings || {}),
      businessType: detectedBusinessType,
    },
  };

  return { store: mergedStore, statementCount: parsedStatements, detectedBusinessType };
}

/**
 * Safely imports an uploaded .sql dump strictly into the target (tenantId, businessType) partition.
 * Parses the SQL dump in memory (zero raw DDL/DROP/unscoped SQL execution on shared online MySQL).
 */
export async function executeSQLScript(
  sqlScript: string,
  bType: string = 'RETAIL',
  tenantId: string = DEFAULT_MYSQL_TENANT_ID,
  options?: { persistToMySQL?: boolean }
): Promise<{ success: boolean; executedCount: number; message: string; data?: any; detectedBusinessType?: string }> {
  if (!sqlScript || !sqlScript.trim()) {
    return { success: false, executedCount: 0, message: 'SQL script is empty' };
  }

  const finalTenantId = normalizeTenantId(tenantId);
  const parsed = parseNexusSQLDumpToStore(sqlScript, bType);
  if (!parsed.store) {
    return {
      success: false,
      executedCount: 0,
      message: 'Hakuna data ya Nexus POS iliyopatikana kwenye faili la .sql (nexus_system_store au jedwali za nexus_*).',
    };
  }

  const targetBType = (bType || parsed.detectedBusinessType || 'RETAIL').toString().toUpperCase();
  parsed.store.settings = {
    ...(parsed.store.settings || {}),
    businessType: targetBType,
    tenantId: finalTenantId,
  };

  if (options?.persistToMySQL !== false) {
    try {
      await saveStoreToMySQL(parsed.store, targetBType, { syncRelational: true, tenantId: finalTenantId });
    } catch (err: any) {
      console.warn('[SQL Import] MySQL persist warning:', err?.message);
    }
  }

  lastSyncTimestamp = new Date().toISOString();
  return {
    success: true,
    executedCount: parsed.statementCount || 1,
    message: `Data imesomwa na kuhifadhiwa kwa usalama kwa akaunti husika (${targetBType}).`,
    data: parsed.store,
    detectedBusinessType: parsed.detectedBusinessType,
  };
}

// =========================================================================
// Scalable Server-Side Paginated Queries & Data Retention Archiving
// =========================================================================

export interface PaginatedSalesOptions {
  bType: string;
  tenantId?: string;
  page?: number;
  limit?: number;
  cursor?: string;
  search?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
}

export async function queryPaginatedSales(opts: PaginatedSalesOptions): Promise<{
  items: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  nextCursor: string | null;
} | null> {
  const activePool = isConnected ? pool : null;
  if (!activePool) return null;

  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
  const page = Math.max(1, Number(opts.page) || 1);
  const offset = (page - 1) * limit;
  const tId = normalizeTenantId(opts.tenantId);

  const whereClauses: string[] = ['tenant_id = ?', 'business_type = ?'];
  const params: any[] = [tId, opts.bType];

  if (opts.status && opts.status !== 'ALL') {
    whereClauses.push('status = ?');
    params.push(opts.status);
  }
  if (opts.fromDate) {
    whereClauses.push('date >= ?');
    params.push(formatMySQLDateTime(opts.fromDate));
  }
  if (opts.toDate) {
    whereClauses.push('date <= ?');
    params.push(formatMySQLDateTime(opts.toDate));
  }
  if (opts.search && opts.search.trim()) {
    const like = `%${opts.search.trim()}%`;
    whereClauses.push('(invoice_number LIKE ? OR customer_name LIKE ? OR cashier_name LIKE ? OR id LIKE ?)');
    params.push(like, like, like, like);
  }
  if (opts.cursor) {
    whereClauses.push('date < ?');
    params.push(formatMySQLDateTime(opts.cursor));
  }

  const whereSql = whereClauses.join(' AND ');
  const countParams = [...params];

  const [countResult, rowsResult]: any = await Promise.all([
    activePool.query(`SELECT COUNT(*) AS total FROM nexus_sales WHERE ${whereSql}`, countParams),
    activePool.query(
      `SELECT id, invoice_number, customer_id, customer_name, total_amount, refunded_amount,
              payment_method, payment_channel, status, is_debt, is_loan, cashier_name, date, items_json
       FROM nexus_sales
       WHERE ${whereSql}
       ORDER BY date DESC
       LIMIT ? ${opts.cursor ? '' : 'OFFSET ?'}`,
      opts.cursor ? [...params, limit] : [...params, limit, offset]
    ),
  ]);

  const total = Number(countResult?.[0]?.[0]?.total || 0);
  const rawRows = rowsResult?.[0] || [];
  const items = rawRows.map((row: any) => ({
    id: row.id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    totalAmount: Number(row.total_amount || 0),
    refundedAmount: Number(row.refunded_amount || 0),
    paymentMethod: row.payment_method,
    paymentChannel: row.payment_channel,
    status: row.status,
    isDebt: Boolean(row.is_debt),
    isLoan: Boolean(row.is_loan),
    cashierName: row.cashier_name,
    date: row.date ? new Date(row.date).toISOString() : new Date().toISOString(),
    items: (() => {
      try {
        return typeof row.items_json === 'string' ? JSON.parse(row.items_json) : (row.items_json || []);
      } catch {
        return [];
      }
    })(),
  }));

  const nextCursor = items.length === limit ? items[items.length - 1].date : null;

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    nextCursor,
  };
}

export async function queryPaginatedProducts(opts: {
  bType: string;
  tenantId?: string;
  page?: number;
  limit?: number;
  search?: string;
  categoryId?: string;
  lowStock?: boolean;
}): Promise<{
  items: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
} | null> {
  const activePool = isConnected ? pool : null;
  if (!activePool) return null;

  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
  const page = Math.max(1, Number(opts.page) || 1);
  const offset = (page - 1) * limit;
  const tId = normalizeTenantId(opts.tenantId);

  const whereClauses: string[] = ['tenant_id = ?', 'business_type = ?'];
  const params: any[] = [tId, opts.bType];

  if (opts.categoryId && opts.categoryId !== 'all') {
    whereClauses.push('category_id = ?');
    params.push(opts.categoryId);
  }
  if (opts.lowStock) {
    whereClauses.push('stock <= min_stock');
  }
  if (opts.search && opts.search.trim()) {
    const like = `%${opts.search.trim()}%`;
    whereClauses.push('(name LIKE ? OR sku LIKE ? OR barcode LIKE ? OR supplier LIKE ?)');
    params.push(like, like, like, like);
  }

  const whereSql = whereClauses.join(' AND ');

  const [countResult, rowsResult]: any = await Promise.all([
    activePool.query(`SELECT COUNT(*) AS total FROM nexus_products WHERE ${whereSql}`, params),
    activePool.query(
      `SELECT id, name, barcode, sku, category_id, buy_price, price, stock, min_stock, unit,
              track_stock, is_available, expire_date, supplier
       FROM nexus_products
       WHERE ${whereSql}
       ORDER BY name ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
  ]);

  const total = Number(countResult?.[0]?.[0]?.total || 0);
  const items = (rowsResult?.[0] || []).map((p: any) => ({
    id: p.id,
    name: p.name,
    barcode: p.barcode || '',
    sku: p.sku || '',
    categoryId: p.category_id,
    buyingPrice: Number(p.buy_price || 0),
    price: Number(p.price || 0),
    stock: Number(p.stock || 0),
    lowStockThreshold: Number(p.min_stock || 5),
    unit: p.unit || 'pcs',
    trackStock: Boolean(p.track_stock),
    isAvailable: Boolean(p.is_available),
    expiryDate: p.expire_date,
    supplier: p.supplier || '',
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export async function queryPaginatedLogs(opts: {
  bType: string;
  tenantId?: string;
  page?: number;
  limit?: number;
  type?: string;
}): Promise<{
  items: any[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
} | null> {
  const activePool = isConnected ? pool : null;
  if (!activePool) return null;

  const limit = Math.min(200, Math.max(1, Number(opts.limit) || 50));
  const page = Math.max(1, Number(opts.page) || 1);
  const offset = (page - 1) * limit;
  const tId = normalizeTenantId(opts.tenantId);

  const whereClauses: string[] = ['tenant_id = ?', 'business_type = ?'];
  const params: any[] = [tId, opts.bType];

  if (opts.type && opts.type !== 'ALL') {
    whereClauses.push('type = ?');
    params.push(opts.type);
  }

  const whereSql = whereClauses.join(' AND ');
  const [countResult, rowsResult]: any = await Promise.all([
    activePool.query(`SELECT COUNT(*) AS total FROM nexus_logs WHERE ${whereSql}`, params),
    activePool.query(
      `SELECT id, action, type, details, user_id, user_name, timestamp
       FROM nexus_logs
       WHERE ${whereSql}
       ORDER BY timestamp DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    ),
  ]);

  const total = Number(countResult?.[0]?.[0]?.total || 0);
  const items = (rowsResult?.[0] || []).map((l: any) => ({
    id: l.id,
    action: l.action,
    type: l.type,
    description: l.details,
    userId: l.user_id,
    userName: l.user_name,
    timestamp: l.timestamp ? new Date(l.timestamp).toISOString() : new Date().toISOString(),
  }));

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

/**
 * Non-destructive data retention archive job: moves historical sales & logs older than `retentionDays`
 * into `nexus_sales_archive` and `nexus_logs_archive` inside an atomic MySQL transaction, strictly scoped by tenantId.
 */
export async function archiveOldRecords(
  bType: string,
  retentionDays = 365,
  tenantId: string = DEFAULT_MYSQL_TENANT_ID
): Promise<{ archivedSales: number; archivedLogs: number; cutoffDate: string }> {
  const safeDays = Math.max(30, Math.min(3650, Number(retentionDays) || 365));
  const cutoffDate = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
  const cutoffSql = formatMySQLDateTime(cutoffDate.toISOString());
  const tId = normalizeTenantId(tenantId);

  const activePool = pool || (await getMySQLPool());
  if (!activePool) {
    return { archivedSales: 0, archivedLogs: 0, cutoffDate: cutoffDate.toISOString() };
  }

  const conn = await activePool.getConnection();
  try {
    await conn.beginTransaction();

    // Archive completed historical sales (never archive unpaid DEBT or PENDING bills)
    const [salesCopied]: any = await conn.query(
      `INSERT IGNORE INTO nexus_sales_archive
       SELECT * FROM nexus_sales
       WHERE tenant_id = ? AND business_type = ? AND date < ? AND status = 'COMPLETED' AND is_debt = 0`,
      [tId, bType, cutoffSql]
    );
    await conn.query(
      `DELETE FROM nexus_sales
       WHERE tenant_id = ? AND business_type = ? AND date < ? AND status = 'COMPLETED' AND is_debt = 0`,
      [tId, bType, cutoffSql]
    );

    // Archive old activity logs
    const [logsCopied]: any = await conn.query(
      `INSERT IGNORE INTO nexus_logs_archive
       SELECT * FROM nexus_logs
       WHERE tenant_id = ? AND business_type = ? AND timestamp < ?`,
      [tId, bType, cutoffSql]
    );
    await conn.query(
      `DELETE FROM nexus_logs
       WHERE tenant_id = ? AND business_type = ? AND timestamp < ?`,
      [tId, bType, cutoffSql]
    );

    await conn.commit();
    return {
      archivedSales: Number(salesCopied?.affectedRows || 0),
      archivedLogs: Number(logsCopied?.affectedRows || 0),
      cutoffDate: cutoffDate.toISOString(),
    };
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

export interface VisitorLogRow {
  id: string;
  visitorHash: string;
  visitedAt: string;
  continent: string;
  countryCode: string;
  countryName: string;
  region: string;
  city: string;
  isTanzania: boolean;
  tanzaniaRegion: string | null;
  pagePath: string;
  deviceType: 'desktop' | 'mobile' | 'tablet';
  referrer?: string;
  timezone?: string;
  language?: string;
}

export async function insertVisitorLogToMySQL(row: VisitorLogRow): Promise<boolean> {
  try {
    if (!isConnected && !pool) return false;
    const activePool = await getMySQLPool();
    if (!activePool) return false;
    await activePool.query(
      `INSERT IGNORE INTO nexus_visitor_logs
       (id, visitor_hash, visited_at, continent, country_code, country_name, region, city, is_tanzania, tanzania_region, page_path, device_type, referrer, timezone, language)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.id,
        row.visitorHash,
        formatMySQLDateTime(row.visitedAt),
        row.continent || 'Unknown',
        row.countryCode || null,
        row.countryName || null,
        row.region || null,
        row.city || null,
        row.isTanzania ? 1 : 0,
        row.tanzaniaRegion || null,
        row.pagePath || '/',
        row.deviceType || 'desktop',
        row.referrer || null,
        row.timezone || null,
        row.language || null,
      ]
    );
    return true;
  } catch (err: any) {
    console.warn('[MySQL] insertVisitorLogToMySQL warning:', err?.message);
    return false;
  }
}

export async function queryVisitorLogsFromMySQL(
  startDate?: string,
  endDate?: string,
  limit = 10000
): Promise<VisitorLogRow[] | null> {
  try {
    if (!isConnected && !pool) return null;
    const activePool = await getMySQLPool();
    if (!activePool) return null;

    const whereClauses: string[] = [];
    const params: any[] = [];
    if (startDate) {
      whereClauses.push('visited_at >= ?');
      params.push(formatMySQLDateTime(`${startDate}T00:00:00.000Z`));
    }
    if (endDate) {
      whereClauses.push('visited_at <= ?');
      params.push(formatMySQLDateTime(`${endDate}T23:59:59.999Z`));
    }
    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const safeLimit = Math.min(20000, Math.max(100, Math.round(Number(limit) || 10000)));
    params.push(safeLimit);

    const [rows]: any = await activePool.query(
      `SELECT id, visitor_hash, visited_at, continent, country_code, country_name, region, city,
              is_tanzania, tanzania_region, page_path, device_type, referrer, timezone, language
       FROM nexus_visitor_logs
       ${whereSql}
       ORDER BY visited_at DESC
       LIMIT ?`,
      params
    );

    return (rows || []).map((r: any) => ({
      id: String(r.id),
      visitorHash: String(r.visitor_hash || ''),
      visitedAt: r.visited_at ? new Date(r.visited_at).toISOString() : new Date().toISOString(),
      continent: String(r.continent || 'Unknown'),
      countryCode: String(r.country_code || ''),
      countryName: String(r.country_name || 'Unknown'),
      region: String(r.region || ''),
      city: String(r.city || ''),
      isTanzania: Boolean(r.is_tanzania),
      tanzaniaRegion: r.tanzania_region ? String(r.tanzania_region) : null,
      pagePath: String(r.page_path || '/'),
      deviceType: (r.device_type === 'mobile' || r.device_type === 'tablet' ? r.device_type : 'desktop') as 'desktop' | 'mobile' | 'tablet',
      referrer: r.referrer ? String(r.referrer) : undefined,
      timezone: r.timezone ? String(r.timezone) : undefined,
      language: r.language ? String(r.language) : undefined,
    }));
  } catch (err: any) {
    console.warn('[MySQL] queryVisitorLogsFromMySQL warning:', err?.message);
    return null;
  }
}

export async function updateBusinessOwnerPasswordInMySQL(
  tenantId: string,
  businessType: string,
  userId: string,
  hashedPassword: string,
  requiresPasswordChange: boolean = false
): Promise<boolean> {
  try {
    if (!isConnected && !pool) return false;
    const activePool = await getMySQLPool();
    if (!activePool) return false;
    const tId = normalizeTenantId(tenantId);
    await activePool.query(
      `UPDATE nexus_users
       SET password = ?, requires_password_change = ?, updated_at = NOW()
       WHERE tenant_id = ? AND business_type = ? AND id = ?`,
      [hashedPassword, requiresPasswordChange ? 1 : 0, tId, businessType, userId]
    );
    return true;
  } catch (err: any) {
    console.warn('[MySQL] updateBusinessOwnerPasswordInMySQL warning:', err?.message);
    return false;
  }
}

export async function deleteBusinessOwnerUserFromMySQL(
  tenantId: string,
  businessType: string,
  userId: string,
  purgeEntireTenant: boolean = false
): Promise<boolean> {
  try {
    if (!isConnected && !pool) return false;
    const activePool = await getMySQLPool();
    if (!activePool) return false;
    const tId = normalizeTenantId(tenantId);
    if (purgeEntireTenant && tId !== DEFAULT_MYSQL_TENANT_ID) {
      await resetMySQLDatabase(undefined, tId);
      return true;
    }
    await activePool.query(
      `DELETE FROM nexus_users WHERE tenant_id = ? AND business_type = ? AND id = ?`,
      [tId, businessType, userId]
    );
    return true;
  } catch (err: any) {
    console.warn('[MySQL] deleteBusinessOwnerUserFromMySQL warning:', err?.message);
    return false;
  }
}

export async function closeMySQLPool(): Promise<void> {
  if (pool) {
    try {
      await pool.end();
    } catch {
      // Ignore shutdown cleanup error
    } finally {
      pool = null;
      isConnected = false;
    }
  }
}

export interface FullSystemPartitionBundle {
  tenantId: string;
  businessType: string;
  store: any;
}

export interface FullSystemUploadedImage {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  base64Data: string;
}

export interface FullSystemBackupInput {
  partitions: FullSystemPartitionBundle[];
  platformSettings?: any;
  transactions?: any[];
  visitorLogs?: any[];
  uploadedImages?: FullSystemUploadedImage[];
  generatedAt?: string;
}

const KNOWN_SYSTEM_BTYPES = ['RETAIL', 'RESTAURANT', 'PHARMACY', 'CAR_WASH', 'STATIONERY', 'MICROFINANCE'];

function parseSystemStoreKey(key: string): { tenantId: string; businessType: string } | null {
  if (!key || typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (!trimmed.startsWith('main_store_')) return null;
  const rest = trimmed.slice('main_store_'.length);
  for (const bType of KNOWN_SYSTEM_BTYPES) {
    if (rest === bType) {
      return { tenantId: DEFAULT_MYSQL_TENANT_ID, businessType: bType };
    }
    if (rest.endsWith(`_${bType}`)) {
      const tenantPart = rest.slice(0, rest.length - bType.length - 1);
      if (tenantPart) {
        return { tenantId: normalizeTenantId(tenantPart), businessType: bType };
      }
    }
  }
  return null;
}

/**
 * Discovers all tenant/businessType partitions currently stored in MySQL `nexus_system_store`
 */
export async function listAllMySQLStorePartitions(): Promise<Array<{ tenantId: string; businessType: string }>> {
  try {
    if (!isConnected && !pool) return [];
    const activePool = await getMySQLPool();
    if (!activePool) return [];
    const [rows] = await activePool.query<any[]>(`SELECT id FROM nexus_system_store`);
    const result: Array<{ tenantId: string; businessType: string }> = [];
    const seen = new Set<string>();
    for (const r of rows || []) {
      const parsed = parseSystemStoreKey(String(r?.id || ''));
      if (!parsed) continue;
      const k = `${parsed.tenantId}::${parsed.businessType}`;
      if (!seen.has(k)) {
        seen.add(k);
        result.push(parsed);
      }
    }
    return result;
  } catch (err: any) {
    console.warn('[MySQL] listAllMySQLStorePartitions warning:', err?.message);
    return [];
  }
}

/**
 * Generates a single complete standalone SQL dump covering ALL tenants, ALL business types,
 * platform-wide settings/transactions/analytics, and uploaded product images for full-system backup.
 */
export function generateFullSystemSQLDump(bundle: FullSystemBackupInput): string {
  const schemaOnly = generateSQLDump(undefined, 'RETAIL', DEFAULT_MYSQL_TENANT_ID);
  const commitMarker = '\nCOMMIT;\n';
  const commitIdx = schemaOnly.lastIndexOf(commitMarker);
  const headerAndSchema = commitIdx >= 0 ? schemaOnly.slice(0, commitIdx) : schemaOnly;
  const footer = commitIdx >= 0 ? schemaOnly.slice(commitIdx) : '\nCOMMIT;\n';

  const escapePayload = (obj: any): string =>
    JSON.stringify(obj ?? null).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  const parts: string[] = [
    `-- =======================================================\n` +
    `-- NEXUS POS FULL-SYSTEM DATABASE BACKUP (ALL TENANTS, IMAGES & CONFIG)\n` +
    `-- Generated At: ${bundle.generatedAt || new Date().toISOString()}\n` +
    `-- Total Partitions: ${bundle.partitions.length}\n` +
    `-- Uploaded Product Images: ${Array.isArray(bundle.uploadedImages) ? bundle.uploadedImages.length : 0}\n` +
    `-- =======================================================\n`,
    headerAndSchema,
  ];

  for (const part of bundle.partitions) {
    const safeTenant = normalizeTenantId(part.tenantId);
    const safeBType = String(part.businessType || 'RETAIL').toUpperCase();
    const singleDump = generateSQLDump(part.store, safeBType, safeTenant);
    const dataStartMarker = '\n-- Dumping data for table';
    const snapshotMarker = '\n-- --------------------------------------------------------\n-- Dumping store snapshot into';
    let startIdx = singleDump.indexOf(dataStartMarker);
    if (startIdx === -1) startIdx = singleDump.indexOf(snapshotMarker);
    const endIdx = singleDump.lastIndexOf(commitMarker);
    if (startIdx >= 0) {
      const slice = endIdx > startIdx ? singleDump.slice(startIdx, endIdx) : singleDump.slice(startIdx);
      parts.push(
        `\n-- =======================================================\n` +
        `-- PARTITION: tenant=${safeTenant} | businessType=${safeBType}\n` +
        `-- =======================================================\n` +
        slice
      );
    }
  }

  parts.push(
    `\n-- =======================================================\n` +
    `-- PLATFORM-WIDE CONFIGURATION, TRANSACTIONS, ANALYTICS & PRODUCT IMAGES\n` +
    `-- =======================================================\n`
  );

  if (bundle.platformSettings && typeof bundle.platformSettings === 'object') {
    parts.push(
      `INSERT INTO \`nexus_system_store\` (\`id\`, \`payload\`, \`updated_at\`) ` +
      `VALUES ('__platform_settings__', '${escapePayload(bundle.platformSettings)}', NOW()) ` +
      `ON DUPLICATE KEY UPDATE \`payload\` = VALUES(\`payload\`), \`updated_at\` = NOW();\n`
    );
  }
  if (Array.isArray(bundle.transactions)) {
    parts.push(
      `INSERT INTO \`nexus_system_store\` (\`id\`, \`payload\`, \`updated_at\`) ` +
      `VALUES ('__platform_transactions__', '${escapePayload(bundle.transactions)}', NOW()) ` +
      `ON DUPLICATE KEY UPDATE \`payload\` = VALUES(\`payload\`), \`updated_at\` = NOW();\n`
    );
  }
  if (Array.isArray(bundle.visitorLogs)) {
    parts.push(
      `INSERT INTO \`nexus_system_store\` (\`id\`, \`payload\`, \`updated_at\`) ` +
      `VALUES ('__platform_visitor_logs__', '${escapePayload(bundle.visitorLogs)}', NOW()) ` +
      `ON DUPLICATE KEY UPDATE \`payload\` = VALUES(\`payload\`), \`updated_at\` = NOW();\n`
    );
  }
  if (Array.isArray(bundle.uploadedImages) && bundle.uploadedImages.length > 0) {
    for (const img of bundle.uploadedImages) {
      if (!img?.fileName || !img?.base64Data) continue;
      const safeKey = `__upload_img__${String(img.fileName).replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 120)}`;
      parts.push(
        `INSERT INTO \`nexus_system_store\` (\`id\`, \`payload\`, \`updated_at\`) ` +
        `VALUES ('${safeKey}', '${escapePayload(img)}', NOW()) ` +
        `ON DUPLICATE KEY UPDATE \`payload\` = VALUES(\`payload\`), \`updated_at\` = NOW();\n`
      );
    }
  }

  parts.push(footer);
  return parts.join('\n');
}

/**
 * Safely parses a full-system .sql backup IN MEMORY (zero raw DDL/unscoped SQL execution).
 * Extracts all tenant/businessType partitions plus platform settings, transactions, visitor logs, and uploaded images.
 */
export function parseFullSystemSQLDump(sqlScript: string): {
  partitions: FullSystemPartitionBundle[];
  platformSettings?: any;
  transactions?: any[];
  visitorLogs?: any[];
  uploadedImages?: FullSystemUploadedImage[];
  statementCount: number;
} {
  const statements = splitSQLStatements(sqlScript);
  const partitions: FullSystemPartitionBundle[] = [];
  const uploadedImages: FullSystemUploadedImage[] = [];
  const seenKeys = new Set<string>();
  let platformSettings: any = undefined;
  let transactions: any[] | undefined = undefined;
  let visitorLogs: any[] | undefined = undefined;
  let statementCount = 0;

  for (const stmt of statements) {
    const insertMatch = stmt.match(
      /^(?:INSERT(?:\s+IGNORE)?|REPLACE)\s+INTO\s+(?:`?[a-zA-Z0-9_]+`?\.)?`?(nexus_system_store)`?\s*(?:\(([^)]+)\))?\s+VALUES\s+([\s\S]*?)(?:\s+ON\s+DUPLICATE\s+KEY\s+UPDATE[\s\S]*)?$/i
    );
    if (!insertMatch) continue;

    const colsRaw = insertMatch[2];
    const valuesRaw = insertMatch[3];
    const columns = colsRaw
      ? colsRaw.split(',').map((col) => col.replace(/[`\s]/g, '').toLowerCase())
      : null;

    const tuples = parseSQLValueTuples(valuesRaw);
    if (tuples.length === 0) continue;
    statementCount++;

    for (const tuple of tuples) {
      let idVal: any;
      let payloadVal: any;
      if (columns && columns.length > 0) {
        const idIdx = columns.indexOf('id');
        const payloadIdx = columns.indexOf('payload');
        idVal = idIdx >= 0 ? tuple[idIdx] : tuple[0];
        payloadVal = payloadIdx >= 0 ? tuple[payloadIdx] : tuple[1];
      } else {
        idVal = tuple[0];
        payloadVal = tuple[1];
      }

      const key = String(idVal ?? '').trim();
      if (!key || typeof payloadVal !== 'string') continue;

      try {
        const parsed = JSON.parse(payloadVal);
        if (key === '__platform_settings__' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          platformSettings = parsed;
          continue;
        }
        if (key === '__platform_transactions__' && Array.isArray(parsed)) {
          transactions = parsed;
          continue;
        }
        if (key === '__platform_visitor_logs__' && Array.isArray(parsed)) {
          visitorLogs = parsed;
          continue;
        }
        if (key.startsWith('__upload_img__') && parsed && typeof parsed === 'object' && parsed.fileName && parsed.base64Data) {
          uploadedImages.push({
            fileName: String(parsed.fileName),
            mimeType: String(parsed.mimeType || 'image/jpeg'),
            sizeBytes: Number(parsed.sizeBytes || 0),
            base64Data: String(parsed.base64Data),
          });
          continue;
        }
        const parsedKey = parseSystemStoreKey(key);
        if (parsedKey && parsed && typeof parsed === 'object') {
          const dedupe = `${parsedKey.tenantId}::${parsedKey.businessType}`;
          if (!seenKeys.has(dedupe)) {
            seenKeys.add(dedupe);
            partitions.push({
              tenantId: parsedKey.tenantId,
              businessType: parsedKey.businessType,
              store: parsed,
            });
          }
        }
      } catch {
        // Ignore malformed JSON payload row
      }
    }
  }

  // Fallback for single-tenant relational-only SQL dumps
  if (partitions.length === 0) {
    const single = parseNexusSQLDumpToStore(sqlScript, 'RETAIL');
    if (single.store) {
      const tId = normalizeTenantId(single.store?.settings?.tenantId);
      const bType = String(single.detectedBusinessType || 'RETAIL').toUpperCase();
      partitions.push({ tenantId: tId, businessType: bType, store: single.store });
      statementCount = Math.max(statementCount, single.statementCount);
    }
  }

  return {
    partitions,
    platformSettings,
    transactions,
    visitorLogs,
    uploadedImages: uploadedImages.length > 0 ? uploadedImages : undefined,
    statementCount,
  };
}



