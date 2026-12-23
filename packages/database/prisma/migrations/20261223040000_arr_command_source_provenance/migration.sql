-- Old command receipts never inherit a current connection's identity.
-- Bind new receipts to the exact activation recorded at reservation.
BEGIN IMMEDIATE;
ALTER TABLE arr_command_intents ADD COLUMN source_activation_id TEXT
  CHECK (source_activation_id IS NULL OR length(source_activation_id) = 36);
COMMIT;
