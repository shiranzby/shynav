// Zero-dependency D1-compatible client for external DO SQLite Hub

export function createDoSqliteClient({
  baseUrl,
  dbId,
  token,
  fetcher = fetch,
}) {
  if (!baseUrl) throw new Error("createDoSqliteClient: baseUrl is required");
  if (!dbId) throw new Error("createDoSqliteClient: dbId is required");
  if (!token) throw new Error("createDoSqliteClient: token is required");

  const cleanBase = String(baseUrl).replace(/\/+$/, "");

  async function request(action, payload, method = "POST") {
    const res = await fetcher(
      `${cleanBase}/v1/db/${encodeURIComponent(dbId)}/${action}`,
      {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-DB-Token": token,
        },
        body: method === "GET" ? undefined : JSON.stringify(payload),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `DO SQLite HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    prepare(sql) {
      let params = [];
      return {
        bind(...args) {
          params = args;
          return this;
        },
        all() {
          return request("query", { sql, params });
        },
        run() {
          return request("query", { sql, params });
        },
        async first(col) {
          const r = await request("query", { sql, params });
          const row = r.results?.[0] ?? null;
          return col && row ? row[col] : row;
        },
        _raw() {
          return { sql, params };
        },
      };
    },
    batch(stmts) {
      return request("batch", {
        statements: stmts.map((s) => (typeof s._raw === "function" ? s._raw() : s)),
      });
    },
    exec(sql) {
      return request("exec", { sql });
    },
    meta() {
      return request("meta", null, "GET");
    },
  };
}
