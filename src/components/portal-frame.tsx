import Link from "next/link";
import { AccountMenu } from "@/components/account-menu";
import { BrandMark } from "@/components/brand-mark";
import { PageGuide } from "@/components/page-guide";
import { TabRow } from "@/components/tab-row";
import { accountMenuItems } from "@/lib/creator-home";
import { pageGuideFor } from "@/lib/page-guides";
import { visiblePortalTabs, type PortalTab } from "@/lib/portal-tabs";
import type { CreatorProfile, Viewer } from "@/lib/types";

export type { PortalTab };

export function PortalFrame({
  viewer,
  tab,
  creators,
  viewedId,
  hello,
  children,
}: {
  viewer: Viewer;
  tab: PortalTab;
  creators: CreatorProfile[];
  viewedId: string | "all";
  hello: React.ReactNode;
  children: React.ReactNode;
}) {
  const staff = viewer.role === "admin" || viewer.role === "manager";
  const query = (id: string) => (staff ? `?creator=${id}` : "");
  const tabs = visiblePortalTabs(viewer);
  const menu = accountMenuItems(viewer.role);
  const homeCreator = viewedId === "all" ? (creators[0]?.id ?? "") : viewedId;
  const homeHref = staff ? `/${homeCreator ? query(homeCreator) : ""}` : "/";
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <nav className="site-nav portal-site-nav" aria-label="Momma Mari">
        <a href="https://www.mommamari.com/">Home</a>
        <a href="https://www.mommamari.com/creators">Creators</a>
        <a href="https://www.mommamari.com/brands">Brands</a>
        <Link href="/about" prefetch>About</Link>
        <Link href="/contact" prefetch>Contact</Link>
        <Link href="/login" prefetch>Creator login</Link>
        <Link className="nav-apply" href="/apply" prefetch>Apply Now</Link>
      </nav>
      <div className="demo-bar">
        Pilot. Seed deals are sample data from Oct 17, 2026. TBD means the emails don&apos;t say yet.
      </div>
      <div className="portal-app">
      <aside className="portal-side">
        <Link href={homeHref} className="brand">
          <BrandMark sub="Creator portal" />
        </Link>
        <TabRow>
          {tabs.map((item) => (
            <Link key={item.id} href={`${item.href}${query(viewedId)}`} prefetch className={item.id === tab ? "on" : ""} aria-current={item.id === tab ? "page" : undefined}>
              {item.label}
            </Link>
          ))}
        </TabRow>
        <div className="portal-me">
          <div>
            <strong>{viewer.name}</strong>
            <small>{viewer.role === "admin" ? "Owner" : viewer.role === "manager" ? "Manager" : "Creator"}</small>
          </div>
          <AccountMenu initials={viewer.initials || viewer.name.slice(0, 1)} items={menu} />
        </div>
      </aside>
      <main id="main" className="portal-main wrap" data-tab={tab}>
        {hello}
        <PageGuide guide={pageGuideFor(tab)} />
        {staff ? (
          <div className="switcher" role="navigation" aria-label="Creators">
            {creators.map((creator) => (
              <Link key={creator.id} href={`${tab === "deals" ? "/" : `/${tab}`}${query(creator.id)}`} className={viewedId === creator.id ? "on" : ""} aria-current={viewedId === creator.id ? "page" : undefined}>
                {creator.name}
              </Link>
            ))}
            <Link href={`${tab === "deals" ? "/" : `/${tab}`}?creator=all`} className={viewedId === "all" ? "on" : ""} aria-current={viewedId === "all" ? "page" : undefined}>
              {viewer.role === "manager" ? "My creators" : "All creators"}
            </Link>
          </div>
        ) : null}
        {viewer.role === "admin" && viewedId !== "all" ? (
          <div className="admin-banner">
            You&apos;re signed in as Kamron. This is {creators.find((creator) => creator.id === viewedId)?.name}&apos;s portal.
            They can&apos;t see hidden deals or your notes.
          </div>
        ) : null}
        {children}
      </main>
      </div>
    </>
  );
}

export function MaybeTbd({ value }: { value: string | null | undefined }) {
  if (!value) return <span className="tbd">TBD</span>;
  if (/^TBD\b/.test(value)) return <span className="tbd">{value}</span>;
  return <>{value}</>;
}

export function Chips({ chips }: { chips: { text: string; tone: string }[] }) {
  return (
    <>
      {chips.map((chip) => (
        <span key={chip.text} className={`chip ${chip.tone}`}>{chip.text}</span>
      ))}
    </>
  );
}
