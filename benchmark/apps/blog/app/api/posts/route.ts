import { jsonError, readJsonObject } from "../../../lib/http";
import { createPost, listPosts } from "../../../lib/posts";
import { parsePage, validatePost } from "../../../lib/validate";

export const dynamic = "force-dynamic";

// GET /api/posts?page=2&tag=nextjs&q=search
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const page = parsePage(params.get("page"));
  if (page === null) {
    return jsonError("page must be a whole number from 1", 400);
  }
  const result = listPosts(page, params.get("tag") ?? undefined, params.get("q") ?? undefined);
  if (page > result.pages) {
    return jsonError(`Page ${page} does not exist`, 404);
  }
  return Response.json(result);
}

export async function POST(req: Request) {
  const body = await readJsonObject(req);
  if (!body) {
    return jsonError("Request body must be a JSON object", 400);
  }
  const result = validatePost(body);
  if (!result.ok) {
    return jsonError(result.error, 400);
  }
  const post = createPost(result.value);
  if (!post) {
    return jsonError("A post with this title already exists", 409);
  }
  return Response.json(post, { status: 201 });
}
