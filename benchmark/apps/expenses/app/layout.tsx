import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "Expenses" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link href="/">Expenses</Link> <Link href="/summary">Summary</Link>{" "}
          <Link href="/import">Import CSV</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
