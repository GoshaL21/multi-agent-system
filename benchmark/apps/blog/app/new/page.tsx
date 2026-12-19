"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { errorMessage, sendJson } from "../../lib/client";

export default function NewPostPage() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function publish(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const tagList = tags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    const res = await sendJson("/api/posts", { title, body, tags: tagList });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    const post = await res.json();
    router.push(`/posts/${post.slug}`);
  }

  return (
    <main>
      <h1>Write a post</h1>
      <form aria-label="New post" onSubmit={publish}>
        <label htmlFor="title">Title</label>
        <input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <label htmlFor="body">Text</label>
        <textarea id="body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} />
        <label htmlFor="tags">Tags (comma-separated)</label>
        <input id="tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        <button type="submit">Publish</button>
      </form>
      {error && (
        <p role="alert" data-testid="form-error">
          {error}
        </p>
      )}
    </main>
  );
}
