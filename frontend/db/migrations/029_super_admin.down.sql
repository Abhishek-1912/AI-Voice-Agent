drop table "twoFactor";
alter table "user" drop column "twoFactorEnabled";
alter table workspaces drop column blocked_reason;
drop table platform_audit;
drop function platform_audit_is_final();
