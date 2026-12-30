import type { SqlLanguage } from './dialects';

/**
 * Static vocabulary for SQL completion. Curated by hand instead of scraping the parsers:
 * the lists stay small, predictable and free of parser-specific noise.
 */

const BASE_KEYWORDS = [
  'ADD', 'ALL', 'ALTER', 'AND', 'ANY', 'AS', 'ASC', 'BEGIN', 'BETWEEN', 'BY',
  'CALL', 'CASCADE', 'CASE', 'CAST', 'CHECK', 'COLLATE', 'COLUMN', 'COMMIT', 'CONSTRAINT', 'CREATE',
  'CROSS', 'CURRENT', 'CURRENT_DATE', 'CURRENT_TIME', 'CURRENT_TIMESTAMP', 'DATABASE', 'DEFAULT', 'DELETE', 'DESC', 'DISTINCT',
  'DO', 'DROP', 'ELSE', 'END', 'ESCAPE', 'EXCEPT', 'EXEC', 'EXECUTE', 'EXISTS', 'EXPLAIN',
  'FALSE', 'FETCH', 'FIRST', 'FOR', 'FOREIGN', 'FROM', 'FULL', 'GROUP', 'HAVING', 'IF',
  'IN', 'INDEX', 'INNER', 'INSERT', 'INTERSECT', 'INTO', 'IS', 'JOIN', 'KEY', 'LEFT',
  'LIKE', 'LIMIT', 'MERGE', 'NATURAL', 'NOT', 'NULL', 'OFFSET', 'ON', 'OR', 'ORDER',
  'OUTER', 'OVER', 'PARTITION', 'PRIMARY', 'PROCEDURE', 'REFERENCES', 'RENAME', 'REPLACE', 'RETURN', 'RETURNING',
  'REVOKE', 'RIGHT', 'ROLLBACK', 'ROW', 'ROWS', 'SAVEPOINT', 'SCHEMA', 'SELECT', 'SET', 'TABLE',
  'TEMPORARY', 'THEN', 'TO', 'TOP', 'TRANSACTION', 'TRIGGER', 'TRUE', 'TRUNCATE', 'UNION', 'UNIQUE',
  'UPDATE', 'USING', 'VALUES', 'VIEW', 'WHEN', 'WHERE', 'WINDOW', 'WITH', 'WITHOUT',
];

const MYSQL_KEYWORDS = [
  'AUTO_INCREMENT', 'ENGINE', 'CHARSET', 'UNSIGNED', 'ZEROFILL', 'STRAIGHT_JOIN', 'FORCE', 'IGNORE', 'SHOW', 'DESCRIBE',
  'USE', 'DUPLICATE', 'HIGH_PRIORITY', 'LOW_PRIORITY', 'DELAYED', 'LOCK', 'UNLOCK', 'REGEXP', 'RLIKE', 'BINARY',
  'DIV', 'SQL_CALC_FOUND_ROWS', 'FULLTEXT', 'SPATIAL', 'ALGORITHM', 'DEFINER', 'SQL', 'SECURITY', 'EXPLAIN', 'KEYS',
];

const POSTGRES_KEYWORDS = [
  'ILIKE', 'SIMILAR', 'LATERAL', 'MATERIALIZED', 'CONCURRENTLY', 'VACUUM', 'ANALYZE', 'NOTHING', 'CONFLICT', 'TABLESAMPLE',
  'FILTER', 'WITHIN', 'ARRAY', 'JSONB', 'SERIAL', 'BIGSERIAL', 'GENERATED', 'IDENTITY', 'EXTENSION', 'SEQUENCE',
  'DEFERRABLE', 'RESTRICT', 'INITIALLY', 'EXCLUDING', 'INCLUDING', 'INHERITS', 'OWNER', 'TABLESPACE', 'GRANT', 'UNLOGGED',
  'REFRESH', 'AGGREGATE', 'OPERATOR', 'DOMAIN', 'ENUM', 'COLLATION', 'RETURNING',
];

const TSQL_KEYWORDS = [
  'GO', 'IDENTITY', 'OUTPUT', 'PIVOT', 'UNPIVOT', 'NOCOUNT', 'NOLOCK', 'UPDLOCK', 'ROWLOCK', 'HOLDLOCK',
  'PRINT', 'THROW', 'RAISERROR', 'TRY', 'CATCH', 'TRAN', 'APPLY', 'OPTION', 'RECOMPILE', 'MAXDOP',
  'DECLARE', 'WHILE', 'BREAK', 'CONTINUE', 'GOTO', 'WAITFOR', 'OPENROWSET', 'OPENQUERY', 'NEXT', 'VALUE',
  'XML', 'JSON', 'READONLY', 'TABLE', 'OFF', 'STATISTICS', 'IO', 'TIME', 'PROFILE',
];

const BIGQUERY_KEYWORDS = [
  'UNNEST', 'STRUCT', 'ARRAY', 'QUALIFY', 'PIVOT', 'UNPIVOT', 'TABLESAMPLE', 'PARTITION', 'CLUSTER', 'OPTIONS',
  'ASSERT', 'ERROR', 'ELSEIF', 'LOOP', 'WHILE', 'BREAK', 'CONTINUE', 'EXTERNAL', 'FUNCTION', 'SCRIPT',
  'BIGNUMERIC', 'SAFE', 'OFFSET', 'ORDINAL', 'PROTO', 'DEFINE', 'TABLE', 'SNAPSHOT', 'RANGE', 'SYSTEM_TIME',
];

const SQLITE_KEYWORDS = [
  'PRAGMA', 'AUTOINCREMENT', 'VACUUM', 'ATTACH', 'DETACH', 'REINDEX', 'GLOB', 'MATCH', 'ABORT', 'FAIL',
  'CONFLICT', 'INDEXED', 'ROWID', 'VIRTUAL', 'GENERATED', 'ALWAYS', 'STORED', 'RETURNING', 'EXCLUSIVE', 'IMMEDIATE',
  'DEFERRED', 'TEMP', 'QUERY', 'PLAN', 'TRIGGER', 'WITHOUT',
];

const SNOWFLAKE_KEYWORDS = [
  'QUALIFY', 'ILIKE', 'PIVOT', 'UNPIVOT', 'FLATTEN', 'LATERAL', 'SAMPLE', 'CLONE', 'STAGE', 'COPY',
  'PUT', 'GET', 'TASK', 'STREAM', 'WAREHOUSE', 'VARIANT', 'IDENTIFIER', 'FILE', 'FORMAT', 'PATTERN',
  'OVERWRITE', 'MATCH_RECOGNIZE', 'TRY_CAST', 'PIPE', 'DYNAMIC', 'ICEBERG', 'DIRECTORY', 'REFRESH',
];

const DUCKDB_KEYWORDS = [
  'PIVOT', 'UNPIVOT', 'QUALIFY', 'EXCLUDE', 'COLUMNS', 'ATTACH', 'DETACH', 'COPY', 'EXPORT', 'IMPORT',
  'SUMMARIZE', 'INSTALL', 'LOAD', 'STRUCT', 'MAP', 'LIST', 'ASOF', 'SEMI', 'ANTI', 'POSITIONAL',
  'NAME', 'INSTANTLY', 'REPLACE', 'UNION', 'BY',
];

const HIVE_KEYWORDS = [
  'LATERAL', 'EXPLODE', 'PARTITIONED', 'CLUSTERED', 'SORTED', 'STORED', 'LOCATION', 'TBLPROPERTIES', 'OVERWRITE', 'DIRECTORY',
  'DISTRIBUTE', 'SORT', 'TRANSFORM', 'MAP', 'REDUCE', 'REFRESH', 'CACHE', 'UNCACHE', 'EXTERNAL', 'SERDE',
  'TERMINATED', 'DELIMITED', 'LINES', 'USING', 'ROW', 'FORMAT', 'INPUTFORMAT', 'OUTPUTFORMAT',
];

const TRINO_KEYWORDS = [
  'UNNEST', 'LATERAL', 'ORDINALITY', 'TRY', 'ROW', 'JSON', 'TABLESAMPLE', 'MATERIALIZED', 'GRANT', 'DENY',
  'REVOKE', 'VIEW', 'INVOKER', 'DEFINER', 'SECURITY', 'COMMENT', 'WITH',
];

const PLSQL_KEYWORDS = [
  'EXCEPTION', 'CURSOR', 'OPEN', 'CLOSE', 'PACKAGE', 'BODY', 'IS', 'RAISE', 'PRAGMA', 'AUTONOMOUS_TRANSACTION',
  'ROWNUM', 'CONNECT', 'START', 'LEVEL', 'PRIOR', 'SYSDATE', 'DECLARE', 'ELSIF', 'EXIT', 'IN',
  'OUT', 'NOCOPY', 'TYPE', 'RECORD', 'BULK', 'COLLECT', 'ELSIF', 'LOOP', 'WHILE',
];

const N1QL_KEYWORDS = [
  'USE', 'KEYS', 'META', 'NEST', 'UNNEST', 'LET', 'LETTING', 'RAW', 'ELEMENT', 'SATISFIES',
  'COLLECTION', 'OBJECT', 'ARRAY', 'EVERY', 'FILTER', 'RETURNING', 'UPSERT', 'BUILD', 'COVERED', 'MISSING',
  'KS', 'EACH', 'FIRST', 'WITHIN', 'OUTER', 'FROM', 'WHERE',
];

const CLICKHOUSE_KEYWORDS = [
  'PREWHERE', 'SETTINGS', 'FINAL', 'SAMPLE', 'FORMAT', 'ENGINE', 'TTL', 'MATERIALIZED', 'ALIAS', 'CODEC',
  'GRANULARITY', 'GLOBAL', 'ASOF', 'SEMI', 'ANTI', 'TOTALS', 'ROLLUP', 'CUBE', 'GROUPING', 'SETS',
  'OUTFILE', 'DICTIONARY', 'ATTACH', 'DETACH', 'OPTIMIZE', 'SYSTEM', 'KILL', 'MUTATION', 'EXCHANGE', 'WATCH',
];

const DB2_KEYWORDS = [
  'FETCH', 'ROWS', 'ONLY', 'UR', 'CS', 'RS', 'RR', 'OPTIMIZE', 'READ', 'NEXTVAL',
  'PREVVAL', 'OVERRIDING', 'IDENTITY', 'GENERATED', 'ALWAYS', 'ORGANIZE', 'GRANT', 'REVOKE', 'LOAD', 'EXPORT',
  'IMPORT', 'RUNSTATS', 'REORG', 'MINIMIZE', 'LOCKING', 'SKIP', 'LOCKED', 'DATA', 'FINAL',
];

const MYSQL_TYPES = [
  'TINYTEXT', 'MEDIUMTEXT', 'LONGTEXT', 'TINYBLOB', 'MEDIUMBLOB', 'LONGBLOB', 'DATETIME', 'YEAR', 'UNSIGNED', 'ZEROFILL',
];

const POSTGRES_TYPES = [
  'SERIAL', 'BIGSERIAL', 'SMALLSERIAL', 'BYTEA', 'INET', 'CIDR', 'MACADDR', 'TIMESTAMPTZ', 'OID', 'REGCLASS',
  'TSVECTOR', 'TSQUERY', 'POLYGON', 'CIRCLE', 'BOX', 'LINE', 'PATH', 'INT4', 'INT8', 'FLOAT8', 'FLOAT4',
];

const TSQL_TYPES = [
  'NVARCHAR', 'NCHAR', 'NTEXT', 'UNIQUEIDENTIFIER', 'SMALLDATETIME', 'DATETIME2', 'DATETIMEOFFSET', 'SMALLMONEY', 'IMAGE', 'SYSNAME',
  'SQL_VARIANT', 'ROWVERSION', 'HIERARCHYID',
];

const BIGQUERY_TYPES = [
  'INT64', 'FLOAT64', 'BIGNUMERIC', 'BYTES', 'STRING', 'STRUCT', 'ARRAY', 'DATETIME', 'GEOGRAPHY', 'RANGE',
];

const SNOWFLAKE_TYPES = [
  'VARIANT', 'OBJECT', 'NUMBER', 'TIMESTAMP_NTZ', 'TIMESTAMP_LTZ', 'TIMESTAMP_TZ', 'FLOAT', 'GEOGRAPHY', 'GEOMETRY',
];

const PLSQL_TYPES = [
  'VARCHAR2', 'NVARCHAR2', 'NUMBER', 'BINARY_INTEGER', 'PLS_INTEGER', 'RAW', 'ROWID', 'UROWID', 'NCLOB', 'BFILE',
  'LONG', 'XMLTYPE', 'SYS_REFCURSOR',
];

const CLICKHOUSE_TYPES = [
  'Int8', 'Int16', 'Int32', 'Int64', 'UInt8', 'UInt16', 'UInt32', 'UInt64', 'Float32', 'Float64',
  'String', 'FixedString', 'DateTime', 'DateTime64', 'Date32', 'UUID', 'Nullable', 'Tuple', 'Map', 'LowCardinality',
  'Decimal', 'Enum8', 'Enum16', 'AggregateFunction', 'SimpleAggregateFunction',
];

const DUCKDB_TYPES = [
  'HUGEINT', 'UHUGEINT', 'UTINYINT', 'USMALLINT', 'UINTEGER', 'UBIGINT', 'TIMESTAMPTZ', 'STRUCT', 'LIST', 'MAP',
  'UNION', 'ENUM', 'BIT', 'JSON', 'INTERVAL',
];

const TRINO_TYPES = [
  'BIGINT', 'INTEGER', 'SMALLINT', 'TINYINT', 'REAL', 'DOUBLE', 'DECIMAL', 'VARBINARY', 'TIME', 'TIMESTAMP',
  'TIMESTAMP WITH TIME ZONE', 'INTERVAL', 'ARRAY', 'MAP', 'ROW', 'JSON', 'UUID', 'IPADDRESS',
];

const HIVE_TYPES = [
  'STRING', 'BIGINT', 'INT', 'SMALLINT', 'TINYINT', 'BOOLEAN', 'FLOAT', 'DOUBLE', 'DECIMAL', 'BINARY',
  'TIMESTAMP', 'DATE', 'ARRAY', 'MAP', 'STRUCT', 'UNIONTYPE',
];

const N1QL_TYPES = ['STRING', 'NUMBER', 'BOOLEAN', 'ARRAY', 'OBJECT', 'BINARY'];

const DB2_TYPES = [
  'SMALLINT', 'INTEGER', 'BIGINT', 'DECIMAL', 'NUMERIC', 'REAL', 'DOUBLE', 'FLOAT', 'CHARACTER', 'VARCHAR',
  'CLOB', 'BLOB', 'GRAPHIC', 'VARGRAPHIC', 'DBCLOB', 'DATE', 'TIME', 'TIMESTAMP', 'XML', 'ROWID', 'DECFLOAT',
];

const MYSQL_FUNCTIONS = [
  'IF', 'IFNULL', 'DATE_FORMAT', 'STR_TO_DATE', 'GROUP_CONCAT', 'FIND_IN_SET', 'CURDATE', 'CURTIME', 'DATE_ADD', 'DATE_SUB',
  'DATEDIFF', 'UNIX_TIMESTAMP', 'FROM_UNIXTIME', 'CONCAT_WS', 'JSON_OBJECT', 'JSON_ARRAY', 'JSON_EXTRACT', 'LAST_INSERT_ID', 'UUID', 'MD5',
  'SHA1', 'SHA2', 'RAND', 'TRUNCATE', 'SUBSTRING_INDEX', 'CONVERT_TZ', 'TIMESTAMPDIFF', 'TIMESTAMPADD', 'YEAR', 'MONTH',
  'DAY', 'HOUR', 'MINUTE', 'SECOND',
];

const POSTGRES_FUNCTIONS = [
  'ARRAY_AGG', 'STRING_AGG', 'JSONB_BUILD_OBJECT', 'JSONB_EXTRACT_PATH_TEXT', 'REGEXP_MATCHES', 'TO_CHAR', 'TO_DATE', 'TO_TIMESTAMP', 'TO_NUMBER', 'AGE',
  'GENERATE_SERIES', 'UNNEST', 'CONCAT_WS', 'SPLIT_PART', 'BOOL_AND', 'BOOL_OR', 'GEN_RANDOM_UUID', 'RANDOM', 'DATE_PART', 'MAKE_DATE',
];

const TSQL_FUNCTIONS = [
  'ISNULL', 'LEN', 'GETDATE', 'GETUTCDATE', 'DATEADD', 'DATEDIFF', 'DATEPART', 'TRY_CAST', 'TRY_CONVERT', 'IIF',
  'CHOOSE', 'NEWID', 'SCOPE_IDENTITY', 'STUFF', 'CHARINDEX', 'PATINDEX', 'FORMAT', 'SYSDATETIME', 'OBJECT_ID', 'IDENT_CURRENT',
  'DATALENGTH', 'ERROR_MESSAGE', 'ISNUMERIC',
];

const BIGQUERY_FUNCTIONS = [
  'SAFE_CAST', 'FORMAT_DATE', 'PARSE_DATE', 'DATE_TRUNC', 'ARRAY_AGG', 'STRING_AGG', 'GENERATE_ARRAY', 'GENERATE_DATE_ARRAY', 'APPROX_COUNT_DISTINCT', 'TIMESTAMP_TRUNC',
  'JSON_EXTRACT', 'JSON_EXTRACT_SCALAR', 'JSON_VALUE', 'REGEXP_EXTRACT', 'SAFE_DIVIDE', 'SAFE_MULTIPLY', 'SAFE_SUBTRACT',
];

const SQLITE_FUNCTIONS = [
  'IFNULL', 'GLOB', 'INSTR', 'SUBSTR', 'TYPEOF', 'STRFTIME', 'JULIANDAY', 'DATE', 'TIME', 'DATETIME',
  'RANDOM', 'HEX', 'QUOTE', 'GROUP_CONCAT', 'LAST_INSERT_ROWID', 'CHANGES', 'TOTAL_CHANGES', 'SQLITE_VERSION', 'PRINTF', 'UNIXEPOCH',
];

const SNOWFLAKE_FUNCTIONS = [
  'IFNULL', 'IFF', 'NVL', 'NVL2', 'TRY_CAST', 'TRY_TO_NUMBER', 'TO_VARCHAR', 'TO_NUMBER', 'TO_DATE', 'TO_TIMESTAMP',
  'DATEADD', 'DATEDIFF', 'OBJECT_CONSTRUCT', 'FLATTEN', 'PARSE_JSON', 'SPLIT_PART', 'CONTAINS', 'REGEXP_LIKE', 'LISTAGG', 'GENERATOR',
];

const DUCKDB_FUNCTIONS = [
  'LIST_VALUE', 'RANGE', 'GENERATE_SERIES', 'STRUCT_PACK', 'STRFTIME', 'EPOCH', 'REGEXP_MATCHES', 'ARG_MAX', 'ARG_MIN', 'QUANTILE_CONT',
  'APPROX_COUNT_DISTINCT', 'READ_CSV', 'READ_CSV_AUTO', 'READ_PARQUET', 'READ_JSON', 'TRY_CAST', 'LIST_AGG', 'ARRAY_AGG', 'STRING_AGG',
];

const TRINO_FUNCTIONS = [
  'APPROX_DISTINCT', 'ARBITRARY', 'ELEMENT_AT', 'CARDINALITY', 'FLATTEN', 'TRANSFORM', 'FILTER', 'ZIP', 'SEQUENCE', 'DATE_ADD',
  'DATE_DIFF', 'FROM_UNIXTIME', 'TO_UNIXTIME', 'JSON_EXTRACT', 'JSON_EXTRACT_SCALAR', 'TRY_CAST', 'TYPEOF', 'ARRAY_AGG', 'MAP_AGG', 'MULTIMAP_AGG',
  'REDUCE', 'ARRAY_JOIN', 'CONTAINS',
];

const HIVE_FUNCTIONS = [
  'NVL', 'NVL2', 'COLLECT_SET', 'COLLECT_LIST', 'EXPLODE', 'POSEXPLODE', 'CONCAT_WS', 'DATE_ADD', 'DATE_SUB', 'DATEDIFF',
  'FROM_UNIXTIME', 'UNIX_TIMESTAMP', 'TO_DATE', 'SPLIT', 'SIZE', 'MAP_KEYS', 'MAP_VALUES', 'ARRAY_CONTAINS', 'GET_JSON_OBJECT', 'PERCENTILE_APPROX',
  'REGEXP_EXTRACT', 'SUBSTR',
];

const PLSQL_FUNCTIONS = [
  'NVL', 'NVL2', 'DECODE', 'TO_CHAR', 'TO_DATE', 'TO_NUMBER', 'SYSDATE', 'SYSTIMESTAMP', 'ADD_MONTHS', 'MONTHS_BETWEEN',
  'LAST_DAY', 'TRUNC', 'INSTR', 'SUBSTR', 'REGEXP_LIKE', 'REGEXP_SUBSTR', 'REGEXP_REPLACE', 'LISTAGG', 'DBMS_OUTPUT', 'USER',
];

const CLICKHOUSE_FUNCTIONS = [
  'toInt8', 'toInt16', 'toInt32', 'toInt64', 'toUInt8', 'toUInt32', 'toUInt64', 'toFloat64', 'toString', 'toDate',
  'toDateTime', 'toDateTime64', 'formatDateTime', 'now', 'today', 'yesterday', 'count', 'uniq', 'uniqExact', 'groupArray',
  'arrayJoin', 'splitByString', 'splitByChar', 'concat', 'substring', 'lower', 'upper', 'if', 'multiIf', 'coalesce',
  'toStartOfDay', 'toStartOfMonth', 'toStartOfYear', 'sumIf', 'countIf', 'avgIf', 'quantile', 'argMax', 'argMin', 'dateDiff',
  'dateAdd', 'JSONExtractString',
];

const DB2_FUNCTIONS = [
  'COALESCE', 'VALUE', 'LOCATE', 'POSSTR', 'SUBSTR', 'VARCHAR_FORMAT', 'TIMESTAMPDIFF', 'DAYS', 'ROWNUMBER', 'ROW_NUMBER',
  'DIGITS', 'RAISE_ERROR', 'CHAR_LENGTH', 'LTRIM', 'RTRIM', 'CURRENT_DATE', 'CURRENT_TIMESTAMP',
];

const N1QL_FUNCTIONS = [
  'IFMISSING', 'IFNULL', 'IFMISSINGORNULL', 'TO_STR', 'TO_NUM', 'TO_ARR', 'TO_OBJ', 'ARRAY_AGG', 'ARRAY_LENGTH', 'ARRAY_FLATTEN',
  'META', 'OBJECT_ADD', 'OBJECT_REMOVE', 'OBJECT_LENGTH', 'GET', 'NOW_MILLIS', 'NOW_STR', 'CLOCK_MILLIS', 'UUID', 'MILLIS',
  'DURATION_TO_STR',
];

const BASE_DATA_TYPES = [
  'INTEGER', 'INT', 'SMALLINT', 'BIGINT', 'TINYINT', 'DECIMAL', 'NUMERIC', 'FLOAT', 'REAL', 'DOUBLE',
  'BOOLEAN', 'BOOL', 'CHAR', 'VARCHAR', 'TEXT', 'DATE', 'TIME', 'TIMESTAMP', 'DATETIME', 'BLOB',
  'CLOB', 'BINARY', 'VARBINARY', 'BIT', 'JSON', 'JSONB', 'UUID', 'INTERVAL', 'ENUM', 'SET',
  'MONEY', 'XML', 'ARRAY', 'STRUCT', 'GEOGRAPHY', 'GEOMETRY',
];

const BASE_FUNCTIONS = [
  'ABS', 'AVG', 'CEIL', 'CEILING', 'CHAR_LENGTH', 'COALESCE', 'CONCAT', 'COUNT', 'CUME_DIST', 'DENSE_RANK',
  'EXP', 'EXTRACT', 'FIRST_VALUE', 'FLOOR', 'GREATEST', 'LAG', 'LAST_VALUE', 'LEAD', 'LEAST', 'LENGTH',
  'LN', 'LOG', 'LOWER', 'LTRIM', 'MAX', 'MIN', 'MOD', 'NOW', 'NTH_VALUE', 'NTILE',
  'NULLIF', 'PERCENT_RANK', 'POSITION', 'POWER', 'RANK', 'REGEXP_REPLACE', 'REPLACE', 'ROUND', 'ROW_NUMBER', 'RTRIM',
  'SIGN', 'SQRT', 'SUBSTRING', 'SUM', 'TRIM', 'TRUNC', 'UPPER', 'CONVERT', 'DATE_TRUNC', 'IFNULL',
  'ARRAY_AGG', 'STRING_AGG', 'JSON_EXTRACT',
];

/** Keyword fragments commonly used inside a CREATE TABLE column definition. */
export const COLUMN_CONSTRAINT_SNIPPETS = [
  'PRIMARY KEY', 'NOT NULL', 'NULL', 'DEFAULT', 'UNIQUE', 'REFERENCES', 'CHECK', 'CONSTRAINT',
  'AUTO_INCREMENT', 'COLLATE', 'COMMENT', 'GENERATED ALWAYS AS', 'FOREIGN KEY', 'INDEX',
];

export interface SnippetDefinition {
  id: string;
  label: string;
  body: string;
}

export const SNIPPETS: SnippetDefinition[] = [
  { id: 'selectFrom', label: 'SELECT ... FROM ...', body: 'SELECT ${1:*}\nFROM ${2:table}\nWHERE ${3:condition};' },
  { id: 'selectStar', label: 'SELECT * FROM', body: 'SELECT *\nFROM ${1:table};' },
  { id: 'insertInto', label: 'INSERT INTO', body: 'INSERT INTO ${1:table} (${2:column})\nVALUES (${3:value});' },
  { id: 'updateSet', label: 'UPDATE ... SET', body: 'UPDATE ${1:table}\nSET ${2:column} = ${3:value}\nWHERE ${4:condition};' },
  { id: 'deleteFrom', label: 'DELETE FROM', body: 'DELETE FROM ${1:table}\nWHERE ${2:condition};' },
  { id: 'createTable', label: 'CREATE TABLE', body: 'CREATE TABLE ${1:table} (\n  ${2:id} ${3:INT} PRIMARY KEY,\n  ${4:name} ${5:VARCHAR(255)}\n);' },
  { id: 'createView', label: 'CREATE VIEW', body: 'CREATE VIEW ${1:view} AS\nSELECT ${2:*}\nFROM ${3:table};' },
  { id: 'createIndex', label: 'CREATE INDEX', body: 'CREATE INDEX ${1:index_name} ON ${2:table} (${3:column});' },
  { id: 'joinOn', label: 'JOIN ... ON', body: 'JOIN ${1:table} ON ${2:left} = ${3:right}' },
  { id: 'leftJoinOn', label: 'LEFT JOIN ... ON', body: 'LEFT JOIN ${1:table} ON ${2:left} = ${3:right}' },
  { id: 'caseWhen', label: 'CASE WHEN', body: 'CASE\n  WHEN ${1:condition} THEN ${2:result}\n  ELSE ${3:default}\nEND' },
  { id: 'withCte', label: 'WITH cte AS', body: 'WITH ${1:cte} AS (\n  SELECT ${2:*}\n  FROM ${3:table}\n)\nSELECT *\nFROM ${1:cte};' },
  { id: 'groupBy', label: 'GROUP BY', body: 'GROUP BY ${1:column}' },
  { id: 'orderBy', label: 'ORDER BY', body: 'ORDER BY ${1:column} ${2:ASC}' },
];

export const DIALECT_KEYWORDS: Partial<Record<SqlLanguage, string[]>> = {
  mysql: MYSQL_KEYWORDS,
  mariadb: MYSQL_KEYWORDS,
  tidb: MYSQL_KEYWORDS,
  singlestoredb: MYSQL_KEYWORDS,
  postgresql: POSTGRES_KEYWORDS,
  redshift: POSTGRES_KEYWORDS,
  transactsql: TSQL_KEYWORDS,
  bigquery: BIGQUERY_KEYWORDS,
  sqlite: SQLITE_KEYWORDS,
  snowflake: SNOWFLAKE_KEYWORDS,
  duckdb: DUCKDB_KEYWORDS,
  hive: HIVE_KEYWORDS,
  spark: HIVE_KEYWORDS,
  trino: TRINO_KEYWORDS,
  plsql: PLSQL_KEYWORDS,
  n1ql: N1QL_KEYWORDS,
  clickhouse: CLICKHOUSE_KEYWORDS,
  db2: DB2_KEYWORDS,
  db2i: DB2_KEYWORDS,
};

export const DIALECT_DATA_TYPES: Partial<Record<SqlLanguage, string[]>> = {
  mysql: MYSQL_TYPES,
  mariadb: MYSQL_TYPES,
  tidb: MYSQL_TYPES,
  singlestoredb: MYSQL_TYPES,
  postgresql: POSTGRES_TYPES,
  redshift: POSTGRES_TYPES,
  transactsql: TSQL_TYPES,
  bigquery: BIGQUERY_TYPES,
  sqlite: ['INTEGER', 'REAL', 'TEXT', 'BLOB', 'NUMERIC'],
  snowflake: SNOWFLAKE_TYPES,
  plsql: PLSQL_TYPES,
  clickhouse: CLICKHOUSE_TYPES,
  duckdb: DUCKDB_TYPES,
  trino: TRINO_TYPES,
  hive: HIVE_TYPES,
  spark: HIVE_TYPES,
  n1ql: N1QL_TYPES,
  db2: DB2_TYPES,
  db2i: DB2_TYPES,
};

export const DIALECT_FUNCTIONS: Partial<Record<SqlLanguage, string[]>> = {
  mysql: MYSQL_FUNCTIONS,
  mariadb: MYSQL_FUNCTIONS,
  tidb: MYSQL_FUNCTIONS,
  singlestoredb: MYSQL_FUNCTIONS,
  postgresql: POSTGRES_FUNCTIONS,
  redshift: POSTGRES_FUNCTIONS,
  transactsql: TSQL_FUNCTIONS,
  bigquery: BIGQUERY_FUNCTIONS,
  sqlite: SQLITE_FUNCTIONS,
  snowflake: SNOWFLAKE_FUNCTIONS,
  duckdb: DUCKDB_FUNCTIONS,
  trino: TRINO_FUNCTIONS,
  hive: HIVE_FUNCTIONS,
  spark: HIVE_FUNCTIONS,
  plsql: PLSQL_FUNCTIONS,
  clickhouse: CLICKHOUSE_FUNCTIONS,
  db2: DB2_FUNCTIONS,
  db2i: DB2_FUNCTIONS,
  n1ql: N1QL_FUNCTIONS,
};

function mergeUnique(base: string[], extra: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of [...(extra ?? []), ...base]) {
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

const keywordCache = new Map<SqlLanguage, string[]>();
const dataTypeCache = new Map<SqlLanguage, string[]>();
const functionCache = new Map<SqlLanguage, string[]>();

export function keywordsForDialect(dialect: SqlLanguage): string[] {
  let list = keywordCache.get(dialect);
  if (!list) {
    list = mergeUnique(BASE_KEYWORDS, DIALECT_KEYWORDS[dialect]);
    keywordCache.set(dialect, list);
  }
  return list;
}

export function dataTypesForDialect(dialect: SqlLanguage): string[] {
  let list = dataTypeCache.get(dialect);
  if (!list) {
    list = mergeUnique(BASE_DATA_TYPES, DIALECT_DATA_TYPES[dialect]);
    dataTypeCache.set(dialect, list);
  }
  return list;
}

export function functionsForDialect(dialect: SqlLanguage): string[] {
  let list = functionCache.get(dialect);
  if (!list) {
    list = mergeUnique(BASE_FUNCTIONS, DIALECT_FUNCTIONS[dialect]);
    functionCache.set(dialect, list);
  }
  return list;
}
