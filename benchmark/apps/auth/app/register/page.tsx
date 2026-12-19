"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { errorMessage, postJson } from "../../lib/client";

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function register(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const res = await postJson("/api/register", { email, name, password });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    router.push("/profile");
  }

  return (
    <main>
      <h1>Create an account</h1>
      <form aria-label="Register" onSubmit={register}>
        <label htmlFor="email">Email</label>
        <input id="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="name">Name</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor="password">Password</label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button type="submit">Create account</button>
      </form>
      {error && (
        <p role="alert" data-testid="form-error">
          {error}
        </p>
      )}
    </main>
  );
}
