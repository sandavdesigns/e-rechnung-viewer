# E-Rechnung Viewer

- Browser-only static application in `public/`; production has no JavaScript dependencies.
- `parser.js` returns raw XML strings. Never recompute, round, or infer missing invoice amounts.
- `app.js` renders untrusted XML only with DOM textContent/text nodes. Do not use innerHTML, remote fonts, analytics or invoice uploads.
- Keep UBL and CII selectors namespace-aware and scoped to the intended direct parent.
- Keep invoice print layout on white paper regardless of interface theme. Test long invoices and hostile text when changing rendering.
- Run `npm ci && npm test`. Container workflow builds amd64 and arm64; smoke-test the read-only container before publishing.
- `compose.yaml` builds locally; `portainer-stack.yml` pulls the GHCR image. Keep the two runtime security configurations aligned.
- `graphify-out/` is local generated metadata and must not be published.
