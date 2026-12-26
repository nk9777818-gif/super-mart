-- SUPER MART: size/colour stock. Poori file ek baar SQL Editor mein Run karein.
begin;
alter table public.order_items add column if not exists color text;
alter table public.order_items add column if not exists variant_id bigint;
create unique index if not exists product_variants_unique on public.product_variants
  (product_id, lower(coalesce(size,'')), lower(coalesce(color,'')));

drop policy if exists "Public view variants" on public.product_variants;
create policy "Public view variants" on public.product_variants for select to anon, authenticated using (true);
grant select on public.product_variants to anon, authenticated;

-- products.stock = saare variants ka total
create or replace function public.sm_product_stock() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.product_variants where product_id=new.id) then
    select coalesce(sum(stock),0) into new.stock from public.product_variants where product_id=new.id;
  end if;
  return new;
end $$;
drop trigger if exists sm_product_stock on public.products;
create trigger sm_product_stock before update on public.products for each row execute function public.sm_product_stock();

create or replace function public.sm_variant_changed() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    update public.products set stock=stock where id=old.product_id;
  elsif tg_op='UPDATE' and old.product_id is distinct from new.product_id then
    update public.products set stock=stock where id=old.product_id;
    update public.products set stock=stock where id=new.product_id;
  else
    update public.products set stock=stock where id=new.product_id;
  end if;
  return null;
end $$;
drop trigger if exists sm_variant_changed on public.product_variants;
create trigger sm_variant_changed after insert or update or delete on public.product_variants for each row execute function public.sm_variant_changed();

create or replace function public.place_order(p_items jsonb, p_address jsonb, p_payment_method text, p_coupon_code text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_uid uuid := auth.uid(); v_order bigint; v_sub numeric := 0; v_disc numeric := 0;
  v_code text := nullif(upper(trim(p_coupon_code)),''); it record; p record; v record;
begin
  if v_uid is null then raise exception 'Please login first'; end if;
  if p_payment_method is distinct from 'Cash on Delivery' then raise exception 'Invalid payment method'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Invalid cart'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Invalid cart'; end if;
  if nullif(trim(p_address->>'name'),'') is null or nullif(trim(p_address->>'phone'),'') is null then
    raise exception 'Invalid customer address'; end if;
  if lower(trim(coalesce(p_address->>'city',''))) <> 'noida'
     or coalesce(p_address->>'pin','') !~ '^2013(01|03|04|05|07|09|13)$' then
    raise exception 'Delivery is currently available only in supported Noida PIN codes';
  end if;
  if coalesce(p_address->>'phone','') !~ '^(\+?91[ -]?)?[6-9][0-9]{9}$' then
    raise exception 'Invalid mobile number';
  end if;

  insert into public.orders(user_id,customer_name,phone,address,payment_method,total,status,coupon_code,discount)
  values(v_uid,trim(p_address->>'name'),trim(p_address->>'phone'),p_address,p_payment_method,0,'Pending',v_code,0)
  returning id into v_order;

  for it in select (e->>'product_id')::bigint pid, (e->>'variant_id')::bigint vid, (e->>'quantity')::int qty
            from jsonb_array_elements(p_items) e order by 1,2 loop
    if it.qty is null or it.qty not between 1 and 1000 then raise exception 'Invalid quantity'; end if;
    select id,name,price,cost_price,stock,active into p from public.products where id=it.pid for update;
    if not found or p.active is not true or p.price is null or p.price<0 then raise exception 'Product unavailable'; end if;
    if exists(select 1 from public.product_variants where product_id=p.id) then
      update public.product_variants set stock=stock-it.qty
        where id=it.vid and product_id=p.id and stock>=it.qty returning size,color into v;
      if not found then raise exception 'Size/colour ka stock kam hai: %', p.name; end if;
    else
      if it.vid is not null then raise exception 'Product unavailable'; end if;
      update public.products set stock=stock-it.qty where id=p.id and stock>=it.qty;
      if not found then raise exception 'Insufficient stock for %', p.name; end if;
    end if;
    insert into public.order_items(order_id,product_id,product_name,price,quantity,subtotal,cost_price,variant_id,size,color)
    values(v_order,p.id,
      p.name || case when it.vid is null then '' else ' ('||concat_ws(' / ',nullif(v.size,''),nullif(v.color,''))||')' end,
      p.price,it.qty,p.price*it.qty,p.cost_price,it.vid,
      case when it.vid is null then null else v.size end, case when it.vid is null then null else v.color end);
    v_sub := v_sub + p.price*it.qty;
  end loop;

  if v_code is not null then
    select discount into v_disc from public.coupons where upper(code)=v_code and active limit 1;
    if v_disc is null or v_disc<=0 then raise exception 'Invalid or inactive coupon'; end if;
    v_disc := least(v_disc,v_sub);
  end if;
  update public.orders set total=v_sub-v_disc, discount=v_disc where id=v_order;
  return jsonb_build_object('success',true,'order_id',v_order,'subtotal',v_sub,'discount',v_disc,'total',v_sub-v_disc);
end $$;

-- Idempotency guard: one stock restoration per cancelled order.
create table if not exists public.order_stock_restorations (
  order_id bigint primary key references public.orders(id) on delete cascade,
  restored_at timestamptz not null default now()
);

create or replace function public.restore_stock_on_cancel() returns trigger language plpgsql security definer set search_path='' as $$
declare it record;
begin
  if old.status is distinct from 'Cancelled' and new.status='Cancelled' then
    insert into public.order_stock_restorations(order_id) values(new.id) on conflict (order_id) do nothing;
    if found then
      for it in select product_id, variant_id, quantity from public.order_items where order_id=new.id loop
        if it.variant_id is null then
          update public.products set stock=coalesce(stock,0)+it.quantity where id=it.product_id;
        else
          update public.product_variants set stock=coalesce(stock,0)+it.quantity where id=it.variant_id;
        end if;
      end loop;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sm_restore_stock on public.orders;
create trigger sm_restore_stock after update of status on public.orders for each row execute function public.restore_stock_on_cancel();

-- Owner activity logging is intentionally omitted until the actual owner_activity schema is verified.

-- Ab koi bhi saare coupon codes ki list nahi dekh payega
drop policy if exists "Customers can view active coupons" on public.coupons;
commit;
