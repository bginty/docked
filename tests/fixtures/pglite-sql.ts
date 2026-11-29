import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { Sql } from "postgres";

class FixtureQuery {
  constructor(
    private pg: PGlite | Transaction,
    private strings: TemplateStringsArray,
    private args: unknown[],
  ) {}

  compile(parameters: unknown[]): string {
    let sql = this.strings[0];
    this.args.forEach((value, i) => {
      sql +=
        value instanceof FixtureQuery
          ? value.compile(parameters)
          : "$" + parameters.push(value);
      sql += this.strings[i + 1];
    });
    return sql;
  }

  then(
    resolve: (rows: unknown[]) => unknown,
    reject: (error: unknown) => unknown,
  ) {
    const parameters: unknown[] = [];
    return this.pg
      .query(this.compile(parameters), parameters)
      .then((result) => resolve(result.rows), reject);
  }
}
/** Test transport only: production repository SQL executes unchanged in PGlite.
 * Concurrency/isolation acceptance additionally runs against native PostgreSQL. */
export function pgliteSql(pg: PGlite | Transaction, nested = false): Sql {
  const tag = (strings: TemplateStringsArray, ...args: unknown[]) =>
    new FixtureQuery(pg, strings, args);
  const transaction = async (fn: (tx: Sql) => Promise<unknown>) => {
    if (!nested && "transaction" in pg)
      return pg.transaction((tx) => fn(pgliteSql(tx, true)));
    await pg.exec("savepoint repository_call");
    try {
      const r = await fn(pgliteSql(pg, true));
      await pg.exec("release savepoint repository_call");
      return r;
    } catch (e) {
      await pg.exec("rollback to savepoint repository_call");
      throw e;
    }
  };
  return Object.assign(tag, {
    json: (x: unknown) => JSON.stringify(x),
    begin: transaction,
    savepoint: transaction,
    unsafe: async (query: string, args: unknown[] = []) =>
      (await pg.query(query, args)).rows,
  }) as unknown as Sql;
}
