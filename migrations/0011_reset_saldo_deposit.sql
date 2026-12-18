-- ============================================================================
-- MIGRATION 0011: Hilangkan seluruh saldo deposit pelanggan (reset ke 0)
-- ============================================================================

UPDATE pelanggan SET saldo_deposit = 0 WHERE saldo_deposit != 0;
