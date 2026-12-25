-- Extra e-sign audit fields. Existing signature rows stay in place.
-- Open PRs already use 0073-0075, so this file is 0076 and easy to rebase.

ALTER TABLE contract_signatures ADD COLUMN creator_id TEXT;
ALTER TABLE contract_signatures ADD COLUMN contract_filename TEXT;
ALTER TABLE contract_signatures ADD COLUMN signature_png TEXT;

UPDATE contract_signatures
SET creator_id = (SELECT creator_id FROM deals WHERE deals.id = contract_signatures.deal_id)
WHERE creator_id IS NULL;

UPDATE contract_signatures
SET contract_filename = (SELECT filename FROM contracts WHERE contracts.id = contract_signatures.contract_id)
WHERE contract_filename IS NULL;

CREATE INDEX IF NOT EXISTS contract_signatures_creator_idx ON contract_signatures (creator_id, signed_at);
