export type UserRole = "member" | "pm" | "director" | "recruitment" | "eboard";

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  is_active: boolean;
  role_title?: string | null;
  /** The user's active membership, for linking to their own profile. */
  membership_id?: string | null;
}

export interface UserSession {
  id: string;
  user_id: string;
  is_revoked: boolean;
}

export interface AllowedEmail {
  id: string;
  email: string;
  added_by_id: string | null;
  created_at: string;
}
