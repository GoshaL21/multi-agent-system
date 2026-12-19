import { notFound } from "../../../../lib/http";
import { findPost, listComments } from "../../../../lib/posts";

type Context = { params: Promise<{ slug: string }> };

export async function GET(_req: Request, { params }: Context) {
  const { slug } = await params;
  const post = findPost(slug);
  if (!post) {
    return notFound();
  }
  return Response.json({ ...post, comments: listComments(slug) });
}
