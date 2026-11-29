import { createServer } from "node:http";
import {
  createGuidedTourTestDatabase,
  seedGuidedTourTestDatabase,
  GUIDED_TOUR_STAGING_IDS,
} from "./guided-tour-test-db.mjs";

/** HTTP transport over the real isolated application SQL, not mocked RPC results.
 * Fixture bearer identities only simulate Supabase authentication. They have no
 * validity outside this localhost server. No production network access occurs.
 */
export async function startGuidedTourStagingServer() {
  const db = await createGuidedTourTestDatabase();
  await seedGuidedTourTestDatabase(db);
  const registry =
    await db.query(`select p.proname as name,p.proargnames as names,
    array(select format_type(t,null) from unnest(p.proargtypes::oid[]) as t) as types
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (p.proname like 'guided_tour_%' or p.proname in
      ('spatial_workspace_access','spatial_master_data_schema','spatial_public_experience'))`);
  const functions = new Map(registry.rows.map((row) => [row.name, row]));
  const tableRegistry =
    await db.query(`select table_name,column_name from information_schema.columns
    where table_schema='public' and table_name like 'spatial_%'`);
  const tables = new Map();
  for (const row of tableRegistry.rows) {
    if (!tables.has(row.table_name)) tables.set(row.table_name, new Set());
    tables.get(row.table_name).add(row.column_name);
  }
  let queue = Promise.resolve();
  const requests = [];
  const server = createServer(async (request, response) => {
    response.setHeader("Access-Control-Allow-Origin", "*");
    response.setHeader(
      "Access-Control-Allow-Headers",
      "authorization,content-type",
    );
    response.setHeader("Access-Control-Allow-Methods", "POST,GET,OPTIONS");
    response.setHeader("Content-Type", "application/json");
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.url === "/health") {
      response.end(
        JSON.stringify({
          isolated: true,
          database: "PGlite",
          migrations: "real",
          auth: "fixture",
        }),
      );
      return;
    }
    const url = new URL(request.url, "http://127.0.0.1");
    const name = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
    const definition = functions.get(name);
    const table = url.pathname.match(/^\/rest\/v1\/(spatial_[a-z_]+)$/)?.[1];
    const tableColumns = tables.get(table);
    if (
      !(["POST", "GET"].includes(request.method) && definition) &&
      !(request.method === "GET" && tableColumns)
    ) {
      response.writeHead(404);
      response.end(JSON.stringify({ message: "Unknown staging RPC" }));
      return;
    }
    const token = request.headers.authorization;
    const actor =
      token === "Bearer isolated-owner"
        ? GUIDED_TOUR_STAGING_IDS.owner
        : token === "Bearer isolated-outsider"
          ? GUIDED_TOUR_STAGING_IDS.outsider
          : null;
    const role = actor ? "authenticated" : "anon";
    let raw = "";
    try {
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 17_000_000)
          throw new Error("Staging payload too large");
      }
      const args =
        request.method === "GET"
          ? Object.fromEntries(url.searchParams)
          : JSON.parse(raw || "{}");
      const keys = Object.keys(args);
      if (
        definition &&
        keys.some((key) => !(definition.names || []).includes(key))
      )
        throw new Error("Unknown RPC argument");
      requests.push({
        name: name || table,
        actor,
        requestId: args.p_request_id || null,
      });
      const run = async () =>
        db.transaction(async (tx) => {
          await tx.exec(`set local role ${role}`);
          await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
            actor || "",
          ]);
          if (tableColumns) {
            const conditions = [];
            const parameters = [];
            for (const [key, value] of Object.entries(args)) {
              if (["select", "order", "offset", "limit"].includes(key))
                continue;
              if (!tableColumns.has(key))
                throw new Error("Unknown staging table filter");
              if (value.startsWith("eq.")) {
                parameters.push(value.slice(3));
                conditions.push(`${key}::text=$${parameters.length}`);
              } else if (value.startsWith("in.(") && value.endsWith(")")) {
                parameters.push(value.slice(4, -1).split(","));
                conditions.push(
                  `${key}::text=any($${parameters.length}::text[])`,
                );
              } else throw new Error("Unsupported staging table filter");
            }
            const rows = await tx.query(
              `select * from public.${table}${conditions.length ? ` where ${conditions.join(" and ")}` : ""}${tableColumns.has("id") ? " order by id" : ""}`,
              parameters,
            );
            return rows.rows;
          }
          const parameters = keys
            .map(
              (key, index) =>
                `${key} => $${index + 1}::${definition.types[definition.names.indexOf(key)]}`,
            )
            .join(",");
          const values = keys.map((key) => {
            const type = definition.types[definition.names.indexOf(key)];
            return type === "jsonb" && args[key] !== null
              ? JSON.stringify(args[key])
              : args[key];
          });
          return (
            await tx.query(
              `select public.${name}(${parameters}) as result`,
              values,
            )
          ).rows[0]?.result;
        });
      const pending = queue.then(run, run);
      queue = pending.then(
        () => undefined,
        () => undefined,
      );
      const result = await pending;
      response.end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(error.code === "42501" ? 403 : 400);
      response.end(
        JSON.stringify({
          code: error.code || "STAGING",
          message: error.message,
        }),
      );
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    origin,
    requests,
    ids: GUIDED_TOUR_STAGING_IDS,
    async close() {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      await queue;
      await db.close();
    },
  };
}
