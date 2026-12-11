SUPER MART — LIMITED COD LAUNCH PACKAGE
Prepared from the latest saved files supplied in this conversation.

FILES
- index.html: customer storefront
- admin.html: admin portal source
- manager.html: manager page (unchanged)
- owner-control.html: owner controls (unchanged)

CHANGES IN THIS PACKAGE
1. Cart data is now stored separately per signed-in customer. The old shared nkmart_cart key is discarded on first load to avoid showing one account's cart to another account on the same browser.
2. Admin sales/profit dashboard counts delivered orders only. Estimated profit displays Unavailable if delivered order item cost data is missing/invalid rather than assuming zero cost.

IMPORTANT LIMITATIONS — NOT A VERIFIED PRODUCTION RELEASE
- No live Supabase, Render, or GitHub changes were made. You must back up current deployment and upload only after reviewing.
- No live checkout, account-isolation, role, or mobile browser test was possible here.
- Checkout still uses product_id + quantity; size/colour variant selection and variant-level stock are NOT implemented/verified. Only sell simple one-size/no-variant products until this is completed.
- The database place_order/cancel/stock functions and RLS were not changed or verified in this package. A test order must be made with adult/guardian supervision and then cancelled/fulfilled appropriately; do not create fake customer orders.
- Before accepting real customer orders, verify customer login, COD checkout, order appears in admin, stock decrements once, cancellation restores stock once, and a second account cannot see the first account's cart/orders.
- Keep the store private/maintenance until those checks pass.

DEPLOYMENT
This package is not a promise that the live website is fixed. Preserve a copy of the current live files before replacing anything. Do not run SQL from this package; no migration is included.
