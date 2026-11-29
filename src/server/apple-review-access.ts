import type { Sql } from "postgres";
import {
  authSessionsRelation,
  authUsersRelation,
} from "../core/auth-relations";
export async function assertAppleReviewRole(sql: Sql) {
  const [role] = await sql`select current_user as name,
    r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or exists(select 1 from pg_auth_members m where m.member=r.oid) as privileged,
    exists(select 1 from pg_namespace n where n.nspname in ('auth','private','commercial_billing','credits_sandbox') and has_schema_privilege(current_user,n.oid,'USAGE')) or
    exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in('r','p','v','m') and
      has_table_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,DELETE')) as customer_access
    from pg_roles r where r.rolname=current_user`;
  if (
    role?.name !== "docked_apple_review" ||
    role.privileged ||
    role.customer_access
  )
    throw Error("Dedicated Apple Sandbox role required");
}

export async function assertAppleReviewAccess(
  live: Sql,
  sandbox: Sql,
  actor: {
    member: string;
    email: string;
    session: string;
    purpose: string;
    terms: string;
    privacy: string;
    deployment?: string | null;
  },
) {
  const [user] =
    await live`select 1 from public.profiles p join ${live.unsafe(authUsersRelation())} u on u.id=p.id
    join ${live.unsafe(authSessionsRelation())} s on s.user_id=p.id and s.id=${actor.session}::uuid
    where p.id=${actor.member}::uuid and p.disabled_at is null and p.country='AU' and p.age_attested and p.accepted_version=${actor.terms}
      and exists(select 1 from lateral (select c.granted,c.version from private.consent_events c
        where c.user_id=p.id and c.purpose='privacy' order by c.created_at desc,c.id desc limit 1) c where c.granted and c.version=${actor.privacy})
      and exists(select 1 from lateral (select r.* from private.region_policies r where r.country=p.country and r.state=p.state
        and r.effective_from<=clock_timestamp() and r.effective_to>clock_timestamp() order by r.effective_from desc,r.id desc limit 1) r
        where r.approved and r.minimum_age=18 and not r.preview_community_only and r.review_at>clock_timestamp())
      and u.email_confirmed_at is not null and lower(u.email)=lower(${actor.email}) and not coalesce(u.is_anonymous,false)
      and (u.banned_until is null or u.banned_until<=clock_timestamp()) and (s.not_after is null or s.not_after>clock_timestamp())
      and private.public_phone_verified(p.id) and private.commercial_transition_status(p.id) @> '{"commercialReady":true,"allowed":true}'::jsonb
      and not exists(select 1 from private.roles r where r.user_id=p.id)`;
  const [control] =
    await sandbox`select 1 from apple_review_sandbox.control where id and member_id=${actor.member}::uuid
    and purpose=${actor.purpose} and deployment_id is not distinct from ${actor.deployment ?? null} and opens_at<=clock_timestamp() and closes_at>clock_timestamp() for share`;
  if (!user || !control) throw Error("Sandbox reviewer denied");
}
