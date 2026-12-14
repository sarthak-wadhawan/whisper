import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { getServerSession, type NextAuthOptions } from "next-auth";
import type { Adapter, AdapterAccount, AdapterUser } from "next-auth/adapters";
import CredentialsProvider from "next-auth/providers/credentials";
import GitHubProvider from "next-auth/providers/github";
import GoogleProvider from "next-auth/providers/google";
import { query } from "./db";
import { demoEmail, demoPassword, demoViewer } from "./demo-account";
import { ApiError } from "./http";
import { avatarUrlSql, updateGoogleAvatar } from "./profile";
import type { Viewer } from "./types";
import { normalizedEmail, validEmail, validName } from "./validation";

type UserRow = { id: string; email: string; name: string; email_verified: Date | null };
type AccountDetails = UserRow & { password_hash: string | null };
type HeadersLike = Record<string, string | string[] | undefined> | Headers;
const dummyHash = "$2b$12$t3tPpMXvF5dp/wy6pGTSXeIFoOb0NdbZOofZDjMS6RjBJrTP.zbTC";

function sessionUser(user: UserRow): AdapterUser {
  return { id: user.id, email: user.email, name: user.name, emailVerified: user.email_verified };
}

function header(headers: HeadersLike, name: string) {
  if (headers instanceof Headers) return headers.get(name);
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export async function rateLimit(operation: "login" | "signup", headers: HeadersLike, email: string) {
  const ip = process.env.VERCEL
    ? header(headers, "x-vercel-forwarded-for")?.split(",")[0]?.trim() || "unknown"
    : "local";
  const hash = (value: string) => operation + ":" + createHash("sha256").update(value).digest("hex");
  const keys = [hash("ip:" + ip), hash("email:" + email)].sort();
  const result = await query<{ key: string; attempts: number }>(`
    INSERT INTO auth_limits (key, attempts, expires_at)
    SELECT key, 1, now() + interval '15 minutes' FROM unnest($1::text[]) AS key
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN auth_limits.expires_at <= now() THEN 1 ELSE auth_limits.attempts + 1 END,
      expires_at = CASE WHEN auth_limits.expires_at <= now() THEN EXCLUDED.expires_at ELSE auth_limits.expires_at END
    RETURNING key, attempts
  `, [keys]);
  if (result.rows.some(row => row.attempts > (row.key === hash("ip:" + ip) ? 35 : 8))) {
    throw new ApiError(429, "Too many attempts. Try again in 15 minutes.");
  }
  if (Math.random() < 0.02) {
    await query("DELETE FROM auth_limits WHERE expires_at < now() - interval '15 minutes'");
  }
}

export async function register(body: Record<string, unknown>, headers: Headers) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id === demoViewer.id) throw new ApiError(403, "Sign out of the demo before creating an account.");
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = normalizedEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  if (!validName(name) || !validEmail(email) || password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new ApiError(400, "Enter a name, a valid email, and a password of at least 8 characters and at most 72 bytes.");
  }
  if (email === demoEmail) throw new ApiError(400, "Use the demo card to sign in with this address.");
  await rateLimit("signup", headers, email);
  const passwordHash = await bcrypt.hash(password, 12);
  await query(
    "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING",
    [name, email, passwordHash],
  );
}

const adapter: Adapter = {
  async createUser(user: Omit<AdapterUser, "id">) {
    const email = normalizedEmail(user.email);
    if (!validEmail(email) || email === demoEmail) throw new Error("This OAuth account has no usable email.");
    const proposedName = user.name?.trim().slice(0, 60) || "";
    const name = validName(proposedName) ? proposedName : email.split("@")[0].slice(0, 60);
    const result = await query<UserRow>(
      "INSERT INTO users (email, name, email_verified) VALUES ($1, $2, $3) RETURNING id, email, name, email_verified",
      [email, name, user.emailVerified],
    );
    return sessionUser(result.rows[0]);
  },
  async getUser(id) {
    if (id === demoViewer.id) return null;
    const result = await query<UserRow>("SELECT id, email, name, email_verified FROM users WHERE id = $1", [id]);
    return result.rows[0] ? sessionUser(result.rows[0]) : null;
  },
  async getUserByEmail(email) {
    const result = await query<UserRow>("SELECT id, email, name, email_verified FROM users WHERE email = $1", [normalizedEmail(email)]);
    return result.rows[0] ? sessionUser(result.rows[0]) : null;
  },
  async getUserByAccount({ provider, providerAccountId }) {
    const result = await query<UserRow>(`
      SELECT u.id, u.email, u.name, u.email_verified
      FROM users u JOIN accounts a ON a.user_id = u.id
      WHERE a.provider = $1 AND a.provider_account_id = $2
    `, [provider, providerAccountId]);
    return result.rows[0] ? sessionUser(result.rows[0]) : null;
  },
  async updateUser(user) {
    const result = await query<UserRow>(`
      UPDATE users SET name = COALESCE($2, name), email = COALESCE($3, email),
        email_verified = COALESCE($4, email_verified)
      WHERE id = $1 RETURNING id, email, name, email_verified
    `, [user.id, user.name?.trim().slice(0, 60) || null, user.email ? normalizedEmail(user.email) : null, user.emailVerified]);
    return sessionUser(result.rows[0]);
  },
  async linkAccount(account: AdapterAccount) {
    await query("INSERT INTO accounts (user_id, provider, provider_account_id) VALUES ($1, $2, $3)",
      [account.userId, account.provider, account.providerAccountId]);
  },
};

export const oauthEnabled = {
  google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  github: Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET),
};

export const authOptions: NextAuthOptions = {
  adapter,
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: "/", error: "/" },
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  providers: [
    CredentialsProvider({
      credentials: { email: { type: "email" }, password: { type: "password" } },
      async authorize(credentials, request) {
        const email = normalizedEmail(credentials?.email);
        const password = typeof credentials?.password === "string" ? credentials.password : "";
        if (!validEmail(email) || !password || Buffer.byteLength(password) > 72) return null;
        if (email === demoEmail) {
          return password === demoPassword ? { id: demoViewer.id, email, name: demoViewer.name } : null;
        }
        try {
          await rateLimit("login", request.headers || {}, email);
        } catch (error) {
          if (error instanceof ApiError) throw new Error("TooManyAttempts");
          throw error;
        }
        const result = await query<AccountDetails>(
          "SELECT id, email, name, email_verified, password_hash FROM users WHERE email = $1", [email],
        );
        const user = result.rows[0];
        const matches = await bcrypt.compare(password, user?.password_hash || dummyHash);
        return matches && user?.password_hash ? sessionUser(user) : null;
      },
    }),
    ...(oauthEnabled.google ? [GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    })] : []),
    ...(oauthEnabled.github ? [GitHubProvider({
      clientId: process.env.GITHUB_ID!,
      clientSecret: process.env.GITHUB_SECRET!,
    })] : []),
  ],
  callbacks: {
    signIn({ account, profile }) {
      if (account?.provider !== "google") return true;
      return (profile as { email_verified?: boolean } | undefined)?.email_verified === true;
    },
    async jwt({ token, user, account, profile }) {
      if (user?.id && account?.provider === "google") {
        await updateGoogleAvatar(user.id, (profile as { picture?: unknown } | undefined)?.picture);
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.sub) session.user.id = token.sub;
      if (session.user) delete session.user.image;
      return session;
    },
  },
};

declare module "next-auth" {
  interface Session {
    user: { id: string; email?: string | null; name?: string | null; image?: string | null };
  }
}

export async function currentViewer(): Promise<Viewer | null> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id === demoViewer.id) return null;
  const result = await query<Viewer>(
    `SELECT id, name, email, COALESCE(last_active_at > now() - interval '100 seconds', false) AS online,
      ${avatarUrlSql("u")} AS "avatarUrl", google_avatar_url AS "googleAvatarUrl",
      avatar_png IS NOT NULL AS "hasCustomAvatar"
      FROM users u WHERE id = $1`,
    [session.user.id],
  );
  return result.rows[0] || null;
}
