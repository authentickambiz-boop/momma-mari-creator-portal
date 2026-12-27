import { submitClippingSignupAction } from "@/app/clipping-actions";
import { PrivacyNotice } from "@/components/privacy-notice";
import {
  CLIPPING_PLAN_IDS,
  CLIPPING_PROPOSAL_PLANS,
  CLIPPING_SMALL_STREAMER_OPTIONS,
  clippingPlanLabel,
} from "@/lib/clipping-signup";

export function ClippingSignupForm() {
  return (
    <form action={submitClippingSignupAction} className="card stack public-form">
      <label>Name
        <input name="name" required autoComplete="name" maxLength={80} />
      </label>
      <label>Email
        <input name="email" type="email" required autoComplete="email" maxLength={120} />
      </label>
      <fieldset>
        <legend>I want to join as</legend>
        <label><input type="radio" name="role" value="streamer" required /> Streamer (clipping service)</label>
        <label><input type="radio" name="role" value="creator" /> Content creator</label>
        <label><input type="radio" name="role" value="both" /> Both</label>
      </fieldset>
      <label>Channel or social links (Twitch, Kick, YouTube, TikTok, Instagram, or other)
        <input name="links" maxLength={400} />
      </label>
      <label>Main platform you stream or post on
        <input name="mainPlatform" maxLength={80} />
      </label>
      <label>Games or content type
        <input name="games" maxLength={160} />
      </label>
      <label>If streamer: which plan are you interested in?
        <select name="plan" defaultValue="not_sure">
          {CLIPPING_PLAN_IDS.map((id) => (
            <option key={id} value={id}>{clippingPlanLabel(id)}</option>
          ))}
        </select>
      </label>
      <p className="note">Proposal plans stay proposals. {CLIPPING_SMALL_STREAMER_OPTIONS.map((item) => item.price).join(" and ")} are not decided, and neither is the live price.</p>
      <label>If streamer: about how many streams a week
        <input name="streamsPerWeek" maxLength={40} />
      </label>
      <label>If streamer: typical stream length
        <input name="streamLength" maxLength={40} />
      </label>
      <label>If streamer: anything we should leave out of your clips (optional)
        <input name="leaveOut" maxLength={400} />
      </label>
      <label>
        <input type="checkbox" name="rights" value="1" /> I have the rights to the footage I would send.
      </label>
      <p className="note">You send your own recording. We do not download streams from YouTube.</p>
      <label>If content creator: a short note on the content you make and what you are looking for from Momma Mari
        <textarea name="creatorNote" rows={4} maxLength={1000} />
      </label>
      <label>Notes (optional)
        <textarea name="notes" rows={3} maxLength={1000} />
      </label>
      <div className="leave-blank" aria-hidden="true">
        <label>Leave this blank
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <p className="note">Sending this form is a request only. It does not create an account, and nothing is charged. Nothing is emailed.</p>
      <PrivacyNotice />
      <button className="btn" type="submit">Send request</button>
      <p className="caption">Proposal plans: {CLIPPING_PROPOSAL_PLANS.map((plan) => `${plan.name} ${plan.price}`).join(", ")}.</p>
    </form>
  );
}
