import { useState } from "react";
import { retryPdf, type FindPdf, type PdfFailure, type PdfRelinkResult } from "@/home/pdfRecovery";
import { plainError } from "@/plainError";

/** Why a PDF did not load, and the two ways out: load it again, or point Tangent at the file. */
export default function PdfProblem({ path, failure, findFile }: { path: string; failure: PdfFailure; findFile?: () => ReturnType<FindPdf> }) {
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Exclude<PdfRelinkResult, { kind: "relinked" | "cancelled" }>>();
  const run = async (work: () => Promise<PdfRelinkResult>) => {
    setBusy(true); setFound(undefined);
    try { const result = await work(); if (result.kind !== "relinked" && result.kind !== "cancelled") setFound(result); }
    catch (e) { setFound({ kind: "error", reason: plainError(e) }); }
    finally { setBusy(false); }
  };
  const find = findFile && <button type="button" className={failure.missing && !found ? "tl-primary" : "tl-quiet"} disabled={busy} onClick={() => void run(findFile)}>{found ? "Choose another file…" : "Find the file…"}</button>;
  return <div className="pdf-problem"><p role="status">{found?.reason ?? (failure.missing ? "This PDF was moved, renamed or deleted." : failure.reason)}</p>
    <div>{found?.kind === "unverified" && <button type="button" className="tl-primary" disabled={busy} onClick={() => void run(found.confirm)}>Use this file</button>}
      {failure.missing && find}<button type="button" className="tl-quiet" disabled={busy} onClick={() => retryPdf(path)}>Try again</button>{!failure.missing && find}</div></div>;
}
