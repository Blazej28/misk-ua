-- ==================== WAREHOUSE TABLES ====================

-- Create warehouses table
CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  is_default BOOLEAN DEFAULT false,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  UNIQUE(company_id, is_default) WHERE is_default = true
);

-- Create stock_movements table for tracking all inventory changes
CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  source_document_type VARCHAR(50) NOT NULL, -- 'invoice', 'purchase_order', 'manual'
  source_document_id UUID,
  movement_type VARCHAR(50) NOT NULL, -- 'in', 'out', 'correction', 'inventory'
  quantity_change DECIMAL(18, 4) NOT NULL,
  quantity_before DECIMAL(18, 4) NOT NULL,
  quantity_after DECIMAL(18, 4) NOT NULL,
  note TEXT,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Indexes for performance
CREATE INDEX idx_warehouses_company_id ON warehouses(company_id);
CREATE INDEX idx_warehouses_is_default ON warehouses(company_id, is_default);
CREATE INDEX idx_stock_movements_warehouse_id ON stock_movements(warehouse_id);
CREATE INDEX idx_stock_movements_product_id ON stock_movements(product_id);
CREATE INDEX idx_stock_movements_company_id ON stock_movements(company_id);
CREATE INDEX idx_stock_movements_source_document ON stock_movements(source_document_type, source_document_id);
CREATE INDEX idx_stock_movements_created_at ON stock_movements(created_at DESC);

-- View for current product stock levels per warehouse
CREATE OR REPLACE VIEW v_product_stock_levels AS
SELECT 
  sm.warehouse_id,
  sm.product_id,
  w.company_id,
  p.name,
  p.min_stock_quantity,
  COALESCE(SUM(sm.quantity_change), 0) as current_quantity,
  p.unit,
  (COALESCE(SUM(sm.quantity_change), 0) * p.net_price) as stock_value,
  CASE 
    WHEN COALESCE(SUM(sm.quantity_change), 0) < p.min_stock_quantity THEN 'LOW'
    ELSE 'OK'
  END as stock_status
FROM stock_movements sm
JOIN warehouses w ON sm.warehouse_id = w.id
JOIN products p ON sm.product_id = p.id
GROUP BY sm.warehouse_id, sm.product_id, w.company_id, p.id, p.name, p.min_stock_quantity, p.unit, p.net_price;

-- View for product stock movements summary
CREATE OR REPLACE VIEW v_stock_movements_summary AS
SELECT 
  company_id,
  DATE_TRUNC('day', created_at) as movement_date,
  movement_type,
  COUNT(*) as movement_count,
  SUM(ABS(quantity_change)) as total_quantity
FROM stock_movements
GROUP BY company_id, DATE_TRUNC('day', created_at), movement_type;

-- Trigger to update product stock_quantity (denormalization for performance)
CREATE OR REPLACE FUNCTION update_product_stock_quantity()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE products
  SET stock_quantity = (
    SELECT COALESCE(SUM(quantity_change), 0)
    FROM stock_movements
    WHERE product_id = NEW.product_id
      AND warehouse_id = (
        SELECT id FROM warehouses WHERE company_id = NEW.company_id AND is_default = true
      )
  )
  WHERE id = NEW.product_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_update_product_stock_quantity
AFTER INSERT ON stock_movements
FOR EACH ROW
EXECUTE FUNCTION update_product_stock_quantity();

-- Trigger for audit logging
CREATE OR REPLACE FUNCTION log_stock_movement_change()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO activity_logs (company_id, user_id, action, description, related_entity_type, related_entity_id, created_at)
  VALUES (
    NEW.company_id,
    NEW.created_by,
    'stock_movement_created',
    CONCAT('Ruch magazynowy: ', NEW.movement_type, ' - ', NEW.quantity_change, ' j.m.'),
    'stock_movement',
    NEW.id,
    NEW.created_at
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_log_stock_movement_change
AFTER INSERT ON stock_movements
FOR EACH ROW
EXECUTE FUNCTION log_stock_movement_change();

-- Row Level Security (RLS)
ALTER TABLE warehouses ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;

-- Warehouse RLS policies
CREATE POLICY warehouse_select_policy ON warehouses
FOR SELECT
USING (
  company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
    UNION
    SELECT id FROM companies WHERE id = company_id
  )
);

CREATE POLICY warehouse_insert_policy ON warehouses
FOR INSERT
WITH CHECK (
  company_id IN (SELECT company_id FROM company_users WHERE user_id = auth.uid() AND role IN ('owner', 'admin', 'accountant'))
);

-- Stock movements RLS policies
CREATE POLICY stock_movement_select_policy ON stock_movements
FOR SELECT
USING (
  company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid()
  )
);

CREATE POLICY stock_movement_insert_policy ON stock_movements
FOR INSERT
WITH CHECK (
  company_id IN (
    SELECT company_id FROM company_users WHERE user_id = auth.uid() AND role IN ('owner', 'admin', 'accountant', 'invoicer')
  )
);
