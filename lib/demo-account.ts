import type { Viewer } from "./types";

export const demoEmail = "demo@whisper.example";
export const demoPassword = "whisper-demo";
export const demoViewer: Viewer = {
  id: "whisper-demo",
  email: demoEmail,
  name: "Demo User",
  online: true,
  avatarUrl: null,
  googleAvatarUrl: null,
  hasCustomAvatar: false,
};
