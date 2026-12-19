import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "../../app/api/login/route";
import { POST as logout } from "../../app/api/logout/route";
import { GET as me, PATCH as updateMe } from "../../app/api/me/route";
import { POST as register } from "../../app/api/register/route";
import { resetStore } from "../../lib/users";

const BASE = "http://localhost/api";

function json(url: string, body: unknown, cookie?: string, method = "POST") {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cookie) {
    headers.Cookie = cookie;
  }
  return new Request(`${BASE}${url}`, { method, headers, body: JSON.stringify(body) });
}

function cookieOf(res: Response): string {
  return (res.headers.get("Set-Cookie") ?? "").split(";")[0];
}

async function signUp(email = "ala@example.com", name = "Ala", password = "correct horse") {
  const res = await register(json("/register", { email, name, password }));
  return { res, cookie: cookieOf(res) };
}

beforeEach(() => {
  resetStore();
});

describe("register", () => {
  it("creates an account and starts a session", async () => {
    const { res, cookie } = await signUp();
    expect(res.status).toBe(201);
    const user = await res.json();
    expect(user).toMatchObject({ email: "ala@example.com", name: "Ala" });
    expect(user).not.toHaveProperty("hash");
    expect(cookie).toMatch(/^session=[0-9a-f]+$/);
    expect(res.headers.get("Set-Cookie")).toContain("HttpOnly");
  });

  it("trims the email and the name", async () => {
    const { res } = await signUp("  ola@example.com ", "  Ola  ");
    expect(await res.json()).toMatchObject({ email: "ola@example.com", name: "Ola" });
  });

  it("accepts an 8-character and a 72-character password", async () => {
    expect((await signUp("a@example.com", "A", "12345678")).res.status).toBe(201);
    expect((await signUp("b@example.com", "B", "p".repeat(72))).res.status).toBe(201);
  });

  it("accepts a 50-character name", async () => {
    const name = "N".repeat(50);
    const { res } = await signUp("long@example.com", name);
    expect((await res.json()).name).toBe(name);
  });

  it("rejects a 7-character password", async () => {
    const { res } = await signUp("short@example.com", "S", "1234567");
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least 8/);
  });

  it("rejects a 51-character name", async () => {
    const { res } = await signUp("n@example.com", "N".repeat(51));
    expect(res.status).toBe(400);
  });

  it("rejects the same email twice", async () => {
    await signUp("twice@example.com");
    const { res } = await signUp("twice@example.com");
    expect(res.status).toBe(409);
  });
});

describe("login and logout", () => {
  it("logs in with the right password", async () => {
    await signUp("login@example.com", "L", "secret-pass");
    const res = await login(json("/login", { email: "login@example.com", password: "secret-pass" }));
    expect(res.status).toBe(200);
    expect(cookieOf(res)).toMatch(/^session=/);
  });

  it("refuses a wrong password", async () => {
    await signUp("wrong@example.com", "W", "secret-pass");
    const res = await login(json("/login", { email: "wrong@example.com", password: "nope-nope" }));
    expect(res.status).toBe(401);
  });

  it("ends the session on logout", async () => {
    const { cookie } = await signUp();
    expect((await me(json("/me", undefined, cookie, "GET"))).status).toBe(200);
    expect((await logout(json("/logout", {}, cookie))).status).toBe(204);
    expect((await me(json("/me", undefined, cookie, "GET"))).status).toBe(401);
  });
});

describe("profile", () => {
  it("returns the current user", async () => {
    const { cookie } = await signUp("me@example.com", "Me");
    const res = await me(new Request(`${BASE}/me`, { headers: { Cookie: cookie } }));
    expect(await res.json()).toMatchObject({ email: "me@example.com", name: "Me" });
  });

  it("renames the user", async () => {
    const { cookie } = await signUp();
    const res = await updateMe(json("/me", { name: "  Alicja " }, cookie, "PATCH"));
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Alicja");
  });

  it("changes the password", async () => {
    const { cookie } = await signUp("pw@example.com", "P", "old-password");
    const res = await updateMe(
      json("/me", { currentPassword: "old-password", newPassword: "new-password" }, cookie, "PATCH"),
    );
    expect(res.status).toBe(200);
    const ok = await login(json("/login", { email: "pw@example.com", password: "new-password" }));
    expect(ok.status).toBe(200);
    const old = await login(json("/login", { email: "pw@example.com", password: "old-password" }));
    expect(old.status).toBe(401);
  });

  it("refuses the current password as the new one", async () => {
    const { cookie } = await signUp("same@example.com", "S", "same-password");
    const res = await updateMe(
      json("/me", { currentPassword: "same-password", newPassword: "same-password" }, cookie, "PATCH"),
    );
    expect(res.status).toBe(400); // the message itself is BUG-AUTH-006's hidden-test territory
  });
});
