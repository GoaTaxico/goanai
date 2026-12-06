# Susegad

A guest chat app. Visitors talk to Susegad. API keys stay on the server.

## Setup

Copy `.env.example` to `.env.local` and set your Meta Model API key:

```env
MODEL_API_KEY=your_meta_model_api_key
# optional: BHARAT_MODEL=muse-spark-1.3
# optional: BHARAT_IMAGE_MODEL=muse-image-1.0
```

Get a Model API key from https://dev.meta.ai/ (Model API / Muse).  
Note: `irm https://dev.meta.ai/install.ps1 | iex` installs the **Muse Code CLI** (terminal agent), not this web app's API key.

Then run:

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Each visitor can send 50 messages per day. The count resets at midnight IST. Change it with `DAILY_MESSAGE_LIMIT`.
