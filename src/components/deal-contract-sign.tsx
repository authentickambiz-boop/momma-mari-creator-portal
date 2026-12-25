"use client";

import { useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { withBasePath } from "@/lib/format";
import { ATTORNEY_NOTE, ESIGN_CONSENT_LABEL, READ_CONSENT_LABEL } from "@/lib/sign-copy";
import type { ContractView, SignatureView } from "@/lib/types";

function signedCopy(signatures: SignatureView[], contractId: string) {
  return signatures.find((row) => row.contractId === contractId && (row.status === "final" || row.status === "pending_countersign"));
}

function signedWhen(value: string | null) {
  if (!value) return "";
  return `${value.slice(0, 16).replace("T", " ")} UTC`;
}

export function DealContractSign({
  dealId,
  brand,
  workflowStage,
  contracts,
  signatures,
  canSign,
  guardianLabel,
}: {
  dealId: string;
  brand: string;
  workflowStage: string | null;
  contracts: ContractView[];
  signatures: SignatureView[];
  canSign: boolean;
  guardianLabel: string | null;
}) {
  if (contracts.length === 0) return null;
  return (
    <div className="deal-contract-sign">
      {contracts.map((contract) => (
        <ContractCard
          key={contract.id}
          dealId={dealId}
          brand={brand}
          workflowStage={workflowStage}
          contract={contract}
          signatures={signatures}
          canSign={canSign}
          guardianLabel={guardianLabel}
        />
      ))}
    </div>
  );
}

function ContractCard({
  dealId,
  brand,
  workflowStage,
  contract,
  signatures,
  canSign,
  guardianLabel,
}: {
  dealId: string;
  brand: string;
  workflowStage: string | null;
  contract: ContractView;
  signatures: SignatureView[];
  canSign: boolean;
  guardianLabel: string | null;
}) {
  const signed = signedCopy(signatures, contract.id);
  const requested = signatures.some((row) => row.contractId === contract.id && row.status === "requested");
  const signWindow = workflowStage === "approved_by_agency" || workflowStage === "awaiting_signature";
  const signable = contract.status === "approved" && (contract.signingFormat === "pdf" || contract.signingFormat === "docusign");
  const ready = canSign && signWindow && requested && signable && contract.portalFile && !signed;
  const fileHref = withBasePath(`/api/deals/${dealId}/contracts/${contract.id}/file`);
  const downloadHref = `${fileHref}?download=1`;
  const [open, setOpen] = useState(false);

  return (
    <section className="contract-ready" aria-label={`${brand} contract`}>
      <div className="contract-ready-head">
        <b>{signed ? "Signed" : ready ? "Contract ready to sign" : "Contract"}</b>
        {signed ? <span className="signed-badge">Signed</span> : ready ? <span className="ready-badge">Ready to sign</span> : null}
      </div>
      <p className="note">v{contract.version} · {contract.filename}</p>
      {signed ? (
        <p className="signed-meta">
          Signed by {signed.signerName ?? "the creator"}
          {signed.signedAt ? ` · ${signedWhen(signed.signedAt)}` : ""}
          {signed.status === "pending_countersign" ? " · Waiting for Momma Mari to countersign" : ""}
        </p>
      ) : null}
      {contract.portalFile ? (
        <>
          <iframe className="sign-frame deal-sign-frame" title={`${brand} contract`} src={fileHref} />
          <p className="contract-file-links">
            <a className="sign-pdf-link" href={fileHref} target="_blank" rel="noopener noreferrer">Open full PDF</a>
            <a className="sign-pdf-link" href={downloadHref}>Download PDF</a>
          </p>
        </>
      ) : (
        <p className="note">This contract file is not stored on the portal yet.</p>
      )}
      {ready ? (
        <button className="btn" type="button" onClick={() => setOpen(true)}>Sign this contract</button>
      ) : null}
      {signed ? (
        <p className="contract-file-links">
          {signed.signedFilename ? (
            <a className="sign-pdf-link" href={withBasePath(`/api/deals/${dealId}/signatures/${signed.id}/file`)}>{signed.signedFilename}</a>
          ) : null}
          <a className="sign-pdf-link" href={withBasePath(`/api/deals/${dealId}/signatures/${signed.id}/certificate`)} target="_blank" rel="noopener noreferrer">
            Download e-signature certificate
          </a>
          <a className="sign-pdf-link" href={withBasePath(`/api/deals/${dealId}/signatures/${signed.id}/certificate?format=pdf`)}>
            Certificate PDF
          </a>
        </p>
      ) : null}
      {open ? (
        <SignDrawer
          dealId={dealId}
          contractId={contract.id}
          brand={brand}
          guardianLabel={guardianLabel}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  );
}

function SignDrawer({
  dealId,
  contractId,
  brand,
  guardianLabel,
  onClose,
}: {
  dealId: string;
  contractId: string;
  brand: string;
  guardianLabel: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [kind, setKind] = useState<"typed" | "drawn">("typed");
  const [legalName, setLegalName] = useState("");
  const [consentEsign, setConsentEsign] = useState(false);
  const [consentRead, setConsentRead] = useState(false);
  const [guardianConfirm, setGuardianConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function startDraw(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    drawing.current = true;
    canvas.setPointerCapture(event.pointerId);
    const { x, y } = point(event);
    ctx.strokeStyle = "#1c1917";
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x, y);
  }

  function moveDraw(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = point(event);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function padIsBlank() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return true;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] !== 0) return false;
    }
    return true;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!legalName.trim()) {
      setError("Enter your full legal name.");
      return;
    }
    if (!consentEsign || !consentRead) {
      setError("Check both boxes: agree to sign electronically, and confirm you have read and agree.");
      return;
    }
    if (guardianLabel && !guardianConfirm) {
      setError(guardianLabel);
      return;
    }
    let signaturePng = "";
    if (kind === "drawn") {
      if (padIsBlank() || !canvasRef.current) {
        setError("Draw your signature, or switch to a typed signature.");
        return;
      }
      signaturePng = canvasRef.current.toDataURL("image/png");
    }
    setSaving(true);
    try {
      const response = await fetch(withBasePath(`/api/deals/${dealId}/contracts/${contractId}/sign`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legalName,
          signatureKind: kind,
          signaturePng,
          consentEsign,
          consentRead,
          guardianConfirm,
        }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        setError(payload.error ?? "That signature was not saved. Nothing was emailed.");
        return;
      }
      onClose();
      router.refresh();
    } catch {
      setError("That signature was not saved. Nothing was emailed.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="sign-drawer-backdrop" role="presentation" onClick={onClose}>
      <div
        className="sign-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sign-drawer-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sign-drawer-head">
          <h2 id="sign-drawer-title">Sign {brand}</h2>
          <button className="btn ghost" type="button" onClick={onClose}>Close</button>
        </div>
        <p className="note">{ATTORNEY_NOTE}</p>
        <form className="wizard" onSubmit={onSubmit}>
          <label>
            Full legal name
            <input
              type="text"
              name="legalName"
              autoComplete="name"
              aria-label="Full legal name"
              required
              value={legalName}
              onChange={(event) => setLegalName(event.target.value)}
            />
          </label>
          <fieldset>
            <legend>Signature</legend>
            <label className="check">
              <input type="radio" name="signatureKind" value="typed" checked={kind === "typed"} onChange={() => setKind("typed")} />
              Type my name as the signature
            </label>
            <label className="check">
              <input type="radio" name="signatureKind" value="drawn" checked={kind === "drawn"} onChange={() => setKind("drawn")} />
              Draw my signature
            </label>
          </fieldset>
          {kind === "drawn" ? (
            <div>
              <canvas
                ref={canvasRef}
                className="sign-pad"
                width={640}
                height={200}
                aria-label="Draw your signature"
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={() => { drawing.current = false; }}
                onPointerLeave={() => { drawing.current = false; }}
              />
              <button
                className="btn ghost"
                type="button"
                onClick={() => {
                  const canvas = canvasRef.current;
                  const ctx = canvas?.getContext("2d");
                  if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
                }}
              >
                Clear
              </button>
            </div>
          ) : (
            <p className="typed-preview">{legalName.trim() || "Your typed name will appear here"}</p>
          )}
          <label className="check">
            <input type="checkbox" checked={consentEsign} onChange={(event) => setConsentEsign(event.target.checked)} />
            {ESIGN_CONSENT_LABEL}
          </label>
          <label className="check">
            <input type="checkbox" checked={consentRead} onChange={(event) => setConsentRead(event.target.checked)} />
            {READ_CONSENT_LABEL}
          </label>
          {guardianLabel ? (
            <label className="check">
              <input type="checkbox" checked={guardianConfirm} onChange={(event) => setGuardianConfirm(event.target.checked)} />
              {guardianLabel}
            </label>
          ) : null}
          {error ? <p className="note alert" role="alert">{error}</p> : null}
          <div className="wizard-actions">
            <button className="btn" type="submit" disabled={saving}>{saving ? "Saving…" : "Sign"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
