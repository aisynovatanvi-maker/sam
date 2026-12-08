-- SAM inspection register: associate photographs with individual inspection items.

ALTER TABLE inspection_evidence
  ADD COLUMN IF NOT EXISTS inspection_item_id BIGINT UNSIGNED NULL AFTER finding_id,
  ADD KEY idx_ie_item (inspection_item_id);

ALTER TABLE inspection_evidence
  ADD CONSTRAINT fk_ie_item
    FOREIGN KEY (inspection_item_id) REFERENCES inspection_items (id) ON DELETE CASCADE;