import { getSupabaseBrowserClient } from "./supabase";

export async function resolveAvatarUrl(path: string | null | undefined) {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;

  const { data, error } = await getSupabaseBrowserClient()
    .storage.from("avatars")
    .createSignedUrl(path, 60 * 60);
  if (error) throw error;
  return data.signedUrl;
}
