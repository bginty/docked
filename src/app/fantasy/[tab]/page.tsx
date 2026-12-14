import { productName } from "../../../brand/customer-brand";
import { FantasyLoadError } from "@/components/fantasy-load-error";
import { memberAccessFailure } from "@/core/member-access-recovery";
import { StartupReady } from "@/components/startup-loading";
import Link from "next/link";
import { LockerRoom } from "@/components/locker-room";
import { directChatHref } from "@/core/direct-chat-link";
import { LoungeCardRooms, LoungeDirectory } from "@/components/lounge-directory";
import { LoungeAnnouncements } from "@/components/lounge-announcements";
import { MyTradeChats } from "@/components/my-trade-chats";
import { tradeAlertLink } from "@/core/trade-alert-link";
import { channelSchema } from "@/core/locker-room";
import { isCustomerSport } from "@/core/customer-sports";
import { loungeCardHref } from "@/core/lounge-card-link";
import { canEnterLounge, loungeCardDraftStatus, loungeCompanyPosts, loungeDirectory, loungeHistory } from "@/server/locker-room";
import { SocialHome } from "@/components/social-home";
import { z } from "zod";
import { boundedRead } from "@/core/bounded-request";
import { cookies } from "next/headers";
import {
  activeSportCookie,
  workspaceSport,
  privateSportWorkspace,
} from "@/core/workspace-sport";
import { PrivateSportPage } from "@/components/private-sport-page";
import { OwnedCollection } from "@/components/owned-collection";
import { commercialSurfaceEnabled } from "@/core/commercial-presentation";
import { publicCustomersEnabled } from "@/core/public-customer";
import { friendPacksOpen } from "@/server/public-referral-status";
import { ReferralRewards } from "@/components/referral-rewards";
import { ProfileOverview } from "@/components/profile-overview";
import { db } from "@/server/db";
import { NavigationShortcut } from "@/components/navigation-shortcut";

import { Marketplace } from "@/components/marketplace";
import { requireIdentity, requireRole } from "@/server/auth";
import {
  privateAccountSummary,
  type PrivateAccountSummary,
} from "@/core/profile-overview";
import "../../marketplace.css";

import { notFound } from "next/navigation";

import { fantasyTagline } from "@/core/fantasy";

import { fantasyPlatformEnabled as fantasyEnabled } from "@/core/fantasy-production";

import { fantasyRequest } from "@/server/fantasy";

import { AppShell } from "@/components/app-shell";

import { FantasyScreen } from "@/components/fantasy-screen";

import { packExperienceEnabled } from "@/core/pack-experience";

import { communityFeed, ownProfileIdentity } from "@/server/community-social";

import { fantasyAssets } from "@/brand/fantasy-assets";

export const dynamic = "force-dynamic";

export const metadata = {
  title: `Fantasy Cards | ${fantasyTagline}`,

  description: "Collect player cards and build your fantasy team.",

  robots: { index: false, follow: false },

  openGraph: {
    title: `${productName} | ${fantasyTagline}`,

    description: "Fantasy Cards Preview",

    images: [fantasyAssets.social],
  },

  twitter: {
    title: `${productName} | ${fantasyTagline}`,

    images: [fantasyAssets.social],
  },
};

export default async function FantasyPage({
  params,
  searchParams,
}: {
  params: Promise<{ tab: string }>;
  searchParams: Promise<{
    rooms?: string;
    view?: string;
    offerRoom?: string;
    peer?: string;
    channel?: string;
    focus?: string;
    shareCard?: string;
    shareIntent?: string;
    settings?: string;
    tab?: string;
    sport?: string;
    cursor?: string;
    community?: string;
    player?: string;
  }>;
}) {
  const { tab } = await params;

  if (!["play", "cards", "market", "social", "profile", "admin"].includes(tab))
    notFound();

  if (publicCustomersEnabled() && tab === "play") return <PrivateSportPage />;
  // Account presentation must not depend on the private-beta gameplay reader.
  // Collection/entry aggregates still come from the authenticated summary API.
  if (publicCustomersEnabled() && ["profile", "market"].includes(tab)) {
    let ownerProfile = false;
    try {
      const who = await boundedRead(requireIdentity());
      ownerProfile = tab === "profile" && who.customerView === true;
      const selectedSport = workspaceSport(
        (await searchParams).sport,
        (await cookies()).get(activeSportCookie)?.value,
      );
      if (
        tab === "market" &&
        commercialSurfaceEnabled() &&
        process.env.DOCKED_COMMERCIAL_MARKETPLACE === "true"
      ) {
        return (
          <AppShell authenticated>
            <Marketplace key={who.user.id} member={who.user.id} />
          </AppShell>
        );
      }
      if (tab === "market")
        return (
          <AppShell authenticated>
            <section className="fantasy-panel">
              <h1>Market</h1>
              <p>Buying, selling, swapping and making offers are closed.</p>
              <p>Your cards and purchase history remain in your collection.</p>
              <NavigationShortcut
                href={`/fantasy/cards?sport=${selectedSport}`}
              >
                View Collection
              </NavigationShortcut>
            </section>
          </AppShell>
        );
      const team = await db().begin(async (tx) => {
        await tx`select set_config('request.jwt.claim.sub',${who.user.id},true),set_config('request.jwt.claims',${JSON.stringify({ sub: who.user.id, session_id: who.sessionId, aal: who.aal })},true),set_config('docked.public_gameplay','enabled',true)`;
        return (await tx`select public_gameplay.my_team_name() name`)[0];
      });
      const account = privateAccountSummary(who.user);
      const [social, friendPacks] = await Promise.all([boundedRead(ownProfileIdentity()).catch(() => ({})), friendPacksOpen()]);
      return (
        <AppShell authenticated customerView={ownerProfile}>
          <ProfileOverview
            data={{
              user_id: who.user.id,
              team_name: team?.name ?? null,
              members: [],
            }}
            friendPacks={friendPacks}
            account={{ ...account, ...social }}
          />
          {!friendPacks && (selectedSport === "afl" || selectedSport === "nfl" || selectedSport === "nrl") && (
            <ReferralRewards sport={selectedSport} />
          )}
        </AppShell>
      );
    } catch (error) {
      const kind = memberAccessFailure(error);
      if (ownerProfile && kind === "service")
        return (
          <AppShell authenticated customerView>
            <FantasyLoadError compact />
          </AppShell>
        );
      return (
        <FantasyLoadError
          authRequired={kind === "authentication"}
          mfaRequired={kind === "mfa"}
          permissionDenied={kind === "permission"}
        />
      );
    }
  }
  if (!fantasyEnabled() && !publicCustomersEnabled())
    return (
      <div className="fantasy-gate">
        <StartupReady />
        <h1>Fantasy Cards</h1>

        <p>{fantasyTagline}</p>

        <p>
          Gameplay is not enabled in this protected Preview. Public registration
          is closed.
        </p>

        <Link className="button" href="/app">
          Account access
        </Link>

        <p>
          <Link href="/">{productName} home</Link>
        </p>
      </div>
    );

  if (
    tab === "cards" &&
    (process.env.DOCKED_FRIENDS_BETA === "true" || commercialSurfaceEnabled())
  ) {
    try {
      const who = await requireIdentity();
      return (
        <AppShell authenticated>
          <OwnedCollection key={who.user.id} member={who.user.id} />
        </AppShell>
      );
    } catch (error) {
      const kind = memberAccessFailure(error);
      return (
        <FantasyLoadError
          authRequired={kind === "authentication"}
          mfaRequired={kind === "mfa"}
          permissionDenied={kind === "permission"}
        />
      );
    }
  }
  if (
    process.env.DOCKED_FRIENDS_BETA === "true" &&
    ["play", "cards"].includes(tab)
  ) {
    const query = await searchParams;
    const sport = workspaceSport(
      query.sport,
      (await cookies()).get(activeSportCookie)?.value,
    );
    if (privateSportWorkspace(tab, sport)) return <PrivateSportPage />;
  }
  if (tab === "market" && process.env.DOCKED_FRIENDS_BETA === "true") {
    try {
      const who = await requireIdentity();
      return (
        <AppShell authenticated>
          <Marketplace key={who.user.id} member={who.user.id} />
        </AppShell>
      );
    } catch (error) {
      const kind = memberAccessFailure(error);
      return (
        <FantasyLoadError
          authRequired={kind === "authentication"}
          mfaRequired={kind === "mfa"}
          permissionDenied={kind === "permission"}
        />
      );
    }
  }
  // Social has its own authenticated data path; inventory/scoring availability must not hide the feed.
  if (tab === "social") {
    const query = await searchParams;
    const deviceSettings = query.settings === "alerts";
    const companyRoom = query.channel === "announcements";
    const tradeChats = commercialSurfaceEnabled() && process.env.DOCKED_COMMERCIAL_MARKETPLACE === "true" && process.env.DOCKED_MARKET_CONVERSATIONS === "true";
    const showChats = query.view === "chats" && !query.channel && !query.shareCard && !deviceSettings;
    const room = showChats ? z.uuid().safeParse(query.offerRoom).data : undefined;
    const peer = showChats && !room ? z.uuid().safeParse(query.peer).data : undefined;
    const requestedChannel = channelSchema.safeParse(query.channel).data;
    const sharedCard = z.uuid().safeParse(query.shareCard).data;
    let cardSport = isCustomerSport(query.sport) ? query.sport : undefined;
    const shareIntent = z.uuid().safeParse(query.shareIntent).data;
    const focus = z.uuid().safeParse(query.focus).data;
    const next = sharedCard
      ? loungeCardHref(sharedCard, cardSport, requestedChannel, shareIntent)
      : companyRoom ? "/fantasy/social?channel=announcements" + (focus ? "&focus=" + focus : "")
      : peer ? directChatHref(peer)
      : showChats ? tradeAlertLink(room, focus, "chats") ?? "/fantasy/social?view=chats"
      : deviceSettings ? "/fantasy/social?settings=alerts"
      : focus && requestedChannel ? "/fantasy/social?channel=" + requestedChannel + "&focus=" + focus : "/fantasy/social";
    let member: string;
    try {
      member = (await requireIdentity()).user.id;
    } catch {
      return (
        <main className="fantasy-gate">
          <StartupReady />
          <h1>Social</h1>
          <p>Sign in to see your feed.</p>
          <Link href={"/app/login?next=" + encodeURIComponent(next)}>Sign in</Link>
        </main>
      );
    }
    const loungeAccess = await canEnterLounge();
    if (peer && !loungeAccess) return <AppShell authenticated><h1>My chats</h1><p>This direct chat is unavailable.</p></AppShell>;
    if (showChats && tradeChats && !loungeAccess) return <AppShell authenticated>
      <h1>My chats</h1><MyTradeChats member={member} initialRoom={room} initialFocus={room ? focus : undefined} />
    </AppShell>;
    if ((!query.shareCard || sharedCard) && (!query.shareIntent || shareIntent) && loungeAccess) {
      if (sharedCard) {
        const verified = await loungeCardDraftStatus(sharedCard, shareIntent);
        if (!verified.sport || (requestedChannel && requestedChannel !== "main" && requestedChannel !== verified.sport)) {
          return <AppShell authenticated><LoungeCardRooms cardId={sharedCard} member={member} requestId={shareIntent} unavailable /></AppShell>;
        }
        cardSport = verified.sport;
      }
      const channel = requestedChannel ?? "main";
      if (!showChats && !sharedCard && !deviceSettings && (companyRoom || (focus && channel === "main"))) {
        const data = await loungeCompanyPosts(focus, z.uuid().safeParse(query.cursor).data);
        if (companyRoom || data.posts.length) return <AppShell authenticated><LoungeAnnouncements data={data} focus={focus} /></AppShell>;
      }
      if (!requestedChannel && (!focus || showChats) && !deviceSettings) {
        if (sharedCard) return <AppShell authenticated><LoungeCardRooms cardId={sharedCard} sport={cardSport} member={member} requestId={shareIntent} /></AppShell>;
        const data = await loungeDirectory();
        return <AppShell authenticated><LoungeDirectory key={[data.viewer,showChats,room,peer,focus].join("/")} data={data} member={member}
          tradeChats={tradeChats} showChats={showChats} initialPeer={peer} room={room} focus={room ? focus : undefined} /></AppShell>;
      }
      const initial = await loungeHistory(channel, undefined, focus);
      return (
        <AppShell authenticated>
          <LockerRoom
            key={[initial.viewer, channel, focus, sharedCard, shareIntent].join(":")}
            channel={channel}
            deviceSettings={deviceSettings}
            focus={focus}
            initial={initial}
            sharedCard={sharedCard}
            shareMember={member}
            shareIntent={shareIntent}
            cardSport={cardSport}
          />
        </AppShell>
      );
    }
    if (query.shareCard) {
      return <AppShell authenticated><section className="fantasy-panel">
        <h1>Share to Locker Room</h1>
        <p>The Locker Room is unavailable. Your card has not been posted.</p>
        <Link className="button" href={cardSport ? "/fantasy/cards?sport=" + cardSport : "/fantasy/cards"}>Back to My Cards</Link>
      </section></AppShell>;
    }
    const feedTab = query.tab === "following" ? query.tab : "latest";
    const socialSport = workspaceSport(
      query.sport,
      (await cookies()).get(activeSportCookie)?.value,
    );
    let feed;
    try {
      feed = await boundedRead(
        communityFeed({
          sport: socialSport,
          tab: feedTab,
          cursor: query.cursor,
          communityId: z.string().uuid().safeParse(query.community).success
            ? query.community
            : undefined,
          playerId: query.player?.slice(0, 150),
        }),
      );
    } catch {
      return (
        <AppShell authenticated>
          <section>
            <h1>Social</h1>
            <p>Your feed could not be loaded. Please try again.</p>
            <a className="button" href="/fantasy/social">
              Retry
            </a>
          </section>
        </AppShell>
      );
    }
    return (
      <AppShell authenticated>
        <SocialHome
          sport={socialSport}
          feed={feed}
          tab={feedTab}
          view={
            query.tab === "communities" ||
            query.tab === "discover" ||
            query.tab === "announcements"
              ? query.tab
              : undefined
          }
          communityId={
            z.string().uuid().safeParse(query.community).success
              ? query.community
              : undefined
          }
          playerId={query.player?.slice(0, 150)}
        />
      </AppShell>
    );
  }
  let data;

  try {
    data = await boundedRead(fantasyRequest());
  } catch (error) {
    const kind = memberAccessFailure(error);
    // This former catch-all conflated timeout/service errors with expired auth.
    // Do not log request data or claim the historical error had a known cause.
    console.error("fantasy_screen_unavailable", {
      kind,
      screen: tab,
    });
    return (
      <FantasyLoadError
        authRequired={kind === "authentication"}
        mfaRequired={kind === "mfa"}
        permissionDenied={kind === "permission"}
      />
    );
  }

  const testWallet = process.env.DOCKED_FRIENDS_BETA === "true";
  let account: PrivateAccountSummary | undefined;
  if (tab === "profile") {
    try {
      const owner = await boundedRead(requireIdentity());
      if (owner.user.id === data.state.user_id) {
        account = privateAccountSummary(owner.user);
        if (data.state.admin) {
          try {
            account.staffRole = (
              await requireRole([
                "owner",
                "admin",
                "editor",
                "analyst",
                "auditor",
              ])
            ).role;
          } catch {
            /* Show no privileged shortcut without verified role and MFA. */
          }
        }
        try {
          account = {
            ...account,
            ...(await boundedRead(ownProfileIdentity())),
          };
        } catch {
          /* Initial fallback remains available. */
        }
      }
    } catch {
      /* Keep unknown status explicit; no guessed verification or email. */
    }
  }

  return (
    <AppShell authenticated>
      <div>
        {testWallet &&
          !["play", "cards", "social", "profile"].includes(tab) && (
            <p className="actions">
              <Link href="/fantasy/test-wallet?view=packs#packs">Packs</Link> ·{" "}
              <Link href="/fantasy/test-wallet">Open test wallet</Link>
            </p>
          )}

        {tab === "play" &&
          (process.env.VERCEL_ENV === "preview" ||
            process.env.NODE_ENV === "development") && (
            <p className="notice">
              <Link
                href={
                  data.state.nfl_beta ? "/fantasy/results" : "/fantasy/scoring"
                }
              >
                {data.state.nfl_beta
                  ? "American Football points, breakdowns and rankings"
                  : "Scoring lab: EPL, American Football and Aussie Rules · simulated examples and beta rules"}
              </Link>
            </p>
          )}

        {
          <FantasyScreen
            key={`${tab}:${data.state.user_id}`}

            tab={tab}

            initial={data.state}
            account={account}

            packExperience={packExperienceEnabled()}
          />
        }

        {process.env.DOCKED_OWNER_GAMEPLAY === "true" &&
          process.env.DOCKED_FRIENDS_BETA !== "true" && (
            <p className="notice" role="note">
              {data.state.nfl_beta
                ? "Protected American Football beta · real roster cards and post-game scoring. External admission remains closed; EPL unavailable. No payments or prizes."
                : process.env.DOCKED_TWO_PERSON_BETA === "true"
                  ? "Private beta · fictional cards and simulated scoring. No real money or live sports results."
                  : "Owner-only QA · fictional football cards and simulated scoring. No real money, live sports results or external members."}
            </p>
          )}
      </div>
    </AppShell>
  );
}
