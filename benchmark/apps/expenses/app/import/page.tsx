"use client";

import { type FormEvent, useState } from "react";
import { errorMessage, sendJson } from "../../lib/client";

export default function ImportPage() {
  const [csv, setCsv] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function upload(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const res = await sendJson("/api/import", { csv });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    const data = await res.json();
    setNotice(`Imported ${data.imported} expenses`);
    setCsv("");
  }

  return (
    <main>
      <h1>Import CSV</h1>
      <p>One expense per line: date,description,amount,category</p>
      <form aria-label="Import" onSubmit={upload}>
        <label htmlFor="csv">CSV</label>
        <textarea id="csv" rows={8} cols={60} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <button type="submit">Import</button>
      </form>
      {error && (
        <p role="alert" data-testid="import-error">
          {error}
        </p>
      )}
      {notice && <p data-testid="import-notice">{notice}</p>}
    </main>
  );
}
