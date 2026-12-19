import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// In-memory users and sessions, kept on globalThis so that all route handlers in
// the Next.js server process share one instance.
export type User = { id: string; email: string; name: string; createdAt: string };
type StoredUser = User & { salt: string; hash: string };
type Store = { users: Map<string, StoredUser>; sessions: Map<string, string>; nextId: number };

const g = globalThis as typeof globalThis & { __authStore?: Store };

function store(): Store {
  if (!g.__authStore) {
    g.__authStore = { users: new Map(), sessions: new Map(), nextId: 1 };
  }
  return g.__authStore;
}

export function resetStore(): void {
  g.__authStore = undefined;
}

function hashPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 32).toString("hex");
}

function publicUser({ id, email, name, createdAt }: StoredUser): User {
  return { id, email, name, createdAt };
}

function byEmail(email: string): StoredUser | undefined {
  for (const user of store().users.values()) {
    if (user.email === email) {
      return user;
    }
  }
  return undefined;
}

// null if the email is taken.
export function createUser(email: string, name: string, password: string): User | null {
  if (byEmail(email)) {
    return null;
  }
  const s = store();
  const salt = randomBytes(16).toString("hex");
  const user: StoredUser = {
    id: String(s.nextId++),
    email,
    name,
    createdAt: new Date().toISOString(),
    salt,
    hash: hashPassword(password, salt),
  };
  s.users.set(user.id, user);
  return publicUser(user);
}

export function checkCredentials(email: string, password: string): User | null {
  const user = byEmail(email);
  if (!user) {
    return null;
  }
  return passwordMatches(user, password) ? publicUser(user) : null;
}

function passwordMatches(user: StoredUser, password: string): boolean {
  const actual = Buffer.from(hashPassword(password, user.salt), "hex");
  return timingSafeEqual(actual, Buffer.from(user.hash, "hex"));
}

export function verifyPassword(userId: string, password: string): boolean {
  const user = store().users.get(userId);
  return user !== undefined && passwordMatches(user, password);
}

export function updateName(userId: string, name: string): User | null {
  const user = store().users.get(userId);
  if (!user) {
    return null;
  }
  user.name = name;
  return publicUser(user);
}

export function updatePassword(userId: string, password: string): void {
  const user = store().users.get(userId);
  if (user) {
    user.salt = randomBytes(16).toString("hex");
    user.hash = hashPassword(password, user.salt);
  }
}

export function startSession(userId: string): string {
  const token = randomBytes(24).toString("hex");
  store().sessions.set(token, userId);
  return token;
}

export function endSession(token: string): void {
  store().sessions.delete(token);
}

export function sessionUser(token: string | null): User | null {
  const userId = token ? store().sessions.get(token) : undefined;
  const user = userId ? store().users.get(userId) : undefined;
  return user ? publicUser(user) : null;
}
