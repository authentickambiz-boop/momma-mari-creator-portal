import { cookies } from "next/headers";
import { KashNetworkDemo } from "@/components/kash-network-demo";
import { loadKashTikTokView, TIKTOK_SESSION_COOKIE } from "@/lib/tiktok-sandbox";
import "./kash-network.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "KA$H Network · TikTok Sandbox",
  description: "TikTok Sandbox OAuth, profile, public videos, and draft upload for KA$H Network.",
  robots: { index: false, follow: false },
};

export default async function KashNetworkPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string; disconnected?: string; missing?: string }>;
}) {
  const notice = await searchParams;
  const jar = await cookies();
  const view = await loadKashTikTokView(jar.get(TIKTOK_SESSION_COOKIE)?.value);
  return (
    <KashNetworkDemo
      notice={notice}
      initial={{
        configured: view.configured,
        connected: view.connected,
        scopes: view.scopes,
        grantedScopes: "grantedScopes" in view ? view.grantedScopes : undefined,
        missingScopes: "missingScopes" in view ? view.missingScopes : undefined,
        openId: "openId" in view ? view.openId : undefined,
        profile: "profile" in view ? view.profile : null,
        profileError: "profileError" in view ? view.profileError : null,
        videos: "videos" in view ? view.videos : [],
        videosError: "videosError" in view ? view.videosError : null,
        emptyVideos: "emptyVideos" in view ? view.emptyVideos : false,
        error: "error" in view ? view.error : undefined,
      }}
    />
  );
}
