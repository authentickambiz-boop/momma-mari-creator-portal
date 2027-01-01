import Link from "next/link";
import { PublicShell } from "@/components/public-shell";
import { publicPageMeta } from "@/lib/public-meta";
import { CLIPPING_PATH } from "@/lib/clipping-signup";
import { BRAND_INQUIRY_HREF, BRAND_INQUIRY_LABEL, PUBLIC_ROBOTS, REPLY_PROMISE, SERVICES } from "@/lib/public-site";

export const metadata = {
  ...publicPageMeta({
    title: "Services · Momma Mari",
    description: "Brand partnerships and creator management from Momma Mari.",
    path: "/services",
  }),
  robots: PUBLIC_ROBOTS,
};

export default function ServicesPage() {
  return (
    <PublicShell title="Services" lede="Momma Mari works with brands and the creators on its roster.">
      <div className="public-grid">
        {SERVICES.map((service) => (
          <article key={service.title} className="card">
            <h2>{service.title}</h2>
            <p>{service.body}</p>
          </article>
        ))}
      </div>
      <article className="card">
        <h2>Streamer clipping</h2>
        <p>Small streamers can request to join as a streamer, a content creator, or both. Package prices on that page are proposals. A request does not create an account or take payment.</p>
        <p><Link href={CLIPPING_PATH}>Request to join streamer clipping</Link></p>
      </article>
      <p><Link href={BRAND_INQUIRY_HREF}>{BRAND_INQUIRY_LABEL}</Link>. Share the campaign. {REPLY_PROMISE}</p>
    </PublicShell>
  );
}
