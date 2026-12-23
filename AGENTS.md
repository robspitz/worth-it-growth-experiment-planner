<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project decisions
- All experiment maths lives in `src/lib/experiment-stats.ts` as pure functions with no UI or formatting, covered by `src/test/experiment-stats.test.ts`. Why: the numbers must be testable and trustworthy on their own.
- No backend, external requests or tracking: everything computes in the browser and fonts are bundled from `src/assets/fonts`. Why: the tool is promised as free, private and no-signup.
- Form state is shared through URL query params parsed and clamped by `parseSearch` in `src/lib/planner.ts`. Why: links must reproduce a scenario safely.
- The only vivid colour is the `--signal` token, switched by `data-verdict` on the page wrapper; saved scenarios in the comparison show their own verdict colour. Why: colour always means a verdict.
- User-facing wording (verdict sentences, lever advice, assumptions, the markdown brief) is built in `src/lib/planner.ts`; saved comparison scenarios live in `src/lib/comparison.ts` and browser storage only. Why: copy and ranking stay testable without the UI.
