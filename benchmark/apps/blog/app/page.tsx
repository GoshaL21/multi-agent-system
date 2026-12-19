import Link from "next/link";
import { listPosts } from "../lib/posts";
import { parsePage } from "../lib/validate";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ page?: string; tag?: string; q?: string }> };

function href(page: number, tag?: string, q?: string): string {
  const params = new URLSearchParams({ page: String(page) });
  if (tag) params.set("tag", tag);
  if (q) params.set("q", q);
  return `/?${params}`;
}

export default async function Home({ searchParams }: Props) {
  const { page: pageParam, tag, q } = await searchParams;
  const page = parsePage(pageParam ?? null);
  if (page === null) {
    return (
      <main>
        <h1>Posts</h1>
        <p role="alert" data-testid="page-error">
          The page number must be a whole number from 1.
        </p>
      </main>
    );
  }
  const result = listPosts(page, tag, q);
  return (
    <main>
      <h1>Posts{tag ? ` tagged ${tag}` : ""}</h1>
      <form aria-label="Search">
        <label htmlFor="q">Search</label>
        <input id="q" name="q" defaultValue={q ?? ""} />
        {tag && <input type="hidden" name="tag" value={tag} />}
        <button type="submit">Search</button>
      </form>
      {result.posts.length === 0 ? (
        <p data-testid="empty">No posts.</p>
      ) : (
        <ul aria-label="Posts">
          {result.posts.map((post) => (
            <li key={post.slug}>
              <Link href={`/posts/${post.slug}`}>{post.title}</Link>
              {post.tags.length > 0 && <span> [{post.tags.join(", ")}]</span>}
            </li>
          ))}
        </ul>
      )}
      <p data-testid="pager">
        Page {result.page} of {result.pages}
        {result.page > 1 && (
          <>
            {" "}
            <Link href={href(result.page - 1, tag, q)}>Newer</Link>
          </>
        )}
        {result.page < result.pages && (
          <>
            {" "}
            <Link href={href(result.page + 1, tag, q)}>Older</Link>
          </>
        )}
      </p>
    </main>
  );
}
