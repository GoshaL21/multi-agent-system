"use client";

import { type FormEvent, useEffect, useState } from "react";

type Todo = { id: string; title: string; done: boolean };

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return typeof data.error === "string" ? data.error : "Something went wrong";
  } catch {
    return "Something went wrong";
  }
}

export default function Home() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/todos")
      .then((res) => res.json())
      .then(setTodos)
      .catch(() => setError("Could not load todos"));
  }, []);

  async function addTodo(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const res = await fetch("/api/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    const todo: Todo = await res.json();
    setTodos((prev) => [...prev, todo]);
    setTitle("");
  }

  async function toggleTodo(todo: Todo) {
    setError(null);
    const res = await fetch(`/api/todos/${todo.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ done: !todo.done }),
    });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    const updated: Todo = await res.json();
    setTodos((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
  }

  async function removeTodo(todo: Todo) {
    setError(null);
    const res = await fetch(`/api/todos/${todo.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await errorMessage(res));
      return;
    }
    setTodos((prev) => prev.filter((t) => t.id !== todo.id));
  }

  return (
    <main>
      <h1>Todos</h1>
      <form aria-label="Add todo" onSubmit={addTodo}>
        <label htmlFor="title">Title</label>
        <input id="title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button type="submit">Add</button>
      </form>
      {error && (
        <p role="alert" data-testid="form-error">
          {error}
        </p>
      )}
      <ul aria-label="Todo list">
        {todos.map((todo) => (
          <li key={todo.id}>
            <label>
              <input type="checkbox" checked={todo.done} onChange={() => toggleTodo(todo)} />
              <span>{todo.title}</span>
            </label>
            <button type="button" aria-label={`Delete ${todo.title}`} onClick={() => removeTodo(todo)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
