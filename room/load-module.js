// The module map remembers failed loads for the lifetime of the page.
// Only change a URL after a failed request, including for nested imports.
const attempts = new Map();
export async function loadModule(path) {
  const attempt = attempts.get(path) || 0;
  const url = new URL(path, import.meta.url);
  if (attempt) url.searchParams.set('retry', attempt);
  try {
    return await import(url.href);
  } catch (error) {
    attempts.set(path, attempt + 1);
    throw error;
  }
}
