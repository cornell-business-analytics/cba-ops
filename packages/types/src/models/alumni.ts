export interface AlumnusJob {
  company: string | null;
  title: string | null;
  started_at: string | null;
  ended_at: string;
}

export interface Alumnus {
  id: string;
  user_id: string | null;
  membership_id: string | null;
  name: string;
  cornell_email: string | null;
  grad_year: string | null;
  last_role_title: string | null;
  major: string | null;
  headshot_url: string | null;
  graduated_at: string;
  personal_email: string | null;
  current_company: string | null;
  current_title: string | null;
  current_industry: string | null;
  location: string | null;
  linkedin_url: string | null;
  notes: string | null;
  responded_at: string | null;
  invite_sent_at: string | null;
  invite_error: string | null;
  work_updated_at: string | null;
  linkedin_checked_at: string | null;
  past_jobs: AlumnusJob[];
}
