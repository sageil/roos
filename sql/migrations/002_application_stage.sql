ALTER TABLE IF EXISTS jobs
  ADD COLUMN IF NOT EXISTS application_stage TEXT NOT NULL DEFAULT 'received';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'jobs_application_stage_check'
  ) THEN
    ALTER TABLE jobs
      ADD CONSTRAINT jobs_application_stage_check
      CHECK (application_stage IN ('received', 'shortlisted', 'interviewed', 'offered', 'rejected'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS application_stage_events (
  id BIGSERIAL PRIMARY KEY,
  job_id BIGINT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  from_stage TEXT NOT NULL CHECK (from_stage IN ('received', 'shortlisted', 'interviewed', 'offered', 'rejected')),
  to_stage TEXT NOT NULL CHECK (to_stage IN ('received', 'shortlisted', 'interviewed', 'offered', 'rejected')),
  changed_by_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS application_stage_events_job_created_at_id_idx
  ON application_stage_events(job_id, created_at DESC, id DESC);
