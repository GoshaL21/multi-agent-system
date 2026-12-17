// In-memory todo store. Kept on globalThis so that all route handlers in the
// Next.js server process share one instance (route bundles may duplicate modules).

export type Todo = {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
};

type Store = { todos: Map<string, Todo>; nextId: number };

const g = globalThis as typeof globalThis & { __todoStore?: Store };

function store(): Store {
  if (!g.__todoStore) {
    g.__todoStore = { todos: new Map(), nextId: 1 };
  }
  return g.__todoStore;
}

export function listTodos(): Todo[] {
  return [...store().todos.values()];
}

export function getTodo(id: string): Todo | undefined {
  return store().todos.get(id);
}

export function createTodo(title: string): Todo {
  const s = store();
  const todo: Todo = {
    id: String(s.nextId++),
    title,
    done: false,
    createdAt: new Date().toISOString(),
  };
  s.todos.set(todo.id, todo);
  return todo;
}

export function updateTodo(
  id: string,
  changes: { title?: string; done?: boolean },
): Todo | undefined {
  const todo = store().todos.get(id);
  if (!todo) return undefined;
  const updated = { ...todo, ...changes };
  store().todos.set(id, updated);
  return updated;
}

export function deleteTodo(id: string): boolean {
  return store().todos.delete(id);
}

export function resetStore(): void {
  g.__todoStore = { todos: new Map(), nextId: 1 };
}
