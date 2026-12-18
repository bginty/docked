"use client";
import { productName } from "../brand/customer-brand";
import { customerSportNames, sportDisplayName } from "@/core/customer-sports";
import { CollectibleViewer, type ViewerCard } from "./collectible-viewer";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type {
  SocialPost,
  SocialProfile,
  SocialComment,
  SocialMedia,
} from "@/core/community-social";
import { AppIcon } from "./app-icon";
import { OfficialBadge } from "./community-basics";
import { LocalTimestamp } from "./local-timestamp";
import { RelativeSocialTime } from "./relative-social-time";
import { MemberAvatar } from "./member-avatar";
import { AvatarEditor } from "./avatar-editor";
import { SocialPhoto } from "./social-photo";
import { useClientReady } from "./use-client-ready";
import { FantasyCardArtwork } from "./fantasy-card-artwork";
import { boundedFetch as communityRequest } from "@/core/bounded-request";
export async function communityAction(
  body: Record<string, unknown>,
  endpoint = "/api/community",
) {
  const response = await communityRequest(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.error ?? result.message ?? "This action was not confirmed.",
    );
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("docked:community-updated"));
  return result;
}
export function ProfileActions({ profile }: { profile: SocialProfile }) {
  // Refresh confirmed client state when a server refresh changes this relationship.
  // This also keeps repeated controls for one member consistent after an update.
  return (
    <ProfileActionControls
      key={`${profile.id}:${profile.isFollowing}:${profile.followNotifications ?? false}`}
      profile={profile}
    />
  );
}
function ProfileActionControls({ profile }: { profile: SocialProfile }) {
  const ready = useClientReady();
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [following, setFollowing] = useState(profile.isFollowing),
    [notify, setNotify] = useState(profile.followNotifications ?? false);
  async function act(
    action: string,
    enabled: boolean,
    notifications?: boolean,
  ) {
    setBusy(true);
    try {
      await communityAction({
        action,
        profileId: profile.id,
        enabled,
        ...(notifications === undefined ? {} : { notifications }),
      });
      if (action === "follow") {
        setFollowing(enabled);
        if (!enabled) setNotify(false);
        else if (notifications !== undefined) setNotify(notifications);
      }
      setMessage("Preference saved.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Unable to confirm action.");
    } finally {
      setBusy(false);
    }
  }
  const photoId = profile.avatarUrl
    ? new URLSearchParams(profile.avatarUrl.split("?")[1]).get("id")
    : null;
  if (profile.isOwn)
    return (
      <Link className="button ghost" href="/profile?tab=about#edit">
        Edit profile
      </Link>
    );
  return (
    <div data-profile-actions-ready={ready}>
      <div className="actions">
        <button
          className="button small"
          disabled={!ready || busy}
          onClick={() => act("follow", !following)}
        >
          {following ? "Unfollow" : "Follow"}
        </button>
        <details>
          <summary aria-label="Member options">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="5" cy="12" r="2" fill="currentColor" />
              <circle cx="12" cy="12" r="2" fill="currentColor" />
              <circle cx="19" cy="12" r="2" fill="currentColor" />
            </svg>
          </summary>
          <div className="social-menu">
            <button
              disabled={!ready || busy}
              onClick={() => act("mute", !profile.isMuted)}
            >
              {profile.isMuted ? "Unmute" : "Mute"}
            </button>
            <button
              disabled={!ready || busy}
              onClick={() => act("block", !profile.isBlocked)}
            >
              {profile.isBlocked ? "Unblock" : "Block"}
            </button>
            <ReportForm profileId={profile.id} />
            {photoId && <ReportForm mediaId={photoId} />}
            {following && !profile.isBlocked && (
              <label className="check small-note">
                <input
                  type="checkbox"
                  checked={notify}
                  disabled={!ready || busy}
                  onChange={(e) => act("follow", true, e.target.checked)}
                />
                Notify me in {productName}
              </label>
            )}
          </div>
        </details>
      </div>
      <p role="status" className="form-help">
        {message}
      </p>
    </div>
  );
}
export function ReportForm({
  postId,
  profileId,
  commentId,
  mediaId,
}: {
  mediaId?: string;
  postId?: string;
  profileId?: string;
  commentId?: string;
}) {
  const [open, setOpen] = useState(false),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function report(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await communityAction({
        action: "report",
        postId,
        profileId,
        commentId,
        mediaId,
        reason: form.get("reason"),
        details: form.get("details"),
      });
      setMessage("Report submitted for moderation review.");
      setOpen(false);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Report not confirmed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)}>
        {mediaId ? "Report profile picture" : "Report"}
      </button>
      {open && (
        <form className="app-form" method="post" onSubmit={report}>
          <label>
            Reason
            <select name="reason" required>
              {[
                "spam",
                "harassment",
                "impersonation",
                "privacy",
                "scam",
                "affiliate_spam",

                "other",
              ].map((r) => (
                <option key={r} value={r}>
                  {r.replaceAll("_", " ")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Details
            <textarea name="details" required minLength={10} maxLength={1000} />
          </label>
          <button className="button" disabled={busy}>
            Send report
          </button>
        </form>
      )}
      <p role="status" className="form-help">
        {message}
      </p>
    </div>
  );
}
function CommentForm({
  postId,
  parentId,
}: {
  postId: string;
  parentId?: string;
}) {
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [body, setBody] = useState(""),
    [key, setKey] = useState(() => crypto.randomUUID());
  const router = useRouter();
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await communityAction({
        action: "comment",
        postId,
        parentId,
        body,
        idempotencyKey: key,
      });
      setBody("");
      setKey(crypto.randomUUID());
      setMessage("Comment posted.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Comment not confirmed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="app-form" method="post" onSubmit={send}>
      <label>
        {parentId ? "Reply" : "Add a comment"}
        <textarea
          required
          maxLength={1000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <button className="button small" disabled={busy || !body.trim()}>
        {parentId ? "Post reply" : "Post comment"}
      </button>
      <p role="status" className="form-help">
        {message}
      </p>
    </form>
  );
}
function Comment({ comment }: { comment: SocialComment }) {
  const [reply, setReply] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  async function remove() {
    try {
      await communityAction({
        action: "delete_comment",
        commentId: comment.id,
      });
      setMessage("Comment deleted.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Deletion not confirmed.");
    }
  }
  return (
    <div className="social-comment">
      <MemberAvatar profile={comment.author} size={32} />
      <Link href={`/profile/${comment.author.handle}`}>
        <strong>{comment.author.isOfficial ? comment.author.displayName : `@${comment.author.handle}`}</strong>
      </Link>
      <p>
        {comment.moderationStatus === "removed"
          ? "COMMENTARY REMOVED BY MODERATION"
          : comment.body}
      </p>
      <LocalTimestamp value={comment.createdAt} />
      <div className="actions">
        {!comment.parentId && comment.moderationStatus === "visible" && (
          <button onClick={() => setReply(!reply)}>Reply</button>
        )}
        <ReportForm commentId={comment.id} />
        {comment.author.isOwn && (
          <button onClick={remove}>Delete comment</button>
        )}
      </div>
      <p role="status" className="form-help">
        {message}
      </p>
      {reply && <CommentForm postId={comment.postId} parentId={comment.id} />}
    </div>
  );
}
export function SocialCard({
  post,
  compact = false,
  initialCommentsOpen = false,
}: {
  post: SocialPost;
  compact?: boolean;
  initialCommentsOpen?: boolean;
}) {
  const [viewCard, setViewCard] = useState<ViewerCard | null>(null);
  const ready = useClientReady();
  const router = useRouter(),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [showComments, setShowComments] = useState(initialCommentsOpen);
  async function action(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true);
    try {
      await communityAction({ action, postId: post.id, ...extra });
      setMessage("Saved.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Action not confirmed.");
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    const url = `${window.location.origin}/community/posts/${post.id}`;
    try {
      if (navigator.share)
        await navigator.share({ title: `${productName} community discussion`, url });
      else {
        await navigator.clipboard.writeText(url);
        setMessage("Link copied.");
      }
    } catch {
      setMessage("Sharing was cancelled or unavailable.");
    }
  }
  return (
    <article
      className={`social-card ${compact ? "compact-social-card" : ""}`}
      data-social-ready={ready}
    >
      <div className={`social-author ${compact ? "social-author-row" : ""}`}>
        <MemberAvatar profile={post.author} />
        <div>
          <Link
            href={`/profile/${post.author.handle}`}
            className="social-author-name"
          >
            {post.author.displayName}
          </Link>
          <span className="social-author-meta">
            {!post.author.isOfficial && `@${post.author.handle} · `}{post.kind}
            {compact && (
              <>
                {" "}
                · <RelativeSocialTime value={post.createdAt} />
              </>
            )}
          </span>
        </div>
        {post.author.isOfficial && <OfficialBadge />}
      </div>
      {!compact && <LocalTimestamp value={post.createdAt} />}
      <p className="social-body">
        {post.moderationStatus === "removed"
          ? "COMMENTARY REMOVED BY MODERATION"
          : post.body}
      </p>
      {!!post.unavailableCards && post.moderationStatus === "visible" && (
        <p className="small-note">Card attachment unavailable.</p>
      )}
      {!!post.cardSnapshots?.length && post.moderationStatus === "visible" && (
        <div className="social-shared-cards">
          {post.cardSnapshots.map((card) => (
            <div key={card.id}>
              <span className="social-card-sport">
                {(
                  {
                    nfl: customerSportNames.nfl,
                    basketball: "NBA",
                    afl: customerSportNames.afl,
                    nrl: customerSportNames.nrl,
                    football: "EPL",
                  } as Record<string, string>
                )[card.sport] ?? sportDisplayName(card.sport)}
              </span>
              <FantasyCardArtwork
                card={{
                  ...card,
                  preserveArtwork:
                    card.artworkVersion !== "afl-owner-2026-10-24-v1",
                }}
                faceOnly
                onInspect={() =>
                  setViewCard({
                    ...card,
                    preserveArtwork:
                      card.artworkVersion !== "afl-owner-2026-10-24-v1",
                  })
                }
              />
            </div>
          ))}
          <span className="form-help">
            Card as shared · owner may have changed
          </span>
          {viewCard && (
            <CollectibleViewer
              card={viewCard}
              onClose={() => setViewCard(null)}
            />
          )}
        </div>
      )}
      {post.playerId && (
        <div className="actions">
          <Link
            href={`/fantasy/social?sport=${encodeURIComponent(post.sport ?? "nfl")}&player=${encodeURIComponent(post.playerId)}`}
          >
            Player discussion
          </Link>
          <button
            disabled={!ready || busy}
            onClick={() =>
              action("discussion_follow", {
                post: post.id,
                postId: undefined,
                enabled: !post.discussionFollowed,
              })
            }
          >
            {post.discussionFollowed
              ? "Unfollow discussion"
              : "Follow discussion"}
          </button>
        </div>
      )}
      {post.moderationStatus === "visible" &&
        post.media
          .filter((m) => m.status === "approved" && m.url)
          .map((m) => <SocialPhoto key={m.id} media={m} />)}

      <div className="social-actions">
        <button
          disabled={!ready || busy}
          aria-pressed={post.isReacted}
          onClick={() => action("react", { enabled: !post.isReacted })}
        >
          <AppIcon name="heart" size={18} />
          <span className="social-action-count">{post.reactionCount}</span>
          <span className={compact ? "sr-only" : undefined}> reactions</span>
        </button>
        <button
          disabled={!ready}
          aria-expanded={showComments}
          onClick={() => setShowComments(!showComments)}
        >
          <AppIcon name="comment" size={18} />
          <span className="social-action-count">{post.commentCount}</span>
          <span className={compact ? "sr-only" : undefined}> comments</span>
        </button>
        <button
          disabled={!ready || busy}
          aria-pressed={post.isSaved}
          onClick={() => action("save", { enabled: !post.isSaved })}
        >
          <AppIcon name="save" size={18} />
          <span className={compact ? "sr-only" : undefined}>
            {post.isSaved ? "Saved" : "Save"}
          </span>
        </button>
        <button disabled={!ready} onClick={share}>
          <AppIcon name="share" size={18} />
          <span className={compact ? "sr-only" : undefined}>Share</span>
        </button>
        <details>
          <summary>More</summary>
          <div className="social-menu">
            <ReportForm postId={post.id} />
            {post.author.isOwn && (
              <button
                disabled={!ready || busy}
                onClick={() => action("delete_post")}
              >
                Delete social commentary
              </button>
            )}
            {!post.author.isOwn && <ProfileActions profile={post.author} />}
          </div>
        </details>
      </div>
      <p role="status" className="form-help">
        {message}
      </p>
      {showComments && (
        <section aria-label="Comments">
          {post.comments
            .filter((c) => !c.parentId)
            .map((c) => (
              <div key={c.id}>
                <Comment comment={c} />
                {post.comments
                  .filter((reply) => reply.parentId === c.id)
                  .map((reply) => (
                    <div className="comment-reply" key={reply.id}>
                      <Comment comment={reply} />
                    </div>
                  ))}
              </div>
            ))}
          <CommentForm postId={post.id} />
        </section>
      )}
    </article>
  );
}
export function ProfileEditor({ profile }: { profile: SocialProfile | null }) {
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  const [media, setMedia] = useState<SocialMedia[]>([]);
  async function reloadMedia() {
    try {
      const response = await fetch("/api/community?view=own_media", {
        cache: "no-store",
      });
      const data = await response.json();
      if (response.ok) setMedia(data.media ?? []);
    } catch {
      /* Media selection stays empty on failure. */
    }
  }
  useEffect(() => {
    let live = true;
    void fetch("/api/community?view=own_media", { cache: "no-store" })
      .then((r) => r.json())
      .then((v) => {
        if (live) setMedia(v.media ?? []);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setBusy(true);
    try {
      await communityAction({
        action: "profile",
        handle: d.get("handle"),
        displayName: profile?.displayName || d.get("handle"),
        bio: d.get("bio"),
        visibility: d.get("visibility"),
        ...(!profile
          ? { collectionDisclosure: d.get("collectionDisclosure") === "on" }
          : {}),
      });
      setMessage("Profile saved.");
      router.refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Profile not saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="app-panel" id="edit">
      <h2>Your community profile</h2>
      {profile && (
        <AvatarEditor profile={profile} media={media} reload={reloadMedia} />
      )}
      <form className="app-form" method="post" onSubmit={save}>
        {!profile && (
          <label className="check">
            <input type="checkbox" name="collectionDisclosure" defaultChecked />
            Show my collectible cards to admitted {productName} members. I can hide my
            collection or individual cards later. This does not share my fantasy
            lineup or enable sales.
          </label>
        )}
        <label>
          Username
          <input
            name="handle"
            required
            minLength={3}
            maxLength={24}
            pattern="[a-z][a-z0-9_]*"
            defaultValue={profile?.handle}
            autoComplete="username"
          />
          <span className="form-help">
            Lowercase letters, digits and underscores. Official handles and
            impersonation are blocked.
          </span>
        </label>
        <label>
          Bio
          <textarea name="bio" maxLength={280} defaultValue={profile?.bio} />
        </label>
        <label>
          Profile visibility
          <select
            name="visibility"
            defaultValue={profile?.visibility ?? "members"}
          >
            <option value="members">Approved members</option>
            <option value="private">Private</option>
          </select>
        </label>
        <p className="form-help">
          Private settings and email are never displayed. A privacy change does
          not erase card ownership history or competition audit records.
        </p>
        <button className="button" disabled={busy}>
          Save profile
        </button>
        <p role="status">{message}</p>
      </form>
    </section>
  );
}
