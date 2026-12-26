WITH previous AS (
  SELECT
    j.id,
    j.application_stage
  FROM jobs j
  WHERE j.id = $1
    AND j.analysis_kind = 'application'
  FOR UPDATE
),
updated AS (
  UPDATE jobs
  SET
    application_stage = $2,
    updated_at = NOW()
  WHERE id IN (
    SELECT previous.id
    FROM previous
    WHERE previous.application_stage <> $2
  )
  RETURNING id
),
inserted AS (
  INSERT INTO application_stage_events (job_id, from_stage, to_stage, changed_by_user_id)
  SELECT previous.id, previous.application_stage, $2, $3
  FROM previous
  JOIN updated ON updated.id = previous.id
  RETURNING id
)
SELECT EXISTS (SELECT 1 FROM inserted) AS changed;
