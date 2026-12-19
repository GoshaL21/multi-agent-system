import Link from "next/link";
import type { ReactNode } from "react";

export const metadata = { title: "Blog" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav>
          <Link href="/">Posts</Link> <Link href="/new">Write a post</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
