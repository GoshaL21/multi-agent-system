"use client";

import { type FormEvent, useState } from "react";
import { errorMessage, sendJson } from "../lib/client";

export default function AddToCart({ id, name }: { id: string; name: string }) {
  const [qty, setQty] = useState("1");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function add(event: FormEvent) {
    event.preventDefault();
    setStatus(null);
    const res = await sendJson("/api/cart", { productId: id, qty: Number(qty) });
    if (!res.ok) {
      setStatus({ ok: false, text: await errorMessage(res) });
      return;
    }
    setStatus({ ok: true, text: `Added ${qty} × ${name} to the cart` });
  }

  return (
    <form aria-label={`Buy ${name}`} onSubmit={add}>
      <label htmlFor={`qty-${id}`}>Quantity of {name}</label>
      <input
        id={`qty-${id}`}
        type="number"
        min={1}
        value={qty}
        onChange={(e) => setQty(e.target.value)}
      />
      <button type="submit">Add {name} to cart</button>
      {status && (
        <span role={status.ok ? "status" : "alert"} data-testid={`status-${id}`}>
          {status.text}
        </span>
      )}
    </form>
  );
}
