import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "Accounts" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link href="/">Home</Link> <Link href="/register">Register</Link>{" "}
          <Link href="/login">Log in</Link> <Link href="/profile">Profile</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
