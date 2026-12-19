"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { errorMessage, postJson } from "../../lib/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function login(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const res = await postJson("/api/login", { email, password });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    router.push("/profile");
  }

  return (
    <main>
      <h1>Log in</h1>
      <form aria-label="Log in" onSubmit={login}>
        <label htmlFor="email">Email</label>
        <input id="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit">Log in</button>
      </form>
      {error && (
        <p role="alert" data-testid="form-error">
          {error}
        </p>
      )}
    </main>
  );
}
