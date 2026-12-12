export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      /* Standalone page (no app CSS): the values mirror the tokens in src/styles.css. */
      :root { color-scheme: light dark; --bg: #f4f5f6; --surface: #ffffff; --text: #121518; --muted: #555d66; --line: #c9ced4; --accent: #161616; --on-accent: #d8ff3e; }
      @media (prefers-color-scheme: dark) { :root { --bg: #0c0e10; --surface: #171a1d; --text: #eef1f3; --muted: #9ba4ad; --line: #3a4047; --accent: #d8ff3e; --on-accent: #0c0c0c; } }
      body { font: 16px/1.5 "DM Sans", system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 1.5rem; }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: var(--muted); margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.5rem; justify-content: center; flex-wrap: wrap; }
      a, button { min-height: 44px; padding: 0.625rem 1.25rem; border-radius: 999px; font: inherit; font-weight: 600; cursor: pointer; text-decoration: none; border: 1px solid transparent; }
      .primary { background: var(--accent); color: var(--on-accent); }
      .secondary { background: var(--surface); color: var(--text); border-color: var(--line); }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>This page didn't load</h1>
      <p>Something went wrong on our end. You can try refreshing or head back home.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </div>
  </body>
</html>`;
}
