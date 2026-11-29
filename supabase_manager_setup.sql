-- SUPER MART manager access migration (additive; review before running)
-- Existing admin/customer policies are retained. Run in Supabase SQL Editor.

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS invited_by uuid,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS profiles_role_department_idx ON public.profiles(role, department);

CREATE OR REPLACE FUNCTION public.is_department_manager(p_department text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role = 'manager'
      AND p.department = p_department AND p.is_active = true
  );
$$;
CREATE OR REPLACE FUNCTION public.is_active_manager()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.role = 'manager' AND p.is_active = true
  );
$$;
REVOKE ALL ON FUNCTION public.is_department_manager(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_department_manager(text) TO authenticated;
REVOKE ALL ON FUNCTION public.is_active_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_active_manager() TO authenticated;

-- Make policy creation repeatable.
DROP POLICY IF EXISTS "manager product select" ON public.products;
DROP POLICY IF EXISTS "manager product insert" ON public.products;
DROP POLICY IF EXISTS "manager product update" ON public.products;
DROP POLICY IF EXISTS "manager product delete" ON public.products;
DROP POLICY IF EXISTS "manager orders read" ON public.orders;
DROP POLICY IF EXISTS "manager order items read" ON public.order_items;
DROP POLICY IF EXISTS "order manager update" ON public.orders;
DROP POLICY IF EXISTS "delivery manager update" ON public.orders;
DROP POLICY IF EXISTS "support manager ticket read" ON public.support_tickets;
DROP POLICY IF EXISTS "support manager ticket update" ON public.support_tickets;
DROP POLICY IF EXISTS "support manager message read" ON public.support_messages;
DROP POLICY IF EXISTS "support manager message insert" ON public.support_messages;
DROP POLICY IF EXISTS "marketing manager coupon read" ON public.coupons;
DROP POLICY IF EXISTS "marketing manager coupon insert" ON public.coupons;
DROP POLICY IF EXISTS "marketing manager coupon update" ON public.coupons;
DROP POLICY IF EXISTS "marketing manager coupon delete" ON public.coupons;

-- PRODUCTS: Product Managers can manage catalog; public/admin policies remain.
CREATE POLICY "manager product select" ON public.products FOR SELECT TO authenticated
  USING (public.is_department_manager('product'));
CREATE POLICY "manager product insert" ON public.products FOR INSERT TO authenticated
  WITH CHECK (public.is_department_manager('product'));
CREATE POLICY "manager product update" ON public.products FOR UPDATE TO authenticated
  USING (public.is_department_manager('product')) WITH CHECK (public.is_department_manager('product'));
CREATE POLICY "manager product delete" ON public.products FOR DELETE TO authenticated
  USING (public.is_department_manager('product'));

-- ORDER / DELIVERY / PAYMENT / FINANCE managers get limited order visibility.
CREATE POLICY "manager orders read" ON public.orders FOR SELECT TO authenticated
  USING (public.is_department_manager('order') OR public.is_department_manager('delivery')
      OR public.is_department_manager('payment') OR public.is_department_manager('finance'));
CREATE POLICY "manager order items read" ON public.order_items FOR SELECT TO authenticated
  USING (public.is_department_manager('order') OR public.is_department_manager('delivery')
      OR public.is_department_manager('payment') OR public.is_department_manager('finance'));
CREATE POLICY "order manager update" ON public.orders FOR UPDATE TO authenticated
  USING (public.is_department_manager('order'))
  WITH CHECK (public.is_department_manager('order'));
CREATE POLICY "delivery manager update" ON public.orders FOR UPDATE TO authenticated
  USING (public.is_department_manager('delivery'))
  WITH CHECK (public.is_department_manager('delivery'));

-- Support Managers can read/respond to tickets. Restrict inserted messages to self.
CREATE POLICY "support manager ticket read" ON public.support_tickets FOR SELECT TO authenticated
  USING (public.is_department_manager('support'));
CREATE POLICY "support manager ticket update" ON public.support_tickets FOR UPDATE TO authenticated
  USING (public.is_department_manager('support')) WITH CHECK (public.is_department_manager('support'));
CREATE POLICY "support manager message read" ON public.support_messages FOR SELECT TO authenticated
  USING (public.is_department_manager('support'));
CREATE POLICY "support manager message insert" ON public.support_messages FOR INSERT TO authenticated
  WITH CHECK (public.is_department_manager('support') AND user_id = (SELECT auth.uid()) AND sender_role = 'manager');

-- Marketing Manager can manage coupons; existing customer active-coupon SELECT remains.
CREATE POLICY "marketing manager coupon read" ON public.coupons FOR SELECT TO authenticated
  USING (public.is_department_manager('marketing'));
CREATE POLICY "marketing manager coupon insert" ON public.coupons FOR INSERT TO authenticated
  WITH CHECK (public.is_department_manager('marketing'));
CREATE POLICY "marketing manager coupon update" ON public.coupons FOR UPDATE TO authenticated
  USING (public.is_department_manager('marketing')) WITH CHECK (public.is_department_manager('marketing'));
CREATE POLICY "marketing manager coupon delete" ON public.coupons FOR DELETE TO authenticated
  USING (public.is_department_manager('marketing'));

-- NOTE: No sellers, payments/transactions, settlements, banners, returns, or expenses
-- tables were present in the supplied schema. Those department workflows are not
-- enabled by this migration. Payment/Finance managers are read-only on orders/items.
