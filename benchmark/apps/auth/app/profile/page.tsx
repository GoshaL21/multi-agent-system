"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { errorMessage, postJson } from "../../lib/client";

type User = { id: string; email: string; name: string };

export default function ProfilePage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/me").then(async (res) => {
      if (!res.ok) {
        setUser(null);
        setLoaded(true);
        return;
      }
      const me: User = await res.json();
      setUser(me);
      setName(me.name);
      setLoaded(true);
    });
  }, []);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    setNameError(null);
    setNameNotice(null);
    const res = await postJson("/api/me", { name }, "PATCH");
    if (!res.ok) {
      setNameError(await errorMessage(res));
      return;
    }
    setUser(await res.json());
    setNameNotice("Name saved");
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);
    const res = await postJson("/api/me", { currentPassword: current, newPassword: next }, "PATCH");
    if (res.status === 401) {
      router.push("/login"); // the session has expired
      return;
    }
    if (!res.ok) {
      setPasswordError(await errorMessage(res));
      return;
    }
    setCurrent("");
    setNext("");
    setPasswordNotice("Password changed");
  }

  async function logout() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  if (!loaded) {
    return <main>Loading…</main>;
  }
  if (!user) {
    return (
      <main>
        <h1>Profile</h1>
        <p data-testid="logged-out">
          You are not logged in. <Link href="/login">Log in</Link>
        </p>
      </main>
    );
  }
  return (
    <main>
      <h1>Profile</h1>
      <p data-testid="whoami">
        Signed in as {user.name} ({user.email})
      </p>
      <button type="button" onClick={logout}>
        Log out
      </button>

      <form aria-label="Edit name" onSubmit={saveName}>
        <label htmlFor="name">Name</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Save name</button>
      </form>
      {nameError && (
        <p role="alert" data-testid="name-error">
          {nameError}
        </p>
      )}
      {nameNotice && <p data-testid="name-notice">{nameNotice}</p>}

      <form aria-label="Edit password" onSubmit={changePassword}>
        <label htmlFor="current">Current password</label>
        <input
          id="current"
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
        />
        <label htmlFor="new">New password</label>
        <input id="new" type="password" value={next} onChange={(e) => setNext(e.target.value)} />
        <button type="submit">Change password</button>
      </form>
      {passwordError && (
        <p role="alert" data-testid="password-error">
          {passwordError}
        </p>
      )}
      {passwordNotice && <p data-testid="password-notice">{passwordNotice}</p>}
    </main>
  );
}
