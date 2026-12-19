"use client";

import { type FormEvent, useState } from "react";
import { errorMessage, sendJson } from "../../../lib/client";

type Comment = { id: number; author: string; body: string };

export default function Comments({ slug, initial }: { slug: string; initial: Comment[] }) {
  const [comments, setComments] = useState(initial);
  const [author, setAuthor] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function post(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const res = await sendJson(`/api/posts/${slug}/comments`, { author, body });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    const comment: Comment = await res.json();
    setComments((prev) => [...prev, comment]);
    setBody("");
  }

  return (
    <section aria-label="Comments">
      <h2>Comments ({comments.length})</h2>
      <ul aria-label="Comment list">
        {comments.map((c) => (
          <li key={c.id}>
            <strong>{c.author}</strong>: {c.body}
          </li>
        ))}
      </ul>
      <form aria-label="Add comment" onSubmit={post}>
        <label htmlFor="author">Your name</label>
        <input id="author" value={author} onChange={(e) => setAuthor(e.target.value)} />
        <label htmlFor="comment">Comment</label>
        <textarea id="comment" value={body} onChange={(e) => setBody(e.target.value)} />
        <button type="submit">Post comment</button>
      </form>
      {error && (
        <p role="alert" data-testid="comment-error">
          {error}
        </p>
      )}
    </section>
  );
}
