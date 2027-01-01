-- Role assignment/active-state epochs prevent an in-flight authentication proof
-- from becoming valid again after role or enabled state changes away and back.
BEGIN IMMEDIATE;
CREATE TABLE account_role_assignment_revisions (
 user_id TEXT PRIMARY KEY NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE ON UPDATE RESTRICT,
 revision INTEGER NOT NULL CHECK(typeof(revision)='integer' AND revision BETWEEN 1 AND 2147483647)
);
INSERT INTO account_role_assignment_revisions SELECT id,1 FROM user_accounts;
CREATE TRIGGER account_role_assignment_created AFTER INSERT ON user_accounts
BEGIN
 INSERT INTO account_role_assignment_revisions VALUES(NEW.id,1);
END;
CREATE TRIGGER account_role_assignment_changed AFTER UPDATE OF role_key,is_active ON user_accounts
WHEN OLD.role_key<>NEW.role_key OR OLD.is_active<>NEW.is_active
BEGIN
 UPDATE account_role_assignment_revisions SET revision=revision+1 WHERE user_id=NEW.id;
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'ROLE_ASSIGNMENT_MISSING') END;
END;
CREATE TRIGGER account_role_assignment_guard BEFORE UPDATE ON account_role_assignment_revisions
WHEN OLD.user_id<>NEW.user_id OR NEW.revision<>OLD.revision+1
BEGIN
 SELECT RAISE(ABORT,'ROLE_ASSIGNMENT_REVISION');
END;
COMMIT;
