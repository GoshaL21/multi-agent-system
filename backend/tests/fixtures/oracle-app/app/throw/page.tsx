"use client";

import { useEffect } from "react";

export default function ThrowPage() {
  useEffect(() => {
    console.error("fixture: console error");
    setTimeout(() => {
      throw new Error("fixture: uncaught page error");
    }, 0);
  }, []);
  return <h1>throwing page</h1>;
}
