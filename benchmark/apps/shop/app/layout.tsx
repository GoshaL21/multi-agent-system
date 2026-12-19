import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "Shop" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link href="/">Products</Link> <Link href="/cart">Cart</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
