import { notFound } from "next/navigation";
import { formatPrice } from "../../../lib/money";
import { findOrder } from "../../../lib/store";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

export default async function OrderPage({ params }: Props) {
  const { id } = await params;
  const order = findOrder(id);
  if (!order) {
    notFound();
  }
  return (
    <main>
      <h1>Thank you for your order</h1>
      <p data-testid="order-id">Order {order.id}</p>
      <ul aria-label="Order lines">
        {order.lines.map((l) => (
          <li key={l.id}>
            {l.qty} × {l.name}
          </li>
        ))}
      </ul>
      {order.discount > 0 && <p data-testid="discount">Discount: −{formatPrice(order.discount)}</p>}
      <p data-testid="order-total">Total: {formatPrice(order.total)}</p>
    </main>
  );
}
