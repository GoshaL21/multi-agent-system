import Link from "next/link";
import { notFound } from "next/navigation";
import { findPost, listComments } from "../../../lib/posts";
import Comments from "./comments";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export default async function PostPage({ params }: Props) {
  const { slug } = await params;
  const post = findPost(slug);
  if (!post) {
    notFound();
  }
  return (
    <main>
      <article>
        <h1>{post.title}</h1>
        <p data-testid="tags">
          {post.tags.map((tag) => (
            <Link key={tag} href={`/?tag=${encodeURIComponent(tag)}`}>
              #{tag}{" "}
            </Link>
          ))}
        </p>
        {post.body.split(/\n{2,}/).map((paragraph, i) => (
          <p key={i}>{paragraph}</p>
        ))}
      </article>
      <Comments slug={post.slug} initial={listComments(post.slug)} />
    </main>
  );
}
