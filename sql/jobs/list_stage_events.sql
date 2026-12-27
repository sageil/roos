SELECT
  e.id::int,
  e.job_id::int,
  e.from_stage,
  e.to_stage,
  u.name AS changed_by_name,
  e.created_at::text
FROM application_stage_events e
LEFT JOIN users u ON u.id = e.changed_by_user_id
WHERE e.job_id = $1
ORDER BY e.created_at DESC, e.id DESC;
