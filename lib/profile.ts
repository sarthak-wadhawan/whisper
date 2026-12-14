import { PNG } from "pngjs";
import { query } from "./db";
import { ApiError } from "./http";
import type { ProfileDetails } from "./types";
import { validName } from "./validation";

const maxAvatarBytes = 65536;

export function avatarUrlSql(alias: string) {
  return `CASE WHEN ${alias}.avatar_png IS NOT NULL
    THEN '/api/avatars/' || ${alias}.id || '?v=' || ${alias}.avatar_revision
    ELSE ${alias}.google_avatar_url END`;
}

export async function updateGoogleAvatar(userId: string, picture: unknown) {
  if (typeof picture !== "string" || picture.length > 2048) return;
  const url = URL.parse(picture);
  if (!url || url.protocol !== "https:" || !/^lh\d+\.googleusercontent\.com$/.test(url.hostname)
      || url.username || url.password || url.port) return;

  await query(
    "UPDATE users SET google_avatar_url = $2 WHERE id = $1 AND google_avatar_url IS DISTINCT FROM $2",
    [userId, url.href],
  );
}

function readAvatar(value: unknown): Buffer {
  const invalid = () => new ApiError(400, "Choose a valid profile photo.");
  if (typeof value !== "string" || value.length > 4 * Math.ceil(maxAvatarBytes / 3)
      || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw invalid();

  const raw = Buffer.from(value, "base64");
  if (raw.length < 33 || raw.length > maxAvatarBytes
      || raw.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a"
      || raw.readUInt32BE(8) !== 13 || raw.toString("ascii", 12, 16) !== "IHDR") throw invalid();

  const width = raw.readUInt32BE(16);
  if (width < 1 || width > 192 || raw.readUInt32BE(20) !== width) throw invalid();

  let cleaned: Buffer;
  try {
    cleaned = PNG.sync.write(PNG.sync.read(raw));
  } catch {
    throw invalid();
  }
  if (cleaned.length > maxAvatarBytes) throw new ApiError(400, "This photo is too detailed. Try a smaller image.");
  return cleaned;
}

export async function updateProfile(userId: string, body: Record<string, unknown>) {
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!validName(name)) throw new ApiError(400, "Enter a name of up to 60 characters.");

  const changePhoto = Object.hasOwn(body, "avatarPng");
  const photo = changePhoto && body.avatarPng !== null ? readAvatar(body.avatarPng) : null;
  const { rows } = await query<ProfileDetails>(`
    UPDATE users u SET name = $2,
      avatar_png = CASE WHEN $3 THEN $4::bytea ELSE u.avatar_png END,
      avatar_revision = u.avatar_revision + CASE WHEN $3 THEN 1 ELSE 0 END
    WHERE id = $1
    RETURNING name, ${avatarUrlSql("u")} AS "avatarUrl",
      google_avatar_url AS "googleAvatarUrl", avatar_png IS NOT NULL AS "hasCustomAvatar"
  `, [userId, name, changePhoto, photo]);

  if (!rows[0]) throw new ApiError(404, "Profile not found.");
  return rows[0];
}

export async function avatarFile(userId: string) {
  const result = await query<{ avatar_png: Buffer }>(
    "SELECT avatar_png FROM users WHERE id = $1 AND avatar_png IS NOT NULL", [userId],
  );
  if (!result.rows[0]) throw new ApiError(404, "Profile photo not found.");
  return result.rows[0].avatar_png;
}
