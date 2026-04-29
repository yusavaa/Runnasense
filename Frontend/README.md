# Runasense Frontend

Next.js frontend for the Runasense backend.

## Stack

- Next.js 15
- React 19
- TypeScript
- App Router

## Getting Started

1. Install dependencies:

```bash
npm install
```

2. Create `Frontend/.env.local`:

```bash
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
```

3. Start the development server:

```bash
npm run dev
```

4. Open `http://localhost:3000`.

## Notes

- The backend currently lives in `../Backend`.
- `lib/api.ts` contains the shared API base URL and fetch helper for future integration.
- The current UI is a starting point for the product website plus a lightweight dashboard shell.

