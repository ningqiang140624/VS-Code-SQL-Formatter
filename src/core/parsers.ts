import type { Parser as ParserInstance } from 'node-sql-parser';
import { Parser as MysqlParser } from 'node-sql-parser/build/mysql';
import { Parser as PostgresqlParser } from 'node-sql-parser/build/postgresql';
import { Parser as SqliteParser } from 'node-sql-parser/build/sqlite';
import { Parser as TransactsqlParser } from 'node-sql-parser/build/transactsql';
import { Parser as BigqueryParser } from 'node-sql-parser/build/bigquery';
import { Parser as MariadbParser } from 'node-sql-parser/build/mariadb';
import { Parser as Db2Parser } from 'node-sql-parser/build/db2';
import { Parser as TrinoParser } from 'node-sql-parser/build/trino';
import type { ParserBuild } from './dialects';

const FACTORIES: Record<ParserBuild, () => ParserInstance> = {
  mysql: () => new MysqlParser(),
  postgresql: () => new PostgresqlParser(),
  sqlite: () => new SqliteParser(),
  transactsql: () => new TransactsqlParser(),
  bigquery: () => new BigqueryParser(),
  mariadb: () => new MariadbParser(),
  db2: () => new Db2Parser(),
  trino: () => new TrinoParser(),
};

const cache = new Map<ParserBuild, ParserInstance | null>();

/** Lazily construct (and cache) one parser instance per dialect build. Returns null if loading fails. */
export function getParser(build: ParserBuild): ParserInstance | null {
  if (cache.has(build)) return cache.get(build) ?? null;
  try {
    const instance = FACTORIES[build]();
    cache.set(build, instance);
    return instance;
  } catch {
    cache.set(build, null);
    return null;
  }
}
