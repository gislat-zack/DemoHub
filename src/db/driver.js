'use strict';

(function silenceSqliteExperimentalWarning() {
  const originalEmitWarning = process.emitWarning;
  process.emitWarning = function emitWarning(warning, ...rest) {
    const text = typeof warning === 'string' ? warning : (warning && warning.message) || '';
    if (text.includes('SQLite is an experimental feature')) return;
    return originalEmitWarning.call(process, warning, ...rest);
  };
})();

const { DatabaseSync } = require('node:sqlite');

function normalizeValue(value) {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  return value;
}

function isBindObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value);
}

function normalizeParams(args) {
  if (args.length === 1 && isBindObject(args[0])) {
    const named = {};
    for (const [key, value] of Object.entries(args[0])) {
      named[key] = normalizeValue(value);
    }
    return [named];
  }
  return args.map(normalizeValue);
}

function toPlainRow(row) {
  return row === undefined ? undefined : { ...row };
}

// 将 node:sqlite 的错误码映射为 better-sqlite3 风格，业务层无需改动
const SQLITE_ERROR_CODES = {
  275: 'SQLITE_CONSTRAINT_CHECK',
  787: 'SQLITE_CONSTRAINT_FOREIGNKEY',
  1299: 'SQLITE_CONSTRAINT_NOTNULL',
  1555: 'SQLITE_CONSTRAINT_PRIMARYKEY',
  1811: 'SQLITE_CONSTRAINT_TRIGGER',
  2067: 'SQLITE_CONSTRAINT_UNIQUE'
};

function normalizeError(error) {
  if (!error || typeof error.errcode !== 'number') return error;
  const mapped = SQLITE_ERROR_CODES[error.errcode];
  if (mapped) error.code = mapped;
  return error;
}

class Statement {
  constructor(statement) {
    this.statement = statement;
  }

  run(...args) {
    try {
      return this.statement.run(...normalizeParams(args));
    } catch (error) {
      throw normalizeError(error);
    }
  }

  get(...args) {
    try {
      return toPlainRow(this.statement.get(...normalizeParams(args)));
    } catch (error) {
      throw normalizeError(error);
    }
  }

  all(...args) {
    try {
      return this.statement.all(...normalizeParams(args)).map(toPlainRow);
    } catch (error) {
      throw normalizeError(error);
    }
  }
}

class Database {
  constructor(filename) {
    this.db = new DatabaseSync(filename);
    this.depth = 0;
    this.savepointSeq = 0;
  }

  exec(sql) {
    this.db.exec(sql);
  }

  prepare(sql) {
    return new Statement(this.db.prepare(sql));
  }

  pragma(statement) {
    this.db.exec(`PRAGMA ${statement}`);
  }

  transaction(fn) {
    const self = this;
    return function transactional(...args) {
      if (self.depth > 0) {
        const name = `demohub_sp_${++self.savepointSeq}`;
        self.db.exec(`SAVEPOINT ${name}`);
        try {
          const result = fn.apply(this, args);
          self.db.exec(`RELEASE ${name}`);
          return result;
        } catch (error) {
          try {
            self.db.exec(`ROLLBACK TO ${name}`);
            self.db.exec(`RELEASE ${name}`);
          } catch (_ignored) {
            // 回滚失败时保留原始错误
          }
          throw error;
        }
      }

      self.db.exec('BEGIN IMMEDIATE');
      self.depth += 1;
      try {
        const result = fn.apply(this, args);
        self.db.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          self.db.exec('ROLLBACK');
        } catch (_ignored) {
          // 回滚失败时保留原始错误
        }
        throw error;
      } finally {
        self.depth -= 1;
      }
    };
  }

  close() {
    this.db.close();
  }
}

module.exports = Database;
module.exports.Database = Database;
