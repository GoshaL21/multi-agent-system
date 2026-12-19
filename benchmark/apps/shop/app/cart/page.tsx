"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { errorMessage, sendJson } from "../../lib/client";
import { formatPrice } from "../../lib/money";

type Line = { id: string; name: string; price: number; qty: number; lineTotal: number };

export default function CartPage() {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [coupon, setCoupon] = useState("");
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const show = useCallback((cart: { lines: Line[]; total: number }) => {
    setLines(cart.lines);
    setTotal(cart.total);
    setLoaded(true);
  }, []);

  useEffect(() => {
    fetch("/api/cart")
      .then((res) => res.json())
      .then(show)
      .catch(() => setCartError("Could not load the cart"));
  }, [show]);

  async function changeQty(line: Line, qty: number) {
    setCartError(null);
    const res = await sendJson(`/api/cart/${line.id}`, { qty }, "PATCH");
    if (!res.ok) {
      setCartError(await errorMessage(res));
      return;
    }
    show(await res.json());
  }

  async function checkout(event: FormEvent) {
    event.preventDefault();
    setCheckoutError(null);
    const res = await sendJson("/api/checkout", { email, coupon });
    if (!res.ok) {
      setCheckoutError(await errorMessage(res));
      return;
    }
    const order = await res.json();
    router.push(`/orders/${order.id}`);
  }

  if (!loaded) {
    return <main>{cartError ?? "Loading…"}</main>;
  }
  return (
    <main>
      <h1>Your cart</h1>
      {lines.length === 0 ? (
        <p data-testid="empty-cart">Your cart is empty.</p>
      ) : (
        <table aria-label="Cart">
          <tbody>
            {lines.map((line) => (
              <tr key={line.id}>
                <td>{line.name}</td>
                <td>
                  <input
                    aria-label={`Quantity of ${line.name}`}
                    type="number"
                    min={0}
                    defaultValue={line.qty}
                    onBlur={(e) => changeQty(line, Number(e.target.value))}
                  />
                </td>
                <td>{formatPrice(line.lineTotal)}</td>
                <td>
                  <button type="button" onClick={() => changeQty(line, 0)}>
                    Remove {line.name}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {cartError && (
        <p role="alert" data-testid="cart-error">
          {cartError}
        </p>
      )}
      <p data-testid="cart-total">Total: {formatPrice(total)}</p>

      <form aria-label="Checkout" onSubmit={checkout}>
        <label htmlFor="email">Email</label>
        <input id="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="coupon">Coupon code</label>
        <input id="coupon" value={coupon} onChange={(e) => setCoupon(e.target.value)} />
        <button type="submit">Place order</button>
      </form>
      {checkoutError && (
        <p role="alert" data-testid="checkout-error">
          {checkoutError}
        </p>
      )}
    </main>
  );
}
