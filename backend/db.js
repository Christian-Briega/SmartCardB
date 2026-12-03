/**
 * SmartCard BUS - Pool de Conexão com Banco de Dados MySQL / TiDB Cloud
 * Gerencia conexões seguras com TLS/SSL, padronização UTC/DATE e migrações locais.
 */

const fs = require('fs');
const path = require('path');

const host = process.env.MYSQL_HOST || '127.0.0.1';
const isRemoteHost = host !== '127.0.0.1' && host !== 'localhost';

const MYSQL_CONFIG = {
  host,
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'smartcard_bus',
  timezone: 'Z',
  dateStrings: ['DATE'],
  ssl: isRemoteHost
    ? {
        minVersion: 'TLSv1.2',
        rejectUnauthorized: false,
      }
    : undefined,
  waitForConnections: true,
  connectionLimit: isRemoteHost ? 5 : 10,
  queueLimit: 0,
  multipleStatements: true,
};

let pool = null;

async function runBootstrapMigrations() {
  const mysql = require('mysql2/promise');

  const bootstrapConn = await mysql.createConnection({
    host: MYSQL_CONFIG.host,
    port: MYSQL_CONFIG.port,
    user: MYSQL_CONFIG.user,
    password: MYSQL_CONFIG.password,
    timezone: 'Z',
    ssl: MYSQL_CONFIG.ssl,
    multipleStatements: true,
  });

  try {
    const schemaPath = path.join(__dirname, 'database', 'schema.sql');
    if (fs.existsSync(schemaPath)) {
      const schemaSql = fs.readFileSync(schemaPath, 'utf8');
      await bootstrapConn.query(schemaSql);
    }

    const safeMigrations = [
      "ALTER TABLE smartcard_bus.users ADD COLUMN birth_date DATE NULL AFTER phone",
      "ALTER TABLE smartcard_bus.users ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER has_completed_pass_selection",
      "ALTER TABLE smartcard_bus.users ADD COLUMN status VARCHAR(20) NOT NULL DEFAULT 'ativo' AFTER is_active",
      "ALTER TABLE smartcard_bus.users ADD COLUMN google_account VARCHAR(180) NULL",
      "ALTER TABLE smartcard_bus.users ADD COLUMN apple_account VARCHAR(180) NULL",
      "ALTER TABLE smartcard_bus.users DROP INDEX uk_users_name",
      "ALTER TABLE smartcard_bus.users ADD INDEX idx_users_name (name)",
      "ALTER TABLE smartcard_bus.pass_cards MODIFY COLUMN type VARCHAR(32) NOT NULL DEFAULT 'comum'",
      "ALTER TABLE smartcard_bus.pass_cards MODIFY COLUMN validity DATE NULL",
      `CREATE TABLE IF NOT EXISTS smartcard_bus.otp_codes (
        id INT(11) NOT NULL AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(180) NULL,
        phone_digits VARCHAR(180) NULL DEFAULT '',
        code VARCHAR(10) NOT NULL,
        channel VARCHAR(20) NOT NULL DEFAULT 'email',
        delivery_status VARCHAR(40) NOT NULL DEFAULT 'brevo_email_sent',
        used TINYINT(1) NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_otp_email (email),
        INDEX idx_otp_phone (phone_digits)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
      "DROP TABLE IF EXISTS smartcard_bus.usuarios",
      `CREATE OR REPLACE VIEW smartcard_bus.usuarios AS
       SELECT
         u.id AS user_id,
         u.name AS nome,
         u.cpf AS cpf,
         u.email AS email,
         u.phone AS telefone,
         u.birth_date AS data_nascimento,
         u.password_hash AS senha,
         COALESCE((SELECT SUM(c.balance) FROM smartcard_bus.pass_cards c WHERE c.user_id = u.id), 0) AS saldo,
         COALESCE(u.is_active, 1) AS ativo,
         COALESCE(u.status, CASE WHEN u.is_active = 0 THEN 'inativo' ELSE 'ativo' END) AS status,
         u.created_at AS criado_em
       FROM smartcard_bus.users u`,
    ];

    for (const sql of safeMigrations) {
      try {
        await bootstrapConn.query(sql);
      } catch {
        // Ignora caso a alteração já tenha sido aplicada
      }
    }
  } finally {
    await bootstrapConn.end().catch(() => {});
  }
}

async function getMysqlPool() {
  if (pool) return pool;

  let mysql;
  try {
    mysql = require('mysql2/promise');
  } catch {
    throw new Error(
      'Driver mysql2 não encontrado. Execute "npm install mysql2" para conectar ao servidor MySQL.'
    );
  }

  if (!process.env.VERCEL && !isRemoteHost) {
    await runBootstrapMigrations();
  }

  pool = mysql.createPool(MYSQL_CONFIG);
  return pool;
}

async function queryMysql(sql, params = []) {
  const activePool = await getMysqlPool();
  const safeParams = Array.isArray(params)
    ? params.map((param) => (param === undefined ? null : param))
    : [];
  const [rows] = await activePool.execute(sql, safeParams);
  return rows;
}

async function closeMysqlPool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  MYSQL_CONFIG,
  getMysqlPool,
  queryMysql,
  closeMysqlPool,
  runBootstrapMigrations,
};
