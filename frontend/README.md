# Dashboard frontend

React and TypeScript, built with [Vite](https://vite.dev/) and tested with
[Vitest](https://vitest.dev/). Use Node 22.18 or newer.

```bash
npm ci
npm start             # http://localhost:3000 with live reload
npm test              # watch mode, or add -- --run for a single pass
npm run lint
npm run build         # type-check and write the production files to build/
```

The development server connects to a backend on port 8000. It only accepts
connections from this computer. Use `npm start -- --host` to open it to your
network. See the [visual checks](../tests/visual/README.md) for screenshots.
