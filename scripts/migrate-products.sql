-- ==================== PRODUCTS & SERVICES ====================

-- Create products table
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK (type IN ('product', 'service')),
  unit TEXT NOT NULL,
  net_price DECIMAL(12, 2) NOT NULL CHECK (net_price >= 0),
  vat_rate DECIMAL(5, 2) NOT NULL CHECK (vat_rate >= 0 AND vat_rate <= 100),
  currency TEXT NOT NULL DEFAULT 'PLN',
  sku TEXT,
  ean TEXT,
  gtu_code TEXT,
  pkwiu_code TEXT,
  is_stock_tracked BOOLEAN NOT NULL DEFAULT FALSE,
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  min_stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (min_stock_quantity >= 0),
  purchase_price DECIMAL(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE
);

-- Create indexes
CREATE INDEX idx_products_company_id ON products(company_id);
CREATE INDEX idx_products_sku ON products(sku);
CREATE INDEX idx_products_ean ON products(ean);
CREATE INDEX idx_products_type ON products(type);
CREATE INDEX idx_products_active ON products(is_active);
CREATE INDEX idx_products_stock_tracked ON products(is_stock_tracked);

-- Create unique constraint for SKU per company
CREATE UNIQUE INDEX idx_products_sku_company 
  ON products(company_id, sku) 
  WHERE sku IS NOT NULL AND is_active = TRUE;

-- Enable RLS
ALTER TABLE products ENABLE ROW LEVEL SECURITY;

-- RLS Policy: Users can only see products from their companies
CREATE POLICY products_rls_company ON products
  FOR SELECT
  USING (
    company_id IN (
      SELECT company_id 
      FROM company_users 
      WHERE user_id = auth.uid()
    )
  );

-- RLS Policy: Users can insert products into their companies
CREATE POLICY products_rls_insert ON products
  FOR INSERT
  WITH CHECK (
    company_id IN (
      SELECT company_id 
      FROM company_users 
      WHERE user_id = auth.uid()
    )
  );

-- RLS Policy: Users can update their company products
CREATE POLICY products_rls_update ON products
  FOR UPDATE
  USING (
    company_id IN (
      SELECT company_id 
      FROM company_users 
      WHERE user_id = auth.uid()
    )
  );

-- RLS Policy: Users can delete only inactive products
CREATE POLICY products_rls_delete ON products
  FOR DELETE
  USING (
    company_id IN (
      SELECT company_id 
      FROM company_users 
      WHERE user_id = auth.uid()
    )
    AND is_active = FALSE
  );

-- Trigger to update updated_at
CREATE OR REPLACE FUNCTION update_products_timestamp()
  RETURNS TRIGGER AS $$
  BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
  END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER products_updated_at_trigger
  BEFORE UPDATE ON products
  FOR EACH ROW
  EXECUTE FUNCTION update_products_timestamp();

-- Trigger to log product changes
CREATE OR REPLACE FUNCTION log_product_change()
  RETURNS TRIGGER AS $$
  BEGIN
    INSERT INTO activity_logs (
      company_id,
      user_id,
      action,
      description,
      related_entity_type,
      related_entity_id
    ) VALUES (
      NEW.company_id,
      auth.uid(),
      CASE WHEN TG_OP = 'INSERT' THEN 'product_created'
           WHEN TG_OP = 'UPDATE' THEN 'product_updated'
           WHEN TG_OP = 'DELETE' THEN 'product_deleted'
      END,
      CASE WHEN TG_OP = 'INSERT' THEN 'Dodano produkt: ' || NEW.name
           WHEN TG_OP = 'UPDATE' THEN 'Zaktualizowano produkt: ' || NEW.name
           WHEN TG_OP = 'DELETE' THEN 'Usunięto produkt: ' || OLD.name
      END,
      'product',
      CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END
    );
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER products_audit_trigger
  AFTER INSERT OR UPDATE OR DELETE ON products
  FOR EACH ROW
  EXECUTE FUNCTION log_product_change();

-- View for product statistics
CREATE OR REPLACE VIEW v_product_stats AS
SELECT 
  p.company_id,
  COUNT(*) as total_products,
  COUNT(CASE WHEN p.type = 'product' THEN 1 END) as total_products_goods,
  COUNT(CASE WHEN p.type = 'service' THEN 1 END) as total_products_services,
  COUNT(CASE WHEN p.is_active = TRUE THEN 1 END) as active_products,
  COUNT(CASE WHEN p.is_active = FALSE THEN 1 END) as inactive_products,
  COUNT(CASE WHEN p.is_stock_tracked = TRUE THEN 1 END) as tracked_products,
  SUM(CASE WHEN p.is_stock_tracked = TRUE THEN p.stock_quantity ELSE 0 END) as total_stock_value
FROM products p
GROUP BY p.company_id;

-- Grant permissions
GRANT ALL ON products TO authenticated;
GRANT ALL ON v_product_stats TO authenticated;
