const emojiPattern = /^(?:\p{Regional_Indicator}{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:[\uFE0E\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}])*(?:\u200D\p{Extended_Pictographic}(?:[\uFE0E\uFE0F\p{Emoji_Modifier}\u{E0020}-\u{E007F}])*)*)$/u;

export function isSingleEmoji(value: string) {
  return Array.from(value).length <= 32 && emojiPattern.test(value);
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function sequence(value: unknown): value is string {
  return typeof value === "string" && /^\d{1,19}$/.test(value) && BigInt(value) <= 9223372036854775807n;
}

export const normalizedEmail = (email: unknown) => typeof email === "string" ? email.trim().toLowerCase() : "";
export const validEmail = (email: string) => email.length <= 254 && /^[^\s\p{Cc}@]+@[^\s\p{Cc}@]+\.[^\s\p{Cc}@]+$/u.test(email);
export const validName = (name: string) => name.length > 0 && name.length <= 60 && !/\p{Cc}/u.test(name);
export const validMessage = (text: string) =>
  text.length > 0 && text.length <= 2000 && !/\p{Cc}/u.test(text.replace(/[\t\r\n]/g, ""));
