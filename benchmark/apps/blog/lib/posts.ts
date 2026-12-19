import { type CommentInput, PAGE_SIZE, type PostInput } from "./validate";

// In-memory posts and comments, kept on globalThis so that all route handlers and
// pages in the Next.js server process share one instance.
export type Post = PostInput & { createdAt: string; seq: number };
export type Comment = CommentInput & { id: number; createdAt: string };
type Store = { posts: Map<string, Post>; comments: Map<string, Comment[]>; seq: number };

const g = globalThis as typeof globalThis & { __blogStore?: Store };

function store(): Store {
  if (!g.__blogStore) {
    g.__blogStore = { posts: new Map(), comments: new Map(), seq: 1 };
  }
  return g.__blogStore;
}

export function resetStore(): void {
  g.__blogStore = undefined;
}

// null if a post with the same slug exists.
export function createPost(input: PostInput): Post | null {
  const s = store();
  if (s.posts.has(input.slug)) {
    return null;
  }
  const post: Post = { ...input, createdAt: new Date().toISOString(), seq: s.seq++ };
  s.posts.set(post.slug, post);
  return post;
}

// The post, or undefined if there is none (callers must check).
export function findPost(slug: string) {
  return [...store().posts.values()].filter((p) => p.slug === slug)[0];
}

export function listComments(slug: string): Comment[] {
  return store().comments.get(slug) ?? [];
}

export function addComment(slug: string, input: CommentInput): Comment {
  const s = store();
  const comment: Comment = { ...input, id: s.seq++, createdAt: new Date().toISOString() };
  s.comments.set(slug, [...(s.comments.get(slug) ?? []), comment]);
  return comment;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Search text is a regular expression if it is a valid one ("^Next"), else literal text ("c++").
function matcher(query: string): RegExp {
  try {
    return new RegExp(query, "i");
  } catch {
    return new RegExp(escapeRegExp(query), "i");
  }
}

export type PostPage = { posts: Post[]; page: number; pages: number; total: number };

// Newest first, PAGE_SIZE per page.
export function listPosts(page: number, tag?: string, query?: string): PostPage {
  let posts = [...store().posts.values()].sort((a, b) => b.seq - a.seq);
  if (tag) {
    posts = posts.filter((p) => p.tags.includes(tag.toLowerCase()));
  }
  if (query) {
    const re = matcher(query);
    posts = posts.filter((p) => re.test(p.title) || re.test(p.body));
  }
  const pages = Math.max(1, Math.ceil(posts.length / PAGE_SIZE));
  return {
    posts: posts.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    page,
    pages,
    total: posts.length,
  };
}
