# Whisper

A full-stack messaging application that allows users to chat with their friends 1:1 or in groups. Built with TypeScript, React, Next.js, PostgreSQL, NextAuth, and Pusher. [Live Link](https://whisper-orcin-sigma.vercel.app/)

<img src="whisper_screenshots/whisper.png" alt="whisper-logo" width="300">

### Functionality

Whisper allows a user to -

- Sign up and sign in using email and password, Google, or GitHub (when configured).
- Edit their name and profile picture.
- Search for users and add contacts by email.
- Message other users in 1:1 and group chats.
- Exchange text messages, emojis, and keyboard stickers.
- Reply to individual messages and view reply threads.
- React to messages using emojis.
- Unsend their own messages.
- View unread messages, read receipts, timestamps, and online status.
- Customize the theme of each conversation independently.
- Access conversations across desktop and mobile devices.
- Stay signed in across visits using NextAuth sessions.

### Demo

[Try Whisper](https://whisper-orcin-sigma.vercel.app/) using the public demo account on the sign-in page, or create your own account.

#### Sign In and Sign Up

<img src="whisper_screenshots/01-Sign-in-and-sign-up.gif" alt="Whisper sign-in and registration demo" width="800">

#### Mobile Sign In and Messaging

<img src="whisper_screenshots/10-Mobile-sign-in-and-messaging.gif" alt="Whisper mobile demo" width="300">

### Architecture

```mermaid
flowchart TD
    A[Browser - React and TypeScript] --> B[Next.js application]
    B --> C[Next.js API routes]
    C --> D[NextAuth authentication]
    C --> E[PostgreSQL via node-postgres]
    D --> E
    D -. Optional OAuth .-> F[Google / GitHub]
    C -. Optional events .-> G[Pusher Channels]
    G -. Realtime updates .-> A
    A -. API polling fallback .-> C
```

Whisper uses Next.js for the frontend and backend, NextAuth for authentication, and PostgreSQL to store users, contacts, conversations, messages, reactions, stickers, and conversation preferences. Pusher is optional; without it, browser-tab synchronization and API polling keep conversations updated.

### Technologies Used

- TypeScript
- React 19
- Next.js 16
- PostgreSQL 17
- node-postgres (`pg`)
- NextAuth.js
- Pusher Channels (optional)
- Docker Compose
- Neon and Vercel (hosted deployment)

### How to Run Locally

**Prerequisites:** Node.js 22.9+ and Docker Desktop, or an existing PostgreSQL server.

**Step 1 - Clone the repository:**

```bash
git clone https://github.com/sarthak-wadhawan/whisper.git
cd whisper
```

**Step 2 - Create the environment file:**

```bash
cp .env.example .env
openssl rand -base64 32
```

Copy the generated secret into `NEXTAUTH_SECRET` in `.env`.

```dotenv
# PostgreSQL
DATABASE_URL=postgresql://whisper:whisper_dev@localhost:5432/whisper

# NextAuth
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=

# Google OAuth (optional)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# GitHub OAuth (optional)
GITHUB_ID=
GITHUB_SECRET=

# Pusher Channels (optional)
PUSHER_ENABLED=false
PUSHER_APP_ID=
PUSHER_KEY=
PUSHER_SECRET=
PUSHER_CLUSTER=us2
```

Email/password authentication and messaging work without OAuth or Pusher credentials. Never commit `.env`.

**Step 3 - Start PostgreSQL and install dependencies:**

```bash
docker compose up -d --wait
npm ci
```

If using an existing PostgreSQL server instead of Docker, create a development database and update `DATABASE_URL` accordingly.

**Step 4 - Apply database migrations:**

```bash
npm run db:migrate
```

**Step 5 - Run the application:**

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

#### Optional OAuth Setup

Register OAuth applications with Google and/or GitHub and configure the corresponding credentials in `.env`.

- Google callback: `http://localhost:3000/api/auth/callback/google`
- GitHub callback: `http://localhost:3000/api/auth/callback/github`

Restart the application after modifying `.env`. If Google OAuth is in testing mode, add your Google account as a test user.

### Deployment

1. Create a PostgreSQL database on [Neon](https://neon.com/).
2. Apply the database migrations to the Neon database:

   ```bash
   DATABASE_URL='YOUR_NEON_DATABASE_URL' npm run db:migrate
   ```

3. Import the repository into [Vercel](https://vercel.com/).
4. Configure `DATABASE_URL` (Neon pooled connection string), `NEXTAUTH_URL` (production domain), and `NEXTAUTH_SECRET` (a newly generated secret) in the production environment.
5. Keep `PUSHER_ENABLED=false` for polling-based messaging, or configure Pusher credentials and enable it for hosted realtime updates.
6. If using OAuth, register the production callback URLs with Google and GitHub.
7. Deploy and test messaging between two accounts.

### Testing

With the local server running, open another terminal and execute:

```bash
npm test
npm run lint
npm run typecheck
```

To check the production build:

```bash
npm run build
```

Auth-page photograph by [Luca Bravo](https://unsplash.com/photos/brown-house-near-body-of-water-zAjdgNXsMeg).
