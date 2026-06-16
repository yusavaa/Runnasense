# Runasense

Runasense adalah aplikasi full-stack untuk membantu runner memahami aktivitas lari, membaca pola effort, dan membuat rencana latihan adaptif. Sistem ini menggabungkan data profil, histori aktivitas Strava/manual, analisis aktivitas, weekly review, dan rekomendasi training plan berbasis LLM.

## Fitur Utama

- Login dan koneksi akun Strava.
- Import aktivitas Strava beserta split, stream, heart rate, cadence, elevation, dan polyline.
- Input aktivitas manual.
- Dashboard ringkasan aktivitas dan statistik runner.
- Detail aktivitas dengan peta, pace, heart rate, cadence, elevasi, zona HR, timeline event, dan AI insight.
- Deteksi struktur lari steady vs unsteady run untuk membedakan pace per kilometer dan segmentasi work/rest.
- Generate training plan adaptif berdasarkan profil dan histori aktivitas.
- Generate sesi mingguan, structured workout block, attach aktivitas aktual ke sesi, update status, dan actual notes.
- Weekly review untuk mengevaluasi completion, volume, pace, risk level, dan rekomendasi adaptasi minggu berikutnya.

## Tech Stack

### Backend

- FastAPI
- SQLAlchemy
- Alembic
- PostgreSQL
- Pydantic
- Requests
- Tiktoken
- OpenAI-compatible Chat Completions API
- Strava API

### Frontend

- Next.js 16
- React 19
- TypeScript
- Tailwind CSS
- Leaflet / React Leaflet

## Struktur Proyek

```text
Runasense/
|-- Backend/
|   |-- alembic/              # Database migrations
|   |-- app/
|   |   |-- core/             # Konfigurasi env
|   |   |-- db/               # SQLAlchemy engine/session/base
|   |   |-- models/           # ORM models
|   |   |-- routers/          # FastAPI routes
|   |   |-- schemas/          # Pydantic request/response schemas
|   |   `-- services/         # Business logic, Strava, LLM, training plan
|   |-- alembic.ini
|   `-- requirements.txt
|-- Frontend/
|   |-- app/                  # Next.js App Router pages
|   |-- components/           # Shared UI components
|   |-- lib/                  # API, auth, and presentation helpers
|   `-- package.json
`-- Documents/                # Dokumentasi internal sistem
```

## Prasyarat

- Python 3.12 atau kompatibel
- Node.js dan npm
- PostgreSQL
- Akun Strava API
- API key untuk provider LLM yang kompatibel dengan OpenAI Chat Completions

## Setup Backend

Masuk ke folder backend:

```bash
cd Backend
```

Buat dan aktifkan virtual environment:

```bash
python -m venv .venv
.\.venv\Scripts\activate
```

Install dependency:

```bash
pip install -r requirements.txt
```

Buat file `Backend/.env`:

```env
DATABASE_URL=postgresql://postgres:password@localhost:5432/runasense

STRAVA_CLIENT_ID=your_strava_client_id
STRAVA_CLIENT_SECRET=your_strava_client_secret
STRAVA_REDIRECT_URI=http://127.0.0.1:8000/auth/callback
FRONTEND_APP_URL=http://localhost:3000
BACKEND_CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000

LLM_API_KEY=your_llm_api_key
LLM_BASE_URL=https://api.openai.com/v1
LLM_CONNECT_TIMEOUT_SECONDS=10
LLM_READ_TIMEOUT_SECONDS=90
LLM_MAX_RETRIES=1
LLM_RETRY_BACKOFF_SECONDS=1.5
```

Jalankan migrasi database:

```bash
alembic upgrade head
```

Jalankan backend:

```bash
uvicorn app.main:app --reload
```

Backend akan berjalan di `http://127.0.0.1:8000`.

## Setup Frontend

Masuk ke folder frontend:

```bash
cd Frontend
```

Install dependency:

```bash
npm install
```

Buat file `Frontend/.env.local`:

```env
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

Jalankan frontend:

```bash
npm run dev
```

Frontend akan berjalan di `http://localhost:3000`.

## Endpoint Utama

- `GET /auth/login` - mulai flow OAuth Strava.
- `GET /auth/callback` - callback OAuth Strava.
- `GET /users/{user_id}` - detail user dan profile.
- `PUT /users/{user_id}/profile` - upsert profil runner.
- `GET /activities` - daftar aktivitas user.
- `POST /activities/import-strava` - import aktivitas dari Strava.
- `POST /activities/manual` - buat aktivitas manual.
- `GET /activities/{activity_id}` - detail aktivitas.
- `GET /activities/{activity_id}/analysis-context` - context analisis aktivitas.
- `POST /activities/{activity_id}/analyze` - analisis aktivitas via LLM.
- `POST /training-plans/generate` - generate training plan.
- `GET /training-plans/active` - ambil active training plan.
- `POST /training-plans/{plan_id}/weeks/{week_number}/generate-sessions` - generate sesi mingguan.
- `PATCH /training-plans/sessions/{session_id}` - update status/actual notes sesi.
- `POST /training-plans/sessions/{session_id}/attach-activity/{activity_id}` - link aktivitas aktual ke sesi.
- `POST /training-plans/weeks/{week_id}/review` - generate weekly review.

## Validasi Lokal

Frontend:

```bash
cd Frontend
npm run lint
npm run build
```

Backend syntax check:

```bash
cd Backend
python -m compileall app
```

## Catatan Pengembangan

- Jangan commit file `.env`, `.venv`, `.next`, `node_modules`, atau artifact TypeScript build.
- `Documents/` berisi dokumentasi internal dan saat ini di-ignore dari Git.
- Flow login bergantung pada konfigurasi callback Strava yang harus cocok dengan `STRAVA_REDIRECT_URI`.
- LLM provider harus mendukung endpoint `/chat/completions` dan `response_format: {"type": "json_object"}`.
