-- Only set for shared payments. Single payers keep their existing representation.
ALTER TABLE receipts ADD COLUMN ownerPaid INTEGER CHECK(ownerPaid > 0 AND ownerPaid < total);
ALTER TABLE bills ADD COLUMN ownerPaid INTEGER CHECK(ownerPaid > 0 AND ownerPaid < total);
