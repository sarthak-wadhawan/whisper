# Whisper

A responsive messenger for direct and group chats. It supports read receipts, online status, emoji reactions, reply threads, keyboard stickers, unsend, and personal themes for each chat.

## Run on your Mac

Install **Node.js 22.9+** and **Docker Desktop** or use a PostgreSQL 17 server you already have. Open the unzipped `Whisper` folder in VS Code and run:

```zsh
docker compose up -d --wait
npm ci
npm run db:migrate
npm run dev
```

Open **http://localhost:3000**. Create an account with email and password to get started. This uses a fresh PostgreSQL database. Existing accounts and messages from the old database are separate.

**Using PostgreSQL without Docker?** Create a database called `whisper` and set `DATABASE_URL` in `.env` to its connection string. Then run the last three commands above. With Homebrew and PostgreSQL installed, `brew services start postgresql@17` starts the server.

To add someone, click **Add by email** in the empty inbox or under **People**, enter the email they use for Whisper, then click **Message** next to their saved contact. You can also search People by name or full email. Open **Profile** to edit your name, add a photo, or copy your account email. Whisper uses your Google profile photo when Google provides one at sign-in. Existing Google users can sign out and back in to load it. A photo you upload overrides the Google photo.

## Environment

The private ZIP includes `.env` with working-format local database settings, a generated session secret, and your supplied Google, GitHub, and Pusher settings. The clean `.env.example` is what belongs in Git. A checkout from GitHub can get started by copying `.env.example` to `.env` and setting `NEXTAUTH_SECRET` to the output of `openssl rand -base64 32`.

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | Local PostgreSQL or a Neon pooled PostgreSQL URL |
| `NEXTAUTH_URL` | Exact app URL |
| `NEXTAUTH_SECRET` | Unique session secret for this environment |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google login |
| `GITHUB_ID`, `GITHUB_SECRET` | Optional GitHub login |
| `PUSHER_ENABLED` | Defaults to `false` locally. Set to `true` for hosted realtime |
| `PUSHER_APP_ID`, `PUSHER_KEY`, `PUSHER_SECRET`, `PUSHER_CLUSTER` | Pusher Channels settings |

For **Google**, add `http://localhost:3000/api/auth/callback/google` to the web client's authorized redirect URIs. If Google's OAuth consent screen is in testing mode, add your Google account as a test user. For **GitHub**, use a development OAuth app with `http://localhost:3000/api/auth/callback/github` as its callback. Restart the dev server after editing `.env`. Replace shared credentials before public deployment.

Pusher is optional locally. Browser tabs on the same origin sync immediately and other open browsers refresh while visible. To use the configured Pusher app, set `PUSHER_ENABLED=true` and verify its region matches `PUSHER_CLUSTER`.

## Test

With the dev server running, open a second terminal in the same folder.

```zsh
npm test
npm run lint
npm run typecheck
```

The smoke test creates and cleans up three temporary accounts and exercises auth, chat membership, messages, replies, reactions, unsend, stickers, themes, read receipts, and pagination. For a manual check, sign in as two different users in a normal and a private browser window. Open **People**, start a chat, and reply to a message from the other window.

To test the production build, stop the dev server and run `npm run build` followed by `npm start`.

### Keyboard stickers

Open the sparkle control in the composer. Enter a single emoji using your system keyboard, or paste a small transparent PNG/WebP sticker if your browser supplies the artwork. Native Apple sticker availability depends on the device and browser. Emoji stickers work with the keyboard as standard Unicode input. Photo attachments and profile photo uploads are disabled.

## Link it to your GitHub repo

The included patch applies the refresh on top of the original GitHub history. Run these commands from the extracted **Whisper** folder. Choose a different clone directory if `whisper-github` already exists.

```zsh
WHISPER_EXPORT="$PWD"
cd ..
git clone https://github.com/sarthak-wadhawan/whisper.git whisper-github
cd whisper-github
git switch -c whisper-refresh
git apply --index "$WHISPER_EXPORT/whisper-update.patch"
cp "$WHISPER_EXPORT/.env" .env
git check-ignore .env
git commit -m "Refresh Whisper chat and migrate to PostgreSQL"
git push -u origin whisper-refresh
```

Open a pull request from `whisper-refresh` into `main` on GitHub.

## Redeploy

1. Create a Neon database and apply the schema with `DATABASE_URL='YOUR_NEON_URL' npm run db:migrate` from a local checkout. Keep a separate development database.
2. Import the GitHub repo into Vercel and set the production environment variables. Use the Neon URL and the production app URL. Generate a separate session secret.
3. Set Google and GitHub callbacks to `https://YOUR_DOMAIN/api/auth/callback/google` and `https://YOUR_DOMAIN/api/auth/callback/github`. A separate GitHub OAuth app makes it possible to keep localhost sign-in working. For production push delivery, enable Pusher and set its cluster.
4. Deploy and test login and a chat between two accounts on the intended domain.

The stack is Next.js, NextAuth, PostgreSQL, and optional Pusher Channels. Local development and the free hosted plans can be used for a personal demo within provider quotas.

Auth-page photograph by [Luca Bravo](https://unsplash.com/photos/brown-house-near-body-of-water-zAjdgNXsMeg).
