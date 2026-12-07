// Read-only recovery inspection. Never resolves or changes migration history.
import 'dotenv/config';
import mariadb from 'mariadb';
const url = new URL(process.env.DATABASE_URL ?? '');
if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || url.pathname !== '/crm_nusrv' || Number(url.port || 3306) !== 3306) {
  throw new Error('Unexpected target; refusing QA2 recovery inspection.');
}
const db = await mariadb.createConnection({ host: url.hostname, port: Number(url.port || 3306),
  user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: url.pathname.slice(1), connectTimeout: 5000 });
try {
  const query = async (name, sql) => console.log(name, JSON.stringify(await db.query(sql), (_, value) => typeof value === 'bigint' ? String(value) : value));
  await query('target', 'SELECT DATABASE() AS db_name, VERSION() AS server_version');
  await query('history', "SELECT migration_name, finished_at IS NOT NULL AS finished, rolled_back_at IS NOT NULL AS rolled_back, applied_steps_count FROM _prisma_migrations WHERE migration_name >= '20261206003000' ORDER BY started_at");
  await query('columns', "SELECT TABLE_NAME, COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('customers','invoices') AND COLUMN_NAME IN ('billing_entity_id','billing_entity_live_id','billing_entity_name_snapshot','issuer_type_snapshot') ORDER BY TABLE_NAME,COLUMN_NAME");
  await query('foreign_keys', "SELECT TABLE_NAME, CONSTRAINT_NAME, UPDATE_RULE, DELETE_RULE FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME IN ('customers','invoices') AND REFERENCED_TABLE_NAME='billing_entities' ORDER BY TABLE_NAME,CONSTRAINT_NAME");
  await query('checks', "SELECT TABLE_NAME, CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('customers','invoices') AND CONSTRAINT_TYPE='CHECK' ORDER BY TABLE_NAME,CONSTRAINT_NAME");
  await query('indexes', "SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME IN ('customers','invoices') AND COLUMN_NAME='billing_entity_live_id' ORDER BY TABLE_NAME,INDEX_NAME");
  for (const table of ['customers','invoices']) {
    const [column] = await db.query("SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME='billing_entity_live_id'", [table]);
    if (Number(column.n) !== 1) continue;
    await query(table + '_identity', 'SELECT COUNT(*) AS total, COALESCE(SUM(t.billing_entity_live_id IS NULL),0) AS detached, COALESCE(SUM(t.billing_entity_live_id IS NOT NULL AND t.billing_entity_live_id <> t.billing_entity_id),0) AS mismatched, COALESCE(SUM(t.billing_entity_live_id IS NOT NULL AND b.id IS NULL),0) AS orphaned FROM ' + table + ' t LEFT JOIN billing_entities b ON b.id=t.billing_entity_live_id');
  }
} finally { await db.end(); }
