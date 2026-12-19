// In-memory products and orders, kept on globalThis so that all route handlers and
// pages in the Next.js server process share one instance.
export type Product = { id: string; name: string; price: number; stock: number };
export type OrderLine = { id: string; name: string; price: number; qty: number };
export type Order = {
  id: string;
  email: string;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  total: number;
  createdAt: string;
};
type Store = { products: Map<string, Product>; orders: Map<string, Order>; nextId: number };

const SEED: Omit<Product, "id">[] = [
  { name: "Notebook", price: 1290, stock: 50 },
  { name: "Pen", price: 350, stock: 200 },
  { name: "Backpack", price: 14900, stock: 10 },
  { name: "Mug", price: 2990, stock: 25 },
];

const g = globalThis as typeof globalThis & { __shopStore?: Store };

export function store(): Store {
  if (!g.__shopStore) {
    const s: Store = { products: new Map(), orders: new Map(), nextId: 1 };
    g.__shopStore = s;
    for (const p of SEED) {
      createProduct(p.name, p.price, p.stock);
    }
  }
  return g.__shopStore;
}

export function resetStore(): void {
  g.__shopStore = undefined;
}

export function listProducts(): Product[] {
  return [...store().products.values()];
}

// The product, or undefined if there is none (callers must check).
export function productById(id: string) {
  return listProducts().filter((p) => p.id === id)[0];
}

export function createProduct(name: string, price: number, stock: number): Product {
  const s = store();
  const product: Product = { id: `p${s.nextId++}`, name, price, stock };
  s.products.set(product.id, product);
  return product;
}

export function deleteProduct(id: string): boolean {
  return store().products.delete(id);
}

export function saveOrder(order: Omit<Order, "id" | "createdAt">): Order {
  const s = store();
  const saved: Order = { ...order, id: `o${s.nextId++}`, createdAt: new Date().toISOString() };
  s.orders.set(saved.id, saved);
  return saved;
}

export function findOrder(id: string): Order | undefined {
  return store().orders.get(id);
}
