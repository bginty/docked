import type { TransactionSql } from "postgres";
import type { ChatFace } from "@/core/chat-avatar";

/** IDs come from the admitted page. Only current photos visible to this viewer leave the database. */
export async function chatFaces(tx: TransactionSql, viewer: string, ids: string[], by: "id" | "user_id" = "id") {
  const keys = [...new Set(ids)];
  const faces = new Map<string, ChatFace>();
  if (!keys.length) return faces;
  const key = tx("p." + by);
  const rows = await tx<{ subject: string; handle: string; photo: string | null }[]>`
    select ${key} as subject, p.handle, m.id as photo
    from private.social_profiles p left join private.social_media m
      on m.id=p.avatar_media_id and m.owner_id=p.id and m.content is not null
      and (m.status='approved' or (m.upload_use in ('avatar','both') and m.status<>'rejected'))
    where ${key}=any(${keys}::uuid[]) and p.status in ('active','restricted')
      and not p.is_official and private.social_profile_visible(${viewer}::uuid,p.id,false)`;
  for (const row of rows) faces.set(row.subject, {
    handle: row.handle, avatarUrl: row.photo ? "/api/community?view=media&id=" + row.photo + "&variant=avatar" : null,
  });
  return faces;
}
