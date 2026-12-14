alter table pending_deletions drop column attempts, drop column last_tried_at;
drop index workspaces_webhook_previous;
alter table workspaces drop column webhook_key_previous, drop column webhook_previous_expires_at, drop column webhook_rotated_at;
