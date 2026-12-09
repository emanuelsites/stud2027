/**
 * Sincroniza o conteúdo aprovado (database/content.json) com o banco em produção.
 *
 * - Roda antes do build (npm run prebuild) e é ignorado quando não há banco configurado.
 * - Importa o banco inteiro quando ele está vazio (primeira publicação).
 * - Em um banco já publicado, atualiza apenas as fichas cujo conteúdo aprovado é mais
 *   recente que a versão gravada, preserva edições posteriores feitas no admin e
 *   remove as fichas listadas em database/removals.json.
 * - Cada conjunto de conteúdo é aplicado uma única vez (marcador em settings).
 */
import {createClient} from '@libsql/client';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const url = process.env.TURSO_DATABASE_URL;
if (!url) {
  console.log('[content-sync] TURSO_DATABASE_URL ausente: sincronização ignorada.');
  process.exit(0);
}
if (process.env.VERCEL && url.startsWith('file:')) {
  console.log('[content-sync] Banco local na Vercel: sincronização ignorada.');
  process.exit(0);
}

const contentPath = new URL('../database/content.json', import.meta.url);
const schemaPath = new URL('../database/schema.sql', import.meta.url);
const removalsPath = new URL('../database/removals.json', import.meta.url);

const raw = await readFile(contentPath, 'utf8');
const content = JSON.parse(raw);
const version = createHash('sha256').update(raw).digest('hex').slice(0, 12);
const marker = `content_sync_${version}`;

const client = createClient({url, authToken: process.env.TURSO_AUTH_TOKEN});

const columns = ['id', 'slug', 'kind', 'title', 'body', 'image', 'gallery', 'info', 'pedigree', 'categories', 'status', 'source_url', 'published_at', 'updated_at', 'version'];

function values(row) {
  return columns.map((column) => {
    const value = row[column];
    return typeof value === 'object' && value !== null ? JSON.stringify(value) : value;
  });
}

async function fullImport() {
  const schema = await readFile(schemaPath, 'utf8');
  const statements = schema
    .split(';')
    .map((sql) => sql.trim())
    .filter(Boolean)
    .map((sql) => ({
      sql: sql.replace(/^CREATE TABLE /, 'CREATE TABLE IF NOT EXISTS ').replace(/^CREATE UNIQUE INDEX /, 'CREATE UNIQUE INDEX IF NOT EXISTS '),
      args: [],
    }));
  for (const [table, rows] of Object.entries(content)) {
    if (!/^[a-z_]+$/.test(table)) throw new Error('Nome de tabela inválido.');
    for (const row of rows) {
      const keys = Object.keys(row);
      statements.push({
        sql: `INSERT INTO "${table}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
        args: keys.map((k) => (typeof row[k] === 'object' && row[k] !== null ? JSON.stringify(row[k]) : row[k])),
      });
    }
  }
  await client.batch(statements, 'write');
}

try {
  const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='entries'");
  let total = 0;
  if (tables.rows.length) {
    const count = await client.execute('SELECT COUNT(*) AS total FROM entries');
    total = Number(count.rows[0].total);
  }

  if (!total) {
    console.log('[content-sync] Banco vazio: importando conteúdo aprovado.');
    await fullImport();
    console.log(`[content-sync] Importação concluída (${content.entries.length} fichas).`);
  } else {
    const done = await client.execute({sql: 'SELECT value FROM settings WHERE key=?', args: [marker]});
    if (done.rows.length) {
      console.log(`[content-sync] Conteúdo ${version} já aplicado.`);
    } else {
      const statements = [];
      let updated = 0;
      for (const row of content.entries) {
        const current = await client.execute({sql: 'SELECT id, updated_at FROM entries WHERE id=? OR slug=?', args: [row.id, row.slug]});
        if (!current.rows.length) {
          statements.push({
            sql: `INSERT INTO entries (${columns.map((c) => `"${c}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
            args: values(row),
          });
          updated += 1;
          continue;
        }
        const existing = current.rows[0];
        if (String(existing.updated_at) >= String(row.updated_at)) continue;
        const updatable = columns.filter((c) => c !== 'id' && c !== 'version');
        const updatableValues = values(row).filter((_, i) => columns[i] !== 'id' && columns[i] !== 'version');
        statements.push({
          sql: `UPDATE entries SET ${updatable.map((c) => `"${c}"=?`).join(',')}, "version"=version+1 WHERE id=?`,
          args: [...updatableValues, existing.id],
        });
        updated += 1;
      }
      let removed = 0;
      try {
        const removals = JSON.parse(await readFile(removalsPath, 'utf8'));
        for (const item of removals) {
          statements.push({sql: 'DELETE FROM entries WHERE id=? OR slug=?', args: [item.id, item.slug]});
          removed += 1;
        }
      } catch {
        /* sem lista de remoções */
      }
      for (const setting of content.settings || []) {
        statements.push({
          sql: 'INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)',
          args: [setting.key, setting.value],
        });
      }
      statements.push({sql: 'INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', args: ['instagram', 'https://www.instagram.com/stud_pb/']});
      statements.push({sql: 'INSERT OR REPLACE INTO settings (key,value) VALUES (?,?)', args: [marker, '1']});
      await client.batch(statements, 'write');
      console.log(`[content-sync] Conteúdo ${version} aplicado: ${updated} fichas atualizadas, ${removed} removidas.`);
    }
  }
} catch (error) {
  console.error('[content-sync] Falha ao sincronizar conteúdo:', error instanceof Error ? error.message : error);
} finally {
  client.close();
}
