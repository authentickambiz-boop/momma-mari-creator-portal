import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { KIDS_STANDARD_PATH } from "@/lib/kids-standard";
import { MEET_HREF, MEET_LABEL } from "@/lib/public-creators";

export function PublicShell({ title, lede, children, showFoot = true }: { title: string; lede: string; children: React.ReactNode; showFoot?: boolean }) {
  return (
    <>
    <a className="skip" href="#main">Skip to content</a>
    <main id="main" className="wrap">
      <header className="public-head">
        <BrandMark sub="Creator management" />
        <nav className="public-nav site-nav" aria-label="Public">
          <a href="https://www.mommamari.com/">Home</a>
          <a href="https://www.mommamari.com/creators">Creators</a>
          <a href="https://www.mommamari.com/brands">Brands</a>
          <Link href="/about" prefetch>About</Link>
          <Link href="/contact" prefetch>Contact</Link>
          <Link href="/login" prefetch>Creator login</Link>
          <Link className="nav-apply" href="/apply" prefetch>Apply Now</Link>
          <Link href="/services" prefetch>Services</Link>
          <Link href="/clipping" prefetch>Clipping</Link>
          <Link href="/packages" prefetch>Packages</Link>
          <Link href="/pricing">Plans</Link>
          <Link href={MEET_HREF}>{MEET_LABEL}</Link>
          <Link href="/work">Work</Link>
          <Link href="/gift-guide">Gift guide</Link>
          <Link href="/inquire">Work with us</Link>
          <Link href="/apply">Apply</Link>
          <Link href="/login">Creator login</Link>
        </nav>
      </header>
      <h1>{title}</h1>
      <p>{lede}</p>
      {children}
      {showFoot ? (
      <footer className="public-foot">
        <Link href="/about">About</Link>
        <Link href="/contact">Contact</Link>
        <Link href="/faq">FAQ</Link>
        <Link href="/careers">Careers</Link>
        <Link href="/press">Press</Link>
        <Link href={KIDS_STANDARD_PATH}>Kids in content</Link>
      </footer>
      ) : null}
    </main>
    </>
  );
}
