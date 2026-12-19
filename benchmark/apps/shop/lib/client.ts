// Browser helpers shared by the pages.
export async function errorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return typeof data.error === "string" ? data.error : "Something went wrong";
  } catch {
    return "Something went wrong";
  }
}

export function sendJson(url: string, data: unknown, method = "POST"): Promise<Response> {
  return fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
}
