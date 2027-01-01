import Link from "next/link";
import { PublicShell } from "@/components/public-shell";
import { CLIPPING_PATH } from "@/lib/clipping-signup";

export const metadata = {
  title: "Clipping request received · Momma Mari",
  robots: { index: false, follow: false },
};

export default function ClippingThanksPage() {
  return (
    <PublicShell title="Request saved for review" lede="Thanks. Your request is saved for Kamron to review.">
      <p className="note">This is a request only. No account was created, nothing was charged, and nothing was emailed.</p>
      <p><Link href={CLIPPING_PATH}>Back to streamer clipping</Link></p>
    </PublicShell>
  );
}
