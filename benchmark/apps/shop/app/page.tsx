import { formatPrice } from "../lib/money";
import { listProducts } from "../lib/store";
import AddToCart from "./add-to-cart";

export const dynamic = "force-dynamic";

export default function Home() {
  return (
    <main>
      <h1>Products</h1>
      <ul aria-label="Products">
        {listProducts().map((p) => (
          <li key={p.id} data-testid={`product-${p.id}`}>
            <strong>{p.name}</strong> {formatPrice(p.price)} ({p.stock} in stock)
            <AddToCart id={p.id} name={p.name} />
          </li>
        ))}
      </ul>
    </main>
  );
}
