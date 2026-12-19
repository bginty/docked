import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import { privateContracts } from "./private-execution-contract";

const betaSocial = {
  docked_beta_app: [
    "active_member_session()",
    "social_collection_cards(uuid, jsonb)",
    "social_legacy_cards(uuid)",
    "social_locked_lineups(uuid)",
    "social_player_exists(text)",
  ],
  "": [
    "social_discussion_reply_notice()",
    "social_legacy_cards_before_card_privacy(uuid)",
  ],
};

// Compare identities including argument types, not just a count or a set of
// names. Check both explicit ACLs (including PUBLIC) and effective access.
// The beta boundary retains the original social/session scope.
export async function assertSocialDefinerBoundary(
  pg: PGlite,
  earlyMigrationOwner: "postgres" | "migration_operator" = "postgres",
) {
  for (const schema of ["private", "beta_private"]) {
    const contracts = schema === "private" ? privateContracts : betaSocial;
    const expected = Object.entries(contracts).flatMap(([acl, signatures]) =>
      signatures.map((signature: string) => ({
        signature,
        // The runtime-role fixture applies the October social and beta migrations
        // as migration_operator, then explicitly switches to postgres in V31.
        owner: schema === "beta_private" || signature.startsWith("social_")
          ? earlyMigrationOwner : "postgres",
        fixed_path: true,
        acl,
        effective: acl,
        delegable: false,
      })),
    );
    const result = await pg.query<(typeof expected)[number]>(
      `select p.proname || '(' || pg_catalog.oidvectortypes(p.proargtypes) || ')' as signature,
        pg_get_userbyid(p.proowner) as owner,
        coalesce(p.proconfig @> array['search_path=""'], false) as fixed_path,
        direct.acl, effective.roles as effective, direct.delegable
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       cross join lateral (
         select coalesce(string_agg(coalesce(r.rolname, 'PUBLIC'), ',' order by r.rolname), '') as acl,
                coalesce(bool_or(a.is_grantable), false) as delegable
         from aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
         left join pg_roles r on r.oid=a.grantee
         where a.grantee<>p.proowner and a.privilege_type='EXECUTE'
       ) direct
       cross join lateral (
         select coalesce(string_agg(r.rolname, ',' order by r.rolname),'') roles
         from pg_roles r
         where r.rolname in ('anon','authenticated','service_role','docked_app',
           'docked_beta_app','docked_lounge_push','docked_signup_worker')
           and has_function_privilege(r.oid,p.oid,'EXECUTE')
       ) effective
       where n.nspname=$1 and p.prosecdef
         and ($1='private' or p.proname like 'social_%' or p.proname='active_member_session')`,
      [schema],
    );
    const byIdentity = (a: {signature: string}, b: {signature: string}) =>
      a.signature.localeCompare(b.signature);
    assert.deepEqual(result.rows.sort(byIdentity), expected.sort(byIdentity));
  }
}
