import { jsonError, notFound, readJsonObject } from "../../../../../lib/http";
import { addComment, findPost } from "../../../../../lib/posts";
import { validateComment } from "../../../../../lib/validate";

type Context = { params: Promise<{ slug: string }> };

export async function POST(req: Request, { params }: Context) {
  const { slug } = await params;
  const post = findPost(slug);
  if (!post) {
    return notFound();
  }
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validateComment(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  return Response.json(addComment(post.slug, result.value), { status: 201 });
}
