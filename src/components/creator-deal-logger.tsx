import { DEAL_LOG_STAGES, type DealLogRow } from "@/lib/creator-deal-log";
import {
  deleteDealLogAction,
  logDealAction,
  updateDealLogAction,
  updateDealLogStageAction,
} from "@/app/deal-log-actions";

export function CreatorDealLogger({
  rows,
  canEdit,
  note,
}: {
  rows: DealLogRow[];
  canEdit: boolean;
  note?: string | null;
}) {
  const counts = DEAL_LOG_STAGES.map((stage) => ({
    stage,
    count: rows.filter((row) => row.stage === stage).length,
  }));
  return (
    <div className="stack">
      {note ? <p className="note">{note}</p> : null}
      <section className="card stack">
        <div className="sec-title">Stage counts</div>
        <p className="note">
          {counts.filter((item) => item.count > 0).map((item) => `${item.stage.replace("_", " ")} ${item.count}`).join(" · ") || "No personal deals logged yet."}
        </p>
      </section>
      {canEdit ? (
        <form action={logDealAction} className="card stack">
          <div className="sec-title">Log a deal</div>
          <label>Brand<input name="brand" required /></label>
          <label>Title<input name="title" /></label>
          <label>
            Stage
            <select name="stage" defaultValue="inquiry">
              {DEAL_LOG_STAGES.map((stage) => <option key={stage} value={stage}>{stage.replace("_", " ")}</option>)}
            </select>
          </label>
          <label>Amount<input name="amountDisplay" placeholder="$500" /></label>
          <label>Contact<input name="contact" /></label>
          <label>Deliverables<textarea name="deliverables" rows={2} /></label>
          <label>Due on<input name="dueOn" placeholder="2026-11-20" /></label>
          <label>Notes<textarea name="notes" rows={3} /></label>
          <p className="note">This stays on your personal log. It does not open an agency deal, a contract, or a payout.</p>
          <button className="btn" type="submit">Save deal</button>
        </form>
      ) : (
        <p className="note">Read-only oversight. Creators edit their own log.</p>
      )}
      {rows.length === 0 ? <p className="note empty">No personal deals on this log.</p> : null}
      {rows.map((row) => (
        <article key={row.id} className="card stack">
          <h2>{row.brand}</h2>
          {row.title ? <p>{row.title}</p> : null}
          <p className="note">{row.creatorName} · {row.stage.replace("_", " ")}{row.amountDisplay ? ` · ${row.amountDisplay}` : ""}{row.dueOn ? ` · due ${row.dueOn}` : ""}</p>
          {row.deliverables ? <p>{row.deliverables}</p> : null}
          {row.notes ? <p className="note">{row.notes}</p> : null}
          {canEdit ? (
            <>
              <form action={updateDealLogStageAction} className="stack">
                <input type="hidden" name="id" value={row.id} />
                <label>
                  Update stage
                  <select name="stage" defaultValue={row.stage}>
                    {DEAL_LOG_STAGES.map((stage) => <option key={stage} value={stage}>{stage.replace("_", " ")}</option>)}
                  </select>
                </label>
                <button className="btn ghost" type="submit">Save stage</button>
              </form>
              <form action={updateDealLogAction} className="stack">
                <input type="hidden" name="id" value={row.id} />
                <label>Brand<input name="brand" defaultValue={row.brand} required /></label>
                <label>Title<input name="title" defaultValue={row.title ?? ""} /></label>
                <input type="hidden" name="stage" value={row.stage} />
                <label>Amount<input name="amountDisplay" defaultValue={row.amountDisplay ?? ""} /></label>
                <label>Notes<textarea name="notes" rows={2} defaultValue={row.notes ?? ""} /></label>
                <button className="btn ghost" type="submit">Save changes</button>
              </form>
              <form action={deleteDealLogAction}>
                <input type="hidden" name="id" value={row.id} />
                <button className="btn ghost" type="submit">Remove from log</button>
              </form>
            </>
          ) : null}
        </article>
      ))}
    </div>
  );
}
