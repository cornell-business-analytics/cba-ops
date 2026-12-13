export interface Alumnus {
  id: string;
  user_id: string | null;
  membership_id: string | null;
  name: string;
  cornell_email: string;
  grad_year: string | null;
  last_role_title: string | null;
  major: string | null;
  headshot_url: string | null;
  graduated_at: string;
  personal_email: string | null;
  current_company: string | null;
  current_title: string | null;
  location: string | null;
  linkedin_url: string | null;
  notes: string | null;
  responded_at: string | null;
  invite_sent_at: string | null;
  invite_error: string | null;
}
