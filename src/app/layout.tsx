import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import { headers } from "next/headers";
import { Fraunces, Inter } from "next/font/google";
import { AnalyticsHooks } from "@/components/analytics-hooks";
import { CommunityPanel } from "@/components/community-panel";
import { HomeScreen } from "@/components/home-screen";
import { SeasonalThemeFrame } from "@/components/seasonal-theme";
import { NavProgress } from "@/components/nav-progress";
import { SiteFooter } from "@/components/site-footer";
import { portalAssetOrigin } from "@/lib/asset-origin";
import { withBasePath } from "@/lib/format";
import { loadSeasonalPresentation } from "@/lib/seasonal-theme-request";
import { isKashNetworkPath } from "@/lib/tiktok-sandbox-client";
import "./globals.css";
import "./seasonal-theme.css";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });
const fraunces = Fraunces({ subsets: ["latin"], display: "swap", variable: "--font-fraunces" });

export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.PUBLIC_SITE_URL || "https://www.mommamari.com"),
  title: "Momma Mari Creator Portal",
  description: "Private deal desk for Momma Mari creators.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Momma Mari", statusBarStyle: "default" },
  icons: { icon: withBasePath("/icon-192.png"), apple: withBasePath("/icon-192.png") },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const headerList = await headers();
  const pathname = headerList.get("x-pathname") || headerList.get("next-url") || "";
  const kashDemo = headerList.get("x-kash-demo") === "1" || isKashNetworkPath(pathname);
  const fast = headerList.get("x-portal-fast") === "1" || kashDemo;
  const seasonal = fast
    ? { active: null, hidden: null, override: "auto" as const }
    : await loadSeasonalPresentation();
  const pageStyle: CSSProperties | undefined = seasonal.active
    ? ({ "--cream": seasonal.active.palette.page } as CSSProperties)
    : undefined;
  const assetOrigin = await portalAssetOrigin();
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`} data-seasonal={seasonal.active?.id} style={pageStyle}>
      <head>
        {assetOrigin ? <link rel="preconnect" href={assetOrigin} crossOrigin="" /> : null}
        {assetOrigin ? <link rel="dns-prefetch" href={assetOrigin} /> : null}
      </head>
      <body>
        <NavProgress />
        {fast ? null : <SeasonalThemeFrame presentation={{ active: seasonal.active, hidden: seasonal.hidden }} />}
        {children}
        {kashDemo ? null : <AnalyticsHooks />}
        {kashDemo ? null : <SiteFooter />}
        {fast ? null : <CommunityPanel />}
        {fast ? null : <HomeScreen />}
      </body>
    </html>
  );
}
