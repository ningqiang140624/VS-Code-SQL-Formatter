export const SQL_LANGUAGES = [
  'bigquery',
  'clickhouse',
  'db2',
  'db2i',
  'duckdb',
  'hive',
  'mariadb',
  'mysql',
  'n1ql',
  'plsql',
  'postgresql',
  'redshift',
  'singlestoredb',
  'snowflake',
  'spark',
  'sql',
  'sqlite',
  'tidb',
  'transactsql',
  'trino',
] as const;

export type SqlLanguage = (typeof SQL_LANGUAGES)[number];
export type DialectSetting = 'auto' | SqlLanguage;

export type ParserBuild =
  | 'mysql'
  | 'postgresql'
  | 'sqlite'
  | 'transactsql'
  | 'bigquery'
  | 'mariadb'
  | 'db2'
  | 'trino';

export type ValidatorTier = 'full' | 'partial' | 'lexical';

export interface DialectInfo {
  id: SqlLanguage;
  label: string;
  description: string;
  experimental?: boolean;
  /** Parser used for syntax validation; undefined means lexical checks + lint only. */
  parser?: { build: ParserBuild; tier: 'full' | 'partial' };
}

export const DIALECTS: Record<SqlLanguage, DialectInfo> = {
  bigquery: {
    id: 'bigquery',
    label: 'BigQuery',
    description: 'Google BigQuery (standard SQL)',
    parser: { build: 'bigquery', tier: 'partial' },
  },
  clickhouse: {
    id: 'clickhouse',
    label: 'ClickHouse',
    description: 'ClickHouse (experimental: formatting very large files is slow)',
    experimental: true,
  },
  db2: { id: 'db2', label: 'Db2', description: 'IBM Db2 for LUW', parser: { build: 'db2', tier: 'partial' } },
  db2i: { id: 'db2i', label: 'Db2 for IBM i', description: 'IBM Db2 for IBM i', parser: { build: 'db2', tier: 'partial' } },
  duckdb: { id: 'duckdb', label: 'DuckDB', description: 'DuckDB' },
  hive: { id: 'hive', label: 'Hive', description: 'Apache Hive' },
  mariadb: { id: 'mariadb', label: 'MariaDB', description: 'MariaDB', parser: { build: 'mariadb', tier: 'partial' } },
  mysql: { id: 'mysql', label: 'MySQL', description: 'MySQL', parser: { build: 'mysql', tier: 'full' } },
  n1ql: { id: 'n1ql', label: 'N1QL', description: 'Couchbase N1QL' },
  plsql: { id: 'plsql', label: 'PL/SQL', description: 'Oracle PL/SQL' },
  postgresql: {
    id: 'postgresql',
    label: 'PostgreSQL',
    description: 'PostgreSQL',
    parser: { build: 'postgresql', tier: 'full' },
  },
  redshift: {
    id: 'redshift',
    label: 'Redshift',
    description: 'Amazon Redshift (validated with the PostgreSQL parser)',
    parser: { build: 'postgresql', tier: 'partial' },
  },
  singlestoredb: {
    id: 'singlestoredb',
    label: 'SingleStoreDB',
    description: 'SingleStoreDB (validated with the MySQL parser)',
    parser: { build: 'mysql', tier: 'partial' },
  },
  snowflake: { id: 'snowflake', label: 'Snowflake', description: 'Snowflake' },
  spark: { id: 'spark', label: 'Spark SQL', description: 'Apache Spark SQL' },
  sql: { id: 'sql', label: 'SQL', description: 'Generic SQL (formatting + lexical checks)' },
  sqlite: { id: 'sqlite', label: 'SQLite', description: 'SQLite', parser: { build: 'sqlite', tier: 'partial' } },
  tidb: {
    id: 'tidb',
    label: 'TiDB',
    description: 'TiDB (validated with the MySQL parser)',
    parser: { build: 'mysql', tier: 'partial' },
  },
  transactsql: {
    id: 'transactsql',
    label: 'T-SQL',
    description: 'Microsoft SQL Server (Transact-SQL)',
    parser: { build: 'transactsql', tier: 'partial' },
  },
  trino: { id: 'trino', label: 'Trino', description: 'Trino / Presto', parser: { build: 'trino', tier: 'partial' } },
};

const LANGUAGE_ID_MAP: Record<string, SqlLanguage> = {
  mysql: 'mysql',
  mariadb: 'mariadb',
  pgsql: 'postgresql',
  postgres: 'postgresql',
  postgresql: 'postgresql',
  plsql: 'plsql',
  oraclesql: 'plsql',
  oracle: 'plsql',
  sqlite: 'sqlite',
  sqlite3: 'sqlite',
  transactsql: 'transactsql',
  tsql: 'transactsql',
  mssql: 'transactsql',
  sqlserver: 'transactsql',
  bigquery: 'bigquery',
  'sql-bigquery': 'bigquery',
  snowflake: 'snowflake',
  'snowflake-sql': 'snowflake',
  redshift: 'redshift',
  hive: 'hive',
  hql: 'hive',
  'hive-sql': 'hive',
  spark: 'spark',
  sparksql: 'spark',
  'spark-sql': 'spark',
  duckdb: 'duckdb',
  db2: 'db2',
  db2i: 'db2i',
  tidb: 'tidb',
  clickhouse: 'clickhouse',
  n1ql: 'n1ql',
  singlestoredb: 'singlestoredb',
  singlestore: 'singlestoredb',
  trino: 'trino',
  presto: 'trino',
  prestosql: 'trino',
};

const EXTENSION_MAP: Record<string, SqlLanguage> = {
  sql: 'sql',
  ddl: 'sql',
  dml: 'sql',
  q: 'sql',
  mysql: 'mysql',
  my: 'mysql',
  pgsql: 'postgresql',
  psql: 'postgresql',
  pg: 'postgresql',
  plsql: 'plsql',
  pks: 'plsql',
  pkb: 'plsql',
  pls: 'plsql',
  sqlite: 'sqlite',
  sqlite3: 'sqlite',
  tsql: 'transactsql',
  bq: 'bigquery',
  bigquery: 'bigquery',
  snowflake: 'snowflake',
  hql: 'hive',
  n1ql: 'n1ql',
};

/** Language IDs for which the extension registers formatters / diagnostics. */
export const SQL_LANGUAGE_IDS: string[] = Array.from(
  new Set(['sql', ...Object.keys(LANGUAGE_ID_MAP)]),
);

export type DialectSource = 'setting' | 'languageId' | 'fileName' | 'content' | 'fallback';

export interface DialectDetection {
  language: SqlLanguage;
  source: DialectSource;
  /** Human readable reason, e.g. the matched content hint. */
  evidence: string;
}

export function isSqlLanguage(value: unknown): value is SqlLanguage {
  return typeof value === 'string' && (SQL_LANGUAGES as readonly string[]).includes(value);
}

/** Normalize a configured dialect value; invalid values fall back to auto. */
export function normalizeDialectSetting(value: unknown): DialectSetting {
  if (value === 'auto') return 'auto';
  if (value === 'tsql') return 'transactsql';
  if (isSqlLanguage(value)) return value;
  return 'auto';
}

export function sqlLanguageFromLanguageId(languageId: string): SqlLanguage | undefined {
  if (languageId === 'sql') return undefined;
  return LANGUAGE_ID_MAP[languageId.toLowerCase()];
}

export function sqlLanguageFromFileName(fileName: string): SqlLanguage | undefined {
  const base = fileName.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return undefined;
  const ext = base.slice(dot + 1).toLowerCase();
  return EXTENSION_MAP[ext];
}

/** Remove comments and single-quoted string contents before applying content heuristics. */
function stripNoise(sql: string): string {
  return sql
    .slice(0, 8192)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:''|\\.|[^'\\])*'/g, "''");
}

export interface ContentHints {
  language: SqlLanguage;
  evidence: string;
}

/**
 * Strong, deterministic content hints. Ambiguous SQL (plain SELECT ... FROM ...) returns
 * undefined so that the generic `sql` dialect is used instead of guessing.
 */
export function detectDialectFromContent(sql: string): ContentHints | undefined {
  const text = stripNoise(sql);
  const hasBacktick = /`[^`\n]+`/.test(text);
  const hasBracketIdent = /\[[A-Za-z_][\w ]*\]/.test(text);

  if (
    /\bUNNEST\s*\(/i.test(text) ||
    /\bSTRUCT\s*</i.test(text) ||
    /\bARRAY\s*</i.test(text) ||
    (hasBacktick && /\bQUALIFY\b/i.test(text))
  ) {
    return { language: 'bigquery', evidence: 'BigQuery-specific syntax (UNNEST/STRUCT/ARRAY/QUALIFY)' };
  }

  if (
    /^[ \t]*GO[ \t]*;?[ \t]*$/im.test(text) ||
    /\bSELECT\s+(?:DISTINCT\s+)?TOP\b/i.test(text) ||
    /\bDECLARE\s+@\w+/i.test(text) ||
    hasBracketIdent ||
    /\bNOLOCK\b/i.test(text)
  ) {
    return { language: 'transactsql', evidence: 'T-SQL-specific syntax (GO/TOP/[identifier]/@variable/NOLOCK)' };
  }

  if (
    /::/.test(text) ||
    /\$\d+\b/.test(text) ||
    /\bILIKE\b/i.test(text) ||
    /\bON\s+CONFLICT\b/i.test(text) ||
    /\bRETURNING\b/i.test(text) ||
    /\bSKIP\s+LOCKED\b/i.test(text) ||
    /\$\$/.test(text)
  ) {
    return { language: 'postgresql', evidence: 'PostgreSQL-specific syntax (::/$1/ILIKE/ON CONFLICT/RETURNING/$$)' };
  }

  if (/^[ \t]*PRAGMA\b/im.test(text) || /\bAUTOINCREMENT\b/i.test(text) || /\bGLOB\b/i.test(text)) {
    return { language: 'sqlite', evidence: 'SQLite-specific syntax (PRAGMA/AUTOINCREMENT/GLOB)' };
  }

  if (
    hasBacktick ||
    /\bAUTO_INCREMENT\b/i.test(text) ||
    /\bON\s+DUPLICATE\s+KEY\b/i.test(text) ||
    /\bLIMIT\s+\d+\s*,\s*\d+/i.test(text) ||
    /\bENGINE\s*=\s*\w+/i.test(text)
  ) {
    return { language: 'mysql', evidence: 'MySQL-specific syntax (`identifier`/AUTO_INCREMENT/ON DUPLICATE KEY/LIMIT n,m)' };
  }

  return undefined;
}

export interface DetectDialectInput {
  configured: string;
  languageId: string;
  fileName: string;
  text: string;
  autoDetect: boolean;
}

export function detectDialect(input: DetectDialectInput): DialectDetection {
  const configured = normalizeDialectSetting(input.configured);
  if (configured !== 'auto') {
    return { language: configured, source: 'setting', evidence: `sqlkit.dialect = ${configured}` };
  }

  const fromLanguage = sqlLanguageFromLanguageId(input.languageId);
  if (fromLanguage) {
    return { language: fromLanguage, source: 'languageId', evidence: `language mode "${input.languageId}"` };
  }

  const fromFile = sqlLanguageFromFileName(input.fileName);
  if (fromFile && fromFile !== 'sql') {
    return { language: fromFile, source: 'fileName', evidence: `file name "${input.fileName}"` };
  }

  if (input.autoDetect) {
    const hints = detectDialectFromContent(input.text);
    if (hints) {
      return { language: hints.language, source: 'content', evidence: hints.evidence };
    }
  }

  return { language: 'sql', source: 'fallback', evidence: 'generic SQL fallback' };
}
