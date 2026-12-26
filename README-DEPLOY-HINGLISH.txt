SUPER MART — FINAL FRONTEND PACKAGE (26-12-2026)

FILES
- index.html: customer storefront
- admin.html: separate admin portal
- logo.svg, favicon.svg, manifest.webmanifest: included brand assets
- variants.sql: variant stock + COD order migration

DEPLOY
1. Extract this ZIP.
2. Upload/replace ALL files in the Render-connected GitHub repository publish root.
3. Commit and wait for Render deployment to finish.
4. Open / and /admin.html in a private browser tab.

IMPORTANT DATABASE WARNING
Do NOT run variants.sql on production until you have a database backup and have checked that your actual tables/columns match the migration assumptions. The SQL expects: products(id bigint, stock, active, name, price, cost_price), product_variants(id bigint, product_id bigint, size, color, stock), orders(id bigint, user_id, customer_name, phone, address, payment_method, total, status, coupon_code, discount), order_items(order_id, product_id, product_name, price, quantity, subtotal, cost_price), coupons(code, discount, active), and an authenticated Supabase setup. If your schema differs, this migration must be adapted first.

BEFORE TAKING REAL ORDERS
- Verify Supabase Auth email confirmation and profiles.role='admin' for the intended admin account.
- Verify RLS policies for products, product_variants, orders, order_items, profiles, coupons, support_tickets and any admin tables.
- Run a test order using a test customer and a test product, then verify order_items, stock decrement, cancellation stock restore, and order history.
- Confirm your real delivery coverage, delivery fee, exchange/return terms, business address and support contact. The storefront code cannot establish these business facts.

This package is not represented as production-certified: no access to your private Supabase project, Render deployment controls, email delivery settings, payment provider, or real customer account was available for live end-to-end testing. COD is the only checkout method configured in the supplied code.
