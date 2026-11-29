/**
 * Read-only export of LIVE ConnectLabs schema objects. The caller supplies a
 * privileged read-only query executor; this module never connects or executes
 * the returned DDL. Review the SQL and destination inventory before restoring.
 */
const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const qualified = (schema, name) => `${quote(schema)}.${quote(name)}`;
const literal = (value) => `'${String(value).replaceAll("'", "''")}'`;
const roleSql = (role) => (role === "PUBLIC" ? "PUBLIC" : quote(role));
const standardRoles = ["PUBLIC", "anon", "authenticated", "service_role"];
const scope = `
  SELECT c.oid, n.nspname AS schema, c.relname AS name, c.relkind,
         c.relowner, c.relacl, c.relrowsecurity, c.relforcerowsecurity,
         c.relpersistence, c.relispartition, c.relreplident, c.reloptions,
         pg_get_userbyid(c.relowner) AS owner
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'spatial_private'
     OR (n.nspname = 'public' AND left(c.relname, 8) = 'spatial_'
         AND c.relname <> 'spatial_ref_sys')`;
const routineScope = `
  SELECT p.*, n.nspname AS schema, p.proname AS name,
         pg_get_userbyid(p.proowner) AS owner
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'spatial_private'
     OR (n.nspname = 'public' AND left(p.proname, 8) = 'spatial_')`;

export const CONNECTLABS_CATALOG_SQL = `
WITH relations AS (${scope}), routines AS (${routineScope}),
sequence_objects AS (
  SELECT DISTINCT c.oid, n.nspname AS schema, c.relname AS name,
         c.relowner, c.relacl, pg_get_userbyid(c.relowner) AS owner
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  LEFT JOIN pg_depend d ON d.classid = 'pg_class'::regclass AND d.objid = c.oid
    AND d.refclassid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
  WHERE c.relkind = 'S' AND (
    c.oid IN (SELECT oid FROM relations WHERE relkind = 'S')
    OR d.refobjid IN (SELECT oid FROM relations WHERE relkind IN ('r', 'p'))
  )
), selected_policies AS (
  SELECT p.*, n.nspname AS schema, c.relname AS table_name,
         pg_get_expr(p.polqual, p.polrelid) AS using_sql,
         pg_get_expr(p.polwithcheck, p.polrelid) AS check_sql
  FROM pg_policy p JOIN pg_class c ON c.oid = p.polrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE p.polrelid IN (SELECT oid FROM relations WHERE relkind IN ('r','p'))
     OR (n.nspname = 'storage' AND c.relname IN ('objects', 'buckets') AND (
       left(p.polname, 8) = 'spatial_'
       OR coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~ 'spatial-(images|models)|spatial_private[.]|spatial_'
       OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~ 'spatial-(images|models)|spatial_private[.]|spatial_'
     ))
)
SELECT jsonb_build_object(
  'schemas', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'name', n.nspname, 'owner', pg_get_userbyid(n.nspowner), 'comment',obj_description(n.oid,'pg_namespace'),
    'grants', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'role', CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege', a.privilege_type, 'grantable', a.is_grantable)), '[]'::jsonb)
      FROM aclexplode(coalesce(n.nspacl, acldefault('n',n.nspowner))) a)
  )) FROM pg_namespace n WHERE n.nspname='spatial_private'), '[]'::jsonb),
  'relations', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'oid', r.oid, 'schema', r.schema, 'name', r.name, 'kind', r.relkind,
    'owner', r.owner, 'comment',obj_description(r.oid,'pg_class'), 'rls', r.relrowsecurity, 'forceRls', r.relforcerowsecurity,
    'persistence', r.relpersistence, 'partition', r.relispartition,
    'replicaIdentity', r.relreplident, 'options', r.reloptions,
    'inherits', EXISTS(SELECT 1 FROM pg_inherits i WHERE i.inhrelid=r.oid OR i.inhparent=r.oid),
    'columns', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'name', a.attname, 'comment',col_description(a.attrelid,a.attnum), 'position', a.attnum, 'type', format_type(a.atttypid,a.atttypmod),
      'typeSchema', tn.nspname, 'typeKind', t.typtype,
      'elementSchema', en.nspname, 'notNull', a.attnotnull,
      'identity', a.attidentity, 'generated', a.attgenerated,
      'default', pg_get_expr(ad.adbin,ad.adrelid),
      'collation', CASE WHEN a.attcollation <> t.typcollation AND a.attcollation<>0
        THEN quote_ident(cn.nspname)||'.'||quote_ident(co.collname) ELSE NULL END,
      'collationSchema', CASE WHEN a.attcollation <> t.typcollation AND a.attcollation<>0 THEN cn.nspname ELSE NULL END,
      'grants', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'role', CASE WHEN aa.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(aa.grantee) END,
        'privilege', aa.privilege_type, 'grantable', aa.is_grantable)), '[]'::jsonb)
        FROM aclexplode(a.attacl) aa)
    ) ORDER BY a.attnum), '[]'::jsonb)
    FROM pg_attribute a JOIN pg_type t ON t.oid=a.atttypid
    JOIN pg_namespace tn ON tn.oid=t.typnamespace
    LEFT JOIN pg_type et ON et.oid=t.typelem LEFT JOIN pg_namespace en ON en.oid=et.typnamespace
    LEFT JOIN pg_attrdef ad ON ad.adrelid=a.attrelid AND ad.adnum=a.attnum
    LEFT JOIN pg_collation co ON co.oid=a.attcollation LEFT JOIN pg_namespace cn ON cn.oid=co.collnamespace
    WHERE a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped),
    'grants', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'role', CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege', a.privilege_type, 'grantable', a.is_grantable)), '[]'::jsonb)
      FROM aclexplode(coalesce(r.relacl, acldefault('r',r.relowner))) a)
  ) ORDER BY r.schema,r.name) FROM relations r WHERE r.relkind NOT IN ('i','I','S')), '[]'::jsonb),
  'sequences', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'schema', s.schema,'name',s.name,'owner',s.owner,'comment',obj_description(s.oid,'pg_class'),'type',format_type(ps.seqtypid,NULL),
    'start',ps.seqstart::text,'increment',ps.seqincrement::text,'minimum',ps.seqmin::text,
    'maximum',ps.seqmax::text,'cache',ps.seqcache::text,'cycle',ps.seqcycle,
    'ownedBy', (SELECT jsonb_build_object('schema',n.nspname,'table',c.relname,'column',a.attname)
      FROM pg_depend d JOIN pg_class c ON c.oid=d.refobjid JOIN pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum=d.refobjsubid
      WHERE d.classid='pg_class'::regclass AND d.objid=s.oid AND d.deptype IN ('a','i') LIMIT 1),
    'grants', (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'role', CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)), '[]'::jsonb)
      FROM aclexplode(coalesce(s.relacl,acldefault('S',s.relowner))) a)
  ) ORDER BY s.schema,s.name) FROM sequence_objects s JOIN pg_sequence ps ON ps.seqrelid=s.oid), '[]'::jsonb),
  'routines', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'oid',r.oid,'schema',r.schema,'name',r.name,'kind',r.prokind,'owner',r.owner,'comment',obj_description(r.oid,'pg_proc'),
    'arguments',pg_get_function_identity_arguments(r.oid),
    'definition',CASE WHEN r.prokind IN ('f','p') THEN pg_get_functiondef(r.oid) ELSE NULL END,
    'grants',(SELECT coalesce(jsonb_agg(jsonb_build_object(
      'role',CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END,
      'privilege',a.privilege_type,'grantable',a.is_grantable)), '[]'::jsonb)
      FROM aclexplode(coalesce(r.proacl,acldefault('f',r.proowner))) a)
  ) ORDER BY r.schema,r.name,r.oid) FROM routines r), '[]'::jsonb),
  'constraints', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'schema',r.schema,'table',r.name,'name',c.conname,'kind',c.contype,'comment',obj_description(c.oid,'pg_constraint'),
    'definition',pg_get_constraintdef(c.oid,true),
    'referenceSchema',rn.nspname,'referenceTable',rc.relname
  ) ORDER BY CASE WHEN c.contype='f' THEN 1 ELSE 0 END,r.schema,r.name,c.conname)
    FROM pg_constraint c JOIN relations r ON r.oid=c.conrelid
    LEFT JOIN pg_class rc ON rc.oid=c.confrelid LEFT JOIN pg_namespace rn ON rn.oid=rc.relnamespace
    WHERE c.contype<>'n'), '[]'::jsonb),
  'indexes', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'schema',r.schema,'table',r.name,'name',ci.relname,'valid',i.indisvalid,'comment',obj_description(ci.oid,'pg_class'),
    'definition',pg_get_indexdef(i.indexrelid),
    'replicaIdentity',i.indisreplident,'clustered',i.indisclustered
  ) ORDER BY r.schema,r.name,ci.relname)
    FROM pg_index i JOIN relations r ON r.oid=i.indrelid JOIN pg_class ci ON ci.oid=i.indexrelid
    WHERE NOT EXISTS(SELECT 1 FROM pg_constraint c WHERE c.conindid=i.indexrelid AND c.contype IN ('p','u','x'))), '[]'::jsonb),
  'policies', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'schema',p.schema,'table',p.table_name,'name',p.polname,'comment',obj_description(p.oid,'pg_policy'),
    'permissive',p.polpermissive,'command',p.polcmd,'using',p.using_sql,'check',p.check_sql,
    'roles',(SELECT jsonb_agg(CASE WHEN role=0 THEN 'PUBLIC' ELSE pg_get_userbyid(role) END) FROM unnest(p.polroles) role)
  ) ORDER BY p.schema,p.table_name,p.polname) FROM selected_policies p), '[]'::jsonb),
  'triggers', coalesce((SELECT jsonb_agg(jsonb_build_object(
    'schema',n.nspname,'table',c.relname,'name',t.tgname,'enabled',t.tgenabled,'comment',obj_description(t.oid,'pg_trigger'),
    'functionSchema',pn.nspname,'functionName',p.proname,'functionOid',p.oid,
    'definition',pg_get_triggerdef(t.oid,true)
  ) ORDER BY n.nspname,c.relname,t.tgname)
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    JOIN pg_proc p ON p.oid=t.tgfoid JOIN pg_namespace pn ON pn.oid=p.pronamespace
    WHERE NOT t.tgisinternal AND (
      t.tgrelid IN(SELECT oid FROM relations WHERE relkind IN('r','p'))
      OR (n.nspname IN('auth','storage') AND t.tgfoid IN(SELECT oid FROM routines))
    )), '[]'::jsonb),
  'unsupportedEventTriggers', coalesce((SELECT jsonb_agg(e.evtname) FROM pg_event_trigger e
    WHERE e.evtfoid IN(SELECT oid FROM routines)), '[]'::jsonb),
  'routineDependencies', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object(
    'routine',r.schema||'.'||r.name,'schema',dn.nspname,'name',dp.proname,
    'extension',ex.extname
  )) FROM routines r JOIN pg_depend d ON d.classid='pg_proc'::regclass AND d.objid=r.oid
    AND d.refclassid='pg_proc'::regclass
    JOIN pg_proc dp ON dp.oid=d.refobjid JOIN pg_namespace dn ON dn.oid=dp.pronamespace
    LEFT JOIN pg_depend ed ON ed.classid='pg_proc'::regclass AND ed.objid=dp.oid AND ed.deptype='e'
    LEFT JOIN pg_extension ex ON ex.oid=ed.refobjid
    WHERE dn.nspname<>'pg_catalog' AND dp.oid NOT IN(SELECT oid FROM routines)), '[]'::jsonb),
  'requiredExtensions', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('name',e.extname,'schema',en.nspname))
    FROM pg_index i JOIN relations r ON r.oid=i.indrelid CROSS JOIN LATERAL unnest(i.indclass) opclass
    JOIN pg_depend d ON d.classid='pg_opclass'::regclass AND d.objid=opclass AND d.deptype='e'
    JOIN pg_extension e ON e.oid=d.refobjid JOIN pg_namespace en ON en.oid=e.extnamespace), '[]'::jsonb)
) AS catalog;
`;

function terminate(sql) {
  return `${String(sql).trim().replace(/;+$/, "")};`;
}
function aclStatements(kind, name, grants, owner, columns = []) {
  const aclRoles = [
    ...new Set([...standardRoles, ...grants.map((item) => item.role)]),
  ].filter((role) => role !== owner);
  const output = [
    `REVOKE ALL ON ${kind} ${name} FROM ${aclRoles.map(roleSql).join(", ")};`,
  ];
  for (const grant of grants) {
    if (grant.role === owner) continue;
    if (!/^[A-Z ]+$/.test(grant.privilege))
      throw new Error("Unsupported ACL privilege");
    const columnSql = columns.length
      ? ` (${columns.map(quote).join(", ")})`
      : "";
    output.push(
      `GRANT ${grant.privilege}${columnSql} ON ${kind} ${name} TO ${roleSql(grant.role)}${grant.grantable ? " WITH GRANT OPTION" : ""};`,
    );
  }
  return output;
}
function columnGrantStatements(table, column) {
  return column.grants.map((grant) => {
    if (!/^[A-Z ]+$/.test(grant.privilege))
      throw new Error("Unsupported column ACL privilege");
    return `GRANT ${grant.privilege} (${quote(column.name)}) ON TABLE ${table} TO ${roleSql(grant.role)}${grant.grantable ? " WITH GRANT OPTION" : ""};`;
  });
}

/**
 * @param {(sql: string) => Promise<object[] | {rows: object[]}>} query
 * @returns {Promise<{parts: {name:string,sql:string}[], sql:string, afterDataSql:string, inventory:object}>}
 */
export async function exportConnectLabsSchema(query) {
  const execute = async (sql) => {
    const result = await query(sql);
    const rows = Array.isArray(result) ? result : result?.rows;
    if (!Array.isArray(rows))
      throw new Error("Expected query(sql) to return rows or {rows}");
    return rows;
  };
  const [result] = await execute(CONNECTLABS_CATALOG_SQL);
  const catalog =
    typeof result?.catalog === "string"
      ? JSON.parse(result.catalog)
      : result?.catalog;
  if (!catalog || !Array.isArray(catalog.relations))
    throw new Error("Invalid ConnectLabs catalog response");
  const tables = catalog.relations;
  if (!tables.length)
    throw new Error(
      "No live ConnectLabs tables found; refusing an empty schema export",
    );
  const tableNames = new Set(
    tables.map((table) => `${table.schema}.${table.name}`),
  );
  const routineIds = new Set(
    catalog.routines.map((routine) => String(routine.oid)),
  );
  for (const table of tables) {
    if (
      table.kind !== "r" ||
      table.partition ||
      table.inherits ||
      table.persistence !== "p"
    )
      throw new Error(
        `Unsupported table kind/inheritance/persistence: ${table.schema}.${table.name}`,
      );
    if (table.options?.length)
      throw new Error(
        `Unsupported table storage options: ${table.schema}.${table.name}`,
      );
    if (!["d", "f", "n", "i"].includes(table.replicaIdentity))
      throw new Error(`Unsupported replica identity: ${table.name}`);
    for (const column of table.columns) {
      if (column.identity || column.generated)
        throw new Error(
          `Identity/generated column requires a native schema dump: ${table.name}.${column.name}`,
        );
      if (
        column.typeSchema !== "pg_catalog" ||
        (column.elementSchema && column.elementSchema !== "pg_catalog") ||
        !["b", "p"].includes(column.typeKind)
      )
        throw new Error(
          `Unsupported user-defined column type: ${table.name}.${column.name} (${column.type})`,
        );
      if (column.collationSchema && column.collationSchema !== "pg_catalog")
        throw new Error(
          `Unsupported custom collation: ${table.name}.${column.name}`,
        );
    }
  }
  for (const routine of catalog.routines)
    if (!["f", "p"].includes(routine.kind) || !routine.definition)
      throw new Error(
        `Unsupported routine kind: ${routine.schema}.${routine.name}`,
      );
  for (const dependency of catalog.routineDependencies)
    if (!dependency.extension)
      throw new Error(
        `Routine ${dependency.routine} depends on non-ConnectLabs routine ${dependency.schema}.${dependency.name}`,
      );
  if (catalog.unsupportedEventTriggers.length)
    throw new Error(
      `Unsupported event triggers: ${catalog.unsupportedEventTriggers.join(", ")}`,
    );
  for (const index of catalog.indexes)
    if (!index.valid)
      throw new Error(
        `Invalid index requires explicit recovery: ${index.name}`,
      );
  for (const trigger of catalog.triggers)
    if (!routineIds.has(String(trigger.functionOid)))
      throw new Error(
        `ConnectLabs trigger ${trigger.name} depends on an unexported function ${trigger.functionSchema}.${trigger.functionName}`,
      );
  for (const constraint of catalog.constraints)
    if (
      constraint.kind === "f" &&
      !tableNames.has(
        `${constraint.referenceSchema}.${constraint.referenceTable}`,
      ) &&
      !(
        constraint.referenceSchema === "auth" &&
        constraint.referenceTable === "users"
      )
    )
      throw new Error(
        `Foreign key ${constraint.name} references out-of-scope table ${constraint.referenceSchema}.${constraint.referenceTable}`,
      );

  const parts = [];
  const add = (name, lines) => {
    if (lines.length) parts.push({ name, sql: lines.join("\n") });
  };
  const owners = new Set();
  const requiredRoles = new Set(
    standardRoles.filter((role) => role !== "PUBLIC"),
  );
  const recordGrants = (grants) => {
    for (const grant of grants)
      if (grant.role !== "PUBLIC") requiredRoles.add(grant.role);
  };
  const schemaLines = [];
  for (const schema of catalog.schemas) {
    owners.add(schema.owner);
    recordGrants(schema.grants);
    schemaLines.push(`CREATE SCHEMA IF NOT EXISTS ${quote(schema.name)};`);
    schemaLines.push(
      `ALTER SCHEMA ${quote(schema.name)} OWNER TO ${quote(schema.owner)};`,
    );
    schemaLines.push(
      ...aclStatements(
        "SCHEMA",
        quote(schema.name),
        schema.grants,
        schema.owner,
      ),
    );
  }
  for (const extension of catalog.requiredExtensions)
    schemaLines.push(
      `CREATE EXTENSION IF NOT EXISTS ${quote(extension.name)} WITH SCHEMA ${quote(extension.schema)};`,
    );
  add("schemas-and-required-extensions", schemaLines);

  const sequenceLines = [];
  for (const sequence of catalog.sequences) {
    owners.add(sequence.owner);
    recordGrants(sequence.grants);
    sequenceLines.push(
      `CREATE SEQUENCE ${qualified(sequence.schema, sequence.name)} AS ${sequence.type} INCREMENT BY ${sequence.increment} MINVALUE ${sequence.minimum} MAXVALUE ${sequence.maximum} START WITH ${sequence.start} CACHE ${sequence.cache} ${sequence.cycle ? "CYCLE" : "NO CYCLE"};`,
    );
    sequenceLines.push(
      `ALTER SEQUENCE ${qualified(sequence.schema, sequence.name)} OWNER TO ${quote(sequence.owner)};`,
    );
  }
  add("sequences", sequenceLines);
  add(
    "tables",
    tables.flatMap((table) => {
      owners.add(table.owner);
      recordGrants(table.grants);
      const columns = table.columns.map((column) => {
        recordGrants(column.grants);
        return `  ${quote(column.name)} ${column.type}${column.collation ? ` COLLATE ${column.collation}` : ""}${column.default ? ` DEFAULT ${column.default}` : ""}${column.notNull ? " NOT NULL" : ""}`;
      });
      return [
        `CREATE TABLE ${qualified(table.schema, table.name)} (\n${columns.join(",\n")}\n);`,
        `ALTER TABLE ${qualified(table.schema, table.name)} OWNER TO ${quote(table.owner)};`,
      ];
    }),
  );
  add("routines", [
    "SET check_function_bodies = false;",
    ...catalog.routines.flatMap((routine) => {
      owners.add(routine.owner);
      recordGrants(routine.grants);
      const kind = routine.kind === "p" ? "PROCEDURE" : "FUNCTION";
      return [
        terminate(routine.definition),
        `ALTER ${kind} ${qualified(routine.schema, routine.name)}(${routine.arguments}) OWNER TO ${quote(routine.owner)};`,
        ...aclStatements(
          kind,
          `${qualified(routine.schema, routine.name)}(${routine.arguments})`,
          routine.grants,
          routine.owner,
        ),
      ];
    }),
    "RESET check_function_bodies;",
  ]);
  add(
    "constraints",
    catalog.constraints.map(
      (constraint) =>
        `ALTER TABLE ${qualified(constraint.schema, constraint.table)} ADD CONSTRAINT ${quote(constraint.name)} ${constraint.definition};`,
    ),
  );
  add(
    "indexes",
    catalog.indexes.flatMap((index) => [
      terminate(index.definition),
      ...(index.clustered
        ? [
            `ALTER TABLE ${qualified(index.schema, index.table)} CLUSTER ON ${quote(index.name)};`,
          ]
        : []),
    ]),
  );
  const ownership = [];
  for (const sequence of catalog.sequences)
    if (sequence.ownedBy) {
      const target = sequence.ownedBy;
      if (!tableNames.has(`${target.schema}.${target.table}`))
        throw new Error(
          `Sequence ${sequence.name} is owned by an out-of-scope relation`,
        );
      ownership.push(
        `ALTER SEQUENCE ${qualified(sequence.schema, sequence.name)} OWNED BY ${qualified(target.schema, target.table)}.${quote(target.column)};`,
      );
    }
  add("sequence-ownership", ownership);
  add("row-security-and-policies", [
    ...tables.flatMap((table) => [
      `ALTER TABLE ${qualified(table.schema, table.name)} ${table.rls ? "ENABLE" : "DISABLE"} ROW LEVEL SECURITY;`,
      `ALTER TABLE ${qualified(table.schema, table.name)} ${table.forceRls ? "FORCE" : "NO FORCE"} ROW LEVEL SECURITY;`,
      ...(table.replicaIdentity === "f"
        ? [
            `ALTER TABLE ${qualified(table.schema, table.name)} REPLICA IDENTITY FULL;`,
          ]
        : []),
      ...(table.replicaIdentity === "n"
        ? [
            `ALTER TABLE ${qualified(table.schema, table.name)} REPLICA IDENTITY NOTHING;`,
          ]
        : []),
      ...(table.replicaIdentity === "i"
        ? [
            `ALTER TABLE ${qualified(table.schema, table.name)} REPLICA IDENTITY USING INDEX ${quote(
              catalog.indexes.find(
                (index) =>
                  index.schema === table.schema &&
                  index.table === table.name &&
                  index.replicaIdentity,
              )?.name ||
                (() => {
                  throw new Error(
                    `Missing replica identity index for ${table.name}`,
                  );
                })(),
            )};`,
          ]
        : []),
    ]),
    ...catalog.policies.map((policy) => {
      const command = {
        "*": "ALL",
        r: "SELECT",
        a: "INSERT",
        w: "UPDATE",
        d: "DELETE",
      }[policy.command];
      if (!command)
        throw new Error(`Unsupported policy command: ${policy.name}`);
      for (const role of policy.roles)
        if (role !== "PUBLIC") requiredRoles.add(role);
      return `CREATE POLICY ${quote(policy.name)} ON ${qualified(policy.schema, policy.table)} AS ${policy.permissive ? "PERMISSIVE" : "RESTRICTIVE"} FOR ${command} TO ${policy.roles.map(roleSql).join(", ")}${policy.using ? ` USING (${policy.using})` : ""}${policy.check ? ` WITH CHECK (${policy.check})` : ""};`;
    }),
  ]);
  add("table-and-sequence-grants", [
    ...tables.flatMap((table) => [
      ...aclStatements(
        "TABLE",
        qualified(table.schema, table.name),
        table.grants,
        table.owner,
      ),
      ...table.columns.flatMap((column) =>
        columnGrantStatements(qualified(table.schema, table.name), column),
      ),
    ]),
    ...catalog.sequences.flatMap((sequence) =>
      aclStatements(
        "SEQUENCE",
        qualified(sequence.schema, sequence.name),
        sequence.grants,
        sequence.owner,
      ),
    ),
  ]);
  add(
    "triggers",
    catalog.triggers.flatMap((trigger) => [
      terminate(trigger.definition),
      `ALTER TABLE ${qualified(trigger.schema, trigger.table)} ${
        { O: "ENABLE", D: "DISABLE", R: "ENABLE REPLICA", A: "ENABLE ALWAYS" }[
          trigger.enabled
        ] ||
        (() => {
          throw new Error(`Unsupported trigger state: ${trigger.name}`);
        })()
      } TRIGGER ${quote(trigger.name)};`,
    ]),
  );
  const commentLines = [];
  const comment = (object, value) => {
    if (value !== null && value !== undefined)
      commentLines.push(`COMMENT ON ${object} IS ${literal(value)};`);
  };
  for (const schema of catalog.schemas)
    comment(`SCHEMA ${quote(schema.name)}`, schema.comment);
  for (const table of tables) {
    comment(`TABLE ${qualified(table.schema, table.name)}`, table.comment);
    for (const column of table.columns)
      comment(
        `COLUMN ${qualified(table.schema, table.name)}.${quote(column.name)}`,
        column.comment,
      );
  }
  for (const sequence of catalog.sequences)
    comment(
      `SEQUENCE ${qualified(sequence.schema, sequence.name)}`,
      sequence.comment,
    );
  for (const routine of catalog.routines)
    comment(
      `${routine.kind === "p" ? "PROCEDURE" : "FUNCTION"} ${qualified(routine.schema, routine.name)}(${routine.arguments})`,
      routine.comment,
    );
  for (const constraint of catalog.constraints)
    comment(
      `CONSTRAINT ${quote(constraint.name)} ON ${qualified(constraint.schema, constraint.table)}`,
      constraint.comment,
    );
  for (const index of catalog.indexes)
    comment(`INDEX ${qualified(index.schema, index.name)}`, index.comment);
  for (const policy of catalog.policies)
    comment(
      `POLICY ${quote(policy.name)} ON ${qualified(policy.schema, policy.table)}`,
      policy.comment,
    );
  for (const trigger of catalog.triggers)
    comment(
      `TRIGGER ${quote(trigger.name)} ON ${qualified(trigger.schema, trigger.table)}`,
      trigger.comment,
    );
  add("object-comments", commentLines);
  const sequenceValues = [];
  for (const sequence of catalog.sequences) {
    const [state] = await execute(
      `SELECT last_value::text AS last_value, is_called FROM ${qualified(sequence.schema, sequence.name)};`,
    );
    if (!state || !/^-?\d+$/.test(state.last_value))
      throw new Error(`Invalid sequence state for ${sequence.name}`);
    sequenceValues.push(
      `SELECT pg_catalog.setval(${literal(qualified(sequence.schema, sequence.name))}::regclass, ${state.last_value}, ${state.is_called ? "true" : "false"});`,
    );
  }
  const inventory = {
    schemas: catalog.schemas.map(({ name, owner }) => ({ name, owner })),
    tables: tables.map(({ schema, name, owner, rls, forceRls, columns }) => ({
      schema,
      name,
      owner,
      rls,
      forceRls,
      columns: columns.map(({ name, type, notNull }) => ({
        name,
        type,
        notNull,
      })),
    })),
    routines: catalog.routines.map(
      ({ schema, name, kind, arguments: args, owner }) => ({
        schema,
        name,
        kind,
        arguments: args,
        owner,
      }),
    ),
    sequences: catalog.sequences.map(({ schema, name, owner, ownedBy }) => ({
      schema,
      name,
      owner,
      ownedBy,
    })),
    constraints: catalog.constraints.map(({ schema, table, name, kind }) => ({
      schema,
      table,
      name,
      kind,
    })),
    indexes: catalog.indexes.map(({ schema, table, name }) => ({
      schema,
      table,
      name,
    })),
    policies: catalog.policies.map(
      ({ schema, table, name, roles, command }) => ({
        schema,
        table,
        name,
        roles,
        command,
      }),
    ),
    triggers: catalog.triggers.map(
      ({ schema, table, name, functionSchema, functionName, enabled }) => ({
        schema,
        table,
        name,
        functionSchema,
        functionName,
        enabled,
      }),
    ),
    requiredRoles: [...new Set([...requiredRoles, ...owners])].sort(),
    requiredExtensions: catalog.requiredExtensions,
    catalogDependencyLimit:
      "PostgreSQL does not record all references embedded in PL/pgSQL/dynamic SQL; routine definitions still require review.",
  };
  return {
    parts,
    sql: parts.map(({ name, sql }) => `-- ${name}\n${sql}`).join("\n\n"),
    afterDataSql: sequenceValues.join("\n"),
    inventory,
  };
}
