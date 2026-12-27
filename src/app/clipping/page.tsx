import { ClippingSignupForm } from "@/components/clipping-signup-form";
import { PublicShell } from "@/components/public-shell";
import {
  CLIPPING_EVERY_PLAN_INCLUDES,
  CLIPPING_EXTRAS,
  CLIPPING_PATH,
  CLIPPING_PRICE_NOTE,
  CLIPPING_PROPOSAL_PLANS,
  CLIPPING_REVIEW_NOTE,
  CLIPPING_SMALL_STREAMER_OPTIONS,
  clippingFormNote,
} from "@/lib/clipping-signup";
import { publicPageMeta } from "@/lib/public-meta";
import { PUBLIC_ROBOTS } from "@/lib/public-site";

export const metadata = {
  ...publicPageMeta({
    title: "Streamer clipping · Momma Mari",
    description: "Request to join the Momma Mari streamer clipping service as a streamer, a content creator, or both. Prices are proposals. Nothing is charged.",
    path: CLIPPING_PATH,
  }),
  robots: PUBLIC_ROBOTS,
};

export default async function ClippingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams;
  const note = clippingFormNote(params.error);
  return (
    <PublicShell
      title="Stream to Shorts"
      lede="Your streams, clipped in your style. Send a request to join as a streamer, a content creator, or both. A request is not an account."
    >
      {note ? <p className="note alert" role="alert">{note}</p> : null}
      <div className="callout" role="status">
        <b>The clipping service is not live yet.</b>
        <p>This page saves a request for Kamron to review. No account is created, nothing is charged, and nothing is emailed. Every listed package price is a proposal.</p>
      </div>
      <p className="sec-title">Plans and proposed prices</p>
      <p className="note">{CLIPPING_PRICE_NOTE}</p>
      <p className="note">{CLIPPING_REVIEW_NOTE}</p>
      <div className="public-grid">
        {CLIPPING_PROPOSAL_PLANS.map((plan) => (
          <article key={plan.id} className="card" data-plan={plan.id}>
            <p className="caption">Proposal</p>
            <h2>{plan.name}</h2>
            <p><b>{plan.price}</b> {plan.billing}</p>
            <p>{plan.included}</p>
            <p>AI editing on this tier.</p>
            <p>{plan.humanReview ? "Human review: a person reviews every clip." : "Human review: no. AI edit and quality check only."}</p>
          </article>
        ))}
      </div>
      <p className="sec-title">Small-streamer options, not decided</p>
      <p className="note">Kamron floated a cheap small-streamer price of about $5 a day or $5 an hour. He did not choose between those, and they do not replace the proposal prices above. Neither is the live price.</p>
      <div className="public-grid">
        {CLIPPING_SMALL_STREAMER_OPTIONS.map((option) => (
          <article key={option.id} className="card" data-small-option={option.id}>
            <p className="caption">Not decided</p>
            <h2>{option.name}</h2>
            <p><b>{option.price}</b></p>
            <p>{option.note}</p>
          </article>
        ))}
      </div>
      <p className="sec-title">Extras, still proposals</p>
      <div className="public-grid">
        {CLIPPING_EXTRAS.map((extra) => (
          <article key={extra.id} className="card">
            <p className="caption">Proposal</p>
            <h2>{extra.name}</h2>
            <p><b>{extra.price}</b> {extra.billing}</p>
            <p>{extra.included}</p>
          </article>
        ))}
      </div>
      <p className="sec-title">Every plan includes</p>
      <ul>
        {CLIPPING_EVERY_PLAN_INCLUDES.map((item) => <li key={item}>{item}</li>)}
      </ul>
      <p className="sec-title">Request to join</p>
      <p>Tell us who you are and how you want to work with Momma Mari. You can ask to join as a streamer for the clipping service, as a content creator, or both.</p>
      <ClippingSignupForm />
    </PublicShell>
  );
}
