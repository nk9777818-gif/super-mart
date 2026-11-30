const SUPABASE_URL='https://kmyrqipubmwzvjokwmli.supabase.co';
const SUPABASE_ANON_KEY='sb_publishable_K5g61U2Pr9iPyIxbcmyEvw_Dvysu-4O';
const ADMIN_LOGIN_EMAIL='nk9777818@gmail.com';
const ADMIN_USERNAME='admin';

const $=id=>document.getElementById(id);

// Fail clearly if the Supabase SDK or public project configuration is unavailable.
if(!window.supabase || typeof window.supabase.createClient!=='function'){
  $('productGrid').innerHTML='<div class="empty">Supabase SDK load nahi hua. Internet connection check karke page reload karein.</div>';
  throw new Error('Supabase JavaScript SDK is unavailable');
}
if(!/^https:\/\/[^/]+\.supabase\.co$/.test(SUPABASE_URL)||!SUPABASE_ANON_KEY){
  $('productGrid').innerHTML='<div class="empty">Supabase configuration missing hai. Website administrator se contact karein.</div>';
  throw new Error('Invalid Supabase project configuration');
}
const db=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{storageKey:'super-mart-customer-auth'}});
const adminRoute=window.location.pathname.replace(/\/+$/,'')==='/admin';

let products=[],categories=[];
// Instant Product Loading: versioned local cache + stale-while-revalidate.
const PRODUCT_CACHE_KEY='supermart_products_cache_v1';
const PRODUCT_CACHE_VERSION=1;
const PRODUCT_REVALIDATE_COOLDOWN=30000;
let productFetchPromise=null;
let lastProductFetchAt=0;
let hasUsableProductCache=false;
let wishlist=JSON.parse(localStorage.getItem('supermart_wishlist_v1')||'[]');
let cart=JSON.parse(localStorage.getItem('nkmart_cart')||'[]');
let currentUser=null,currentProfile=null;
let authMode='login',toastTimer,appliedCoupon=null;
let pendingEmail=null,pendingEmailPurpose=null;
let authGeneration=0,ordersGeneration=0,profileGeneration=0;
let customerSelectedTicket=null,adminSelectedTicket=null;

if(adminRoute)document.body.classList.add('admin-route');

const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});

function notify(message){
const t=$('toast');
t.textContent=message;
t.classList.add('show');
clearTimeout(toastTimer);
toastTimer=setTimeout(()=>t.classList.remove('show'),3000);
}
function openModal(id){$(id).classList.add('show')}
function closeModal(id){$(id).classList.remove('show')}

function escapeHtml(s){
return String(s??'').replace(/[&<>"']/g,c=>({
'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));
}

/* AUTH SESSION */
async function getFreshUser(){
const {data,error}=await db.auth.getSession();
if(error)throw error;
const user=data?.session?.user||null;
if((currentUser?.id||null)!==(user?.id||null)){
authGeneration++;
ordersGeneration++;
profileGeneration++;
currentUser=user;
currentProfile=null;
}
return user;
}

async function loadProfile(userId){
const requestedId=userId||currentUser?.id;
if(!requestedId){currentProfile=null;return null}
const requestGeneration=++profileGeneration;
const {data,error}=await db.from('profiles').select('*').eq('id',requestedId).maybeSingle();
if(error)console.warn('Profile load:',error.message);
if(requestGeneration!==profileGeneration||currentUser?.id!==requestedId)return null;
currentProfile=data||null;
return currentProfile;
}

function updateAccountButton(){
const b=$('accountButton');
if(b)b.textContent=currentUser?(currentProfile?.name||currentUser.phone||currentUser.email||'My Account'):'Account / Login';
}

async function openProfile(){
const user=await getFreshUser();
if(!user){notify('Please login to view your profile');openAuth();return;}
if(!currentProfile||currentProfile.id!==user.id)await loadProfile(user.id);
const profile=currentProfile||{};
$('profileContent').innerHTML=`
<div class="panel"><b>${escapeHtml(profile.name||user.user_metadata?.name||'Customer')}</b><div class="muted">${escapeHtml(user.phone||user.email||'')}</div><div class="muted">Member since ${user.created_at?new Date(user.created_at).toLocaleDateString('en-IN'):'—'}</div></div>
<div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:9px">
<button onclick="openOrders()">📦 My Orders</button><button onclick="showProfileAddresses()">📍 My Addresses</button>
<button onclick="openWishlist();closeModal('profileModal')">♡ Wishlist</button><button onclick="showProfilePreferences()">⚙ Preferences</button>
<button onclick="showProfileSecurity()">🔐 Login & Security</button><button onclick="openSupport();closeModal('profileModal')">🎧 My Support</button>
<button class="secondary" onclick="showProfileReviews()">★ My Reviews</button><button class="secondary" onclick="signOut()">Logout</button>
</div><div id="profileSection" style="margin-top:14px"></div>
<p class="muted">Orders and support use your existing account. Address, wishlist and preferences save to your Supabase account.</p>`;
openModal('profileModal');
}

async function showProfileAddresses(){
const box=$('profileSection'); if(!box)return;
box.innerHTML='<p>Loading addresses…</p>';
const user=await getFreshUser(); if(!user)return;
const {data,error}=await db.from('user_addresses').select('*').eq('user_id',user.id).order('is_default',{ascending:false}).order('created_at',{ascending:false});
if(error){box.innerHTML='<p class="muted">Address load failed: '+escapeHtml(error.message)+'</p>';return;}
box.innerHTML=`<h3>My Addresses</h3>${(data||[]).map(a=>`<div class="panel"><b>${escapeHtml(a.full_name)}</b> ${a.is_default?'<span class="status">Default</span>':''}<p>${escapeHtml(a.phone)}<br>${escapeHtml([a.address_line,a.city,a.state,a.pincode,a.landmark].filter(Boolean).join(', '))}</p><div class="actions">${!a.is_default?`<button class="secondary" onclick="setDefaultAddress(${a.id})">Make Default</button>`:''}<button class="danger" onclick="deleteProfileAddress(${a.id})">Delete</button></div></div>`).join('')||'<p class="muted">No saved addresses yet.</p>'}
<h4>Add Address</h4><form onsubmit="addProfileAddress(event)"><div class="field"><label>Full name</label><input id="paName" required maxlength="100"></div><div class="field"><label>Mobile number</label><input id="paPhone" required maxlength="20"></div><div class="field"><label>Address</label><textarea id="paLine" required maxlength="300"></textarea></div><div class="field"><label>City</label><input id="paCity" required></div><div class="field"><label>State</label><input id="paState" required></div><div class="field"><label>PIN code</label><input id="paPin" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6"></div><div class="field"><label>Landmark (optional)</label><input id="paLandmark"></div><label><input type="checkbox" id="paDefault"> Set as default</label><button type="submit">Save Address</button></form>`;
}
async function addProfileAddress(e){
 e.preventDefault(); const user=await getFreshUser(); if(!user)return;
 const payload={user_id:user.id,full_name:$('paName').value.trim(),phone:$('paPhone').value.trim(),address_line:$('paLine').value.trim(),city:$('paCity').value.trim(),state:$('paState').value.trim(),pincode:$('paPin').value.trim(),landmark:$('paLandmark').value.trim()||null,is_default:$('paDefault').checked};
 try{if(payload.is_default)await db.from('user_addresses').update({is_default:false}).eq('user_id',user.id);const {error}=await db.from('user_addresses').insert(payload);if(error)throw error;notify('Address saved to your account');showProfileAddresses();}catch(err){notify('Address save failed: '+err.message);}
}
async function setDefaultAddress(id){const user=await getFreshUser();if(!user)return;try{await db.from('user_addresses').update({is_default:false}).eq('user_id',user.id);const {error}=await db.from('user_addresses').update({is_default:true}).eq('id',id).eq('user_id',user.id);if(error)throw error;showProfileAddresses();}catch(e){notify(e.message);}}
async function deleteProfileAddress(id){const user=await getFreshUser();if(!user)return;if(!confirm('Delete this saved address?'))return;const {error}=await db.from('user_addresses').delete().eq('id',id).eq('user_id',user.id);if(error)notify(error.message);else{notify('Address deleted');showProfileAddresses();}}
async function showProfilePreferences(){
 const box=$('profileSection'),user=await getFreshUser();if(!box||!user)return;box.innerHTML='<p>Loading preferences…</p>';
 const {data,error}=await db.from('user_preferences').select('*').eq('user_id',user.id).maybeSingle();if(error){box.innerHTML='<p>'+escapeHtml(error.message)+'</p>';return;}
 const v=data||{};box.innerHTML=`<h3>My Preferences</h3><div class="field"><label>Language</label><select id="prefLanguage"><option value="en" ${v.language==='en'?'selected':''}>English</option><option value="hi" ${v.language==='hi'?'selected':''}>Hindi</option></select></div><label><input type="checkbox" id="prefEmail" ${v.email_notifications!==false?'checked':''}> Email notifications</label><br><label><input type="checkbox" id="prefOrders" ${v.order_notifications!==false?'checked':''}> Order notifications</label><br><label><input type="checkbox" id="prefPromo" ${v.promotional_notifications?'checked':''}> Promotional notifications</label><p><button onclick="saveProfilePreferences()">Save Preferences</button></p><p class="muted">These settings are stored in your account. Actual SMS/push delivery is not enabled yet.</p>`;
}
async function saveProfilePreferences(){const user=await getFreshUser();if(!user)return;const payload={user_id:user.id,language:$('prefLanguage').value,email_notifications:$('prefEmail').checked,order_notifications:$('prefOrders').checked,promotional_notifications:$('prefPromo').checked,updated_at:new Date().toISOString()};const {error}=await db.from('user_preferences').upsert(payload,{onConflict:'user_id'});if(error)notify('Save failed: '+error.message);else notify('Preferences saved to Supabase');}
function showProfileSecurity(){const box=$('profileSection');if(!box)return;box.innerHTML=`<h3>Login & Security</h3><div class="field"><label>New password</label><input type="password" id="profileNewPassword" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></div><button onclick="changeProfilePassword()">Update Password</button><p class="muted">Email/mobile change and account deletion are not enabled here yet.</p>`;}
async function changeProfilePassword(){const password=$('profileNewPassword').value;if(password.length<8){notify('Password must be at least 8 characters');return;}const {error}=await db.auth.updateUser({password});if(error)notify(error.message);else{ $('profileNewPassword').value='';notify('Password updated');}}
function showProfileReviews(){const box=$('profileSection');if(box)box.innerHTML='<h3>My Reviews & Ratings</h3><p class="muted">Review submission and purchase verification are not connected yet. This section will be enabled after that validation is added.</p>';}

async function openSettings(){await openProfile();await showProfilePreferences();}
function saveSettings(){showProfilePreferences();}

/* ADMIN LOGIN */
function showAdminLogin(message=''){
if(!adminRoute)return;
$('adminLoginPage').classList.remove('hidden');
$('adminLoginMessage').textContent=message;
$('adminLoginButton').disabled=false;
$('adminLoginButton').textContent='Login to Dashboard';
}

async function adminLogin(event){
event.preventDefault();
const username=$('adminUsername').value.trim();
const password=$('adminPassword').value;
const message=$('adminLoginMessage');
const button=$('adminLoginButton');
message.textContent='';

if(username!==ADMIN_USERNAME){
message.textContent='Invalid admin username.';
return;
}
if(!ADMIN_LOGIN_EMAIL){
message.textContent='Admin email is not configured.';
return;
}

button.disabled=true;
button.textContent='Verifying...';

try{
const {error}=await db.auth.signInWithPassword({email:ADMIN_LOGIN_EMAIL,password});
if(error)throw error;

const user=await getFreshUser();
if(!user)throw new Error('Login session nahi mila.');

await loadProfile(user.id);
if(currentProfile?.role!=='admin'){
await db.auth.signOut();
currentUser=null;
currentProfile=null;
throw new Error('Access denied. Ye account Admin nahi hai.');
}

$('adminPassword').value='';
$('adminLoginPage').classList.add('hidden');
await openAdmin();

}catch(error){
showAdminLogin(error.message||'Admin login failed.');
$('adminPassword').value='';
}finally{
button.disabled=false;
button.textContent='Login to Dashboard';
}
}
$('adminLoginForm').addEventListener('submit',adminLogin);

/* AI SUPPORT */
function toggleAIChat(){
$('aiChatBox').classList.toggle('open');
if($('aiChatBox').classList.contains('open'))$('aiChatInput').focus();
}
function addAIMessage(message,type){
const div=document.createElement('div');
div.className='aiMessage '+(type==='user'?'aiUser':'aiBot');
div.textContent=message;
$('aiChatMessages').appendChild(div);
$('aiChatMessages').scrollTop=$('aiChatMessages').scrollHeight;
}
function quickAIMessage(message){
$('aiChatInput').value=message;
$('aiChatInput').form.requestSubmit();
}
function getNKReply(message){
const m=message.toLowerCase();
if(/hello|hi|hey|namaste|नमस्ते/.test(m))return 'Hello! Welcome to SUPER MART 😊 Aapko kis cheez mein help chahiye?';
if(/order|track|tracking|ऑर्डर/.test(m))return currentUser?'Apna order status dekhne ke liye My Orders section kholiye.':'Order tracking ke liye pehle login karein, phir My Orders kholein.';
if(/deliver|shipping|kab tak|डिलीवरी/.test(m))return 'Delivery time aapke location aur product availability par depend karta hai.';
if(/return|refund|cancel|वापस|रिफंड|कैंसल/.test(m))return 'Return, refund ya cancellation ke liye Customer Support Ticket banayein.';
if(/payment|cash|cod|पैमेंट/.test(m))return 'Abhi SUPER MART par Cash on Delivery available hai.';
if(/product|price|stock|item|प्रोडक्ट/.test(m))return 'Product ka naam search box mein likhein.';
if(/contact|support|help|agent/.test(m))return 'Contact Us par click karke Customer Support Ticket banayein.';
if(/thank|thanks/.test(m))return 'You are welcome! 😊 SUPER MART par shopping ke liye thank you.';
return 'Maaf kijiye, main is sawal ko abhi samajh nahi paaya. Aap Order Tracking, Delivery, Return, Payment ya Products ke baare mein pooch sakte hain.';
}
function sendAIMessage(event){
event.preventDefault();
const input=$('aiChatInput');
const message=input.value.trim();
if(!message)return;
addAIMessage(message,'user');
input.value='';
setTimeout(()=>addAIMessage(getNKReply(message),'bot'),400);
}

/* CART */
function saveCart(){
localStorage.setItem('nkmart_cart',JSON.stringify(cart));
renderCart();
}
function setCategory(value){
$('categoryFilter').value=value;
renderProducts();
$('productsSection').scrollIntoView({behavior:'smooth'});
}
async function loadSession(){
try{
const user=await getFreshUser();
if(user)await loadProfile(user.id);
updateAccountButton();
}catch(error){
console.error(error);
currentUser=null;
currentProfile=null;
updateAccountButton();
}
}
function setProductLoadStatus(message){
 const node=$('productLoadStatus');
 if(node)node.textContent=message||'';
}
function readCachedProducts(){
 try{
  const raw=localStorage.getItem(PRODUCT_CACHE_KEY);
  if(!raw)return null;
  const saved=JSON.parse(raw);
  if(!saved||saved.version!==PRODUCT_CACHE_VERSION||!Array.isArray(saved.products))return null;
  // Reject malformed cache entries rather than letting one bad row break rendering.
  return saved.products.filter(p=>p&&p.id!==undefined&&p.active===true&&p.category==='Clothes');
 }catch(error){
  console.warn('SUPER MART product cache read failed:',error);
  return null;
 }
}
function writeCachedProducts(rows){
 try{
  const payload=JSON.stringify({version:PRODUCT_CACHE_VERSION,savedAt:Date.now(),products:rows});
  // Avoid filling mobile LocalStorage with unusually large image payloads.
  if(payload.length>4_000_000){console.warn('Product cache skipped: payload is larger than 4 MB.');return;}
  localStorage.setItem(PRODUCT_CACHE_KEY,payload);
 }catch(error){
  // Quota/private-mode failures must never prevent live products from rendering.
  console.warn('SUPER MART product cache write failed:',error);
 }
}
async function loadProducts(options={}){
 const force=options.force===true;
 // Render saved data synchronously before the first network await.
 if(!hasUsableProductCache){
  const cached=readCachedProducts();
  if(cached&&cached.length){
   products=cached;
   hasUsableProductCache=true;
   renderProducts();
   setProductLoadStatus('Showing saved products · Updating in background…');
  }else{
   setProductLoadStatus('Loading latest products…');
  }
 }
 // Share one request across simultaneous callers and avoid focus/reconnect request storms.
 if(productFetchPromise)return productFetchPromise;
 if(!force&&lastProductFetchAt&&Date.now()-lastProductFetchAt<PRODUCT_REVALIDATE_COOLDOWN)return;
 lastProductFetchAt=Date.now();
 productFetchPromise=(async()=>{
  try{
   const {data,error}=await db.from('products')
    .select('id,name,category,price,old_price,description,image_url,emoji,stock,active,subcategory,brand,discount_price,images,rating,specifications,created_at')
    .eq('active',true)
    .eq('category','Clothes')
    .order('created_at',{ascending:false});
   if(error)throw error;
   const fresh=Array.isArray(data)?data:[];
   products=fresh;
   hasUsableProductCache=true;
   writeCachedProducts(fresh);
   renderProducts();
   setProductLoadStatus('Products updated just now');
   console.info('SUPER MART products refreshed:',fresh.length);
  }catch(error){
   console.error('SUPER MART product refresh failed:',error);
   if(hasUsableProductCache){
    // Keep the last successful product list visible during outages.
    setProductLoadStatus('Connection unavailable · Showing saved products');
   }else{
    $('productGrid').innerHTML='<div class="empty">Products abhi load nahi ho paaye. Internet connection check karke Retry karein.<br><button class="secondary" style="margin-top:12px" onclick="loadProducts({force:true})">Retry</button></div>';
    setProductLoadStatus('');
   }
  }finally{
   productFetchPromise=null;
  }
 })();
 return productFetchPromise;
}
async function loadCategories(){
 categories=[{name:'Clothes'}];
 const sel=$('categoryFilter');
 sel.innerHTML='<option value="Clothes">Clothes</option>';
 sel.value='Clothes';
 $('categoryOptions').innerHTML='<option value="Clothes"></option>';
}

function saveDeliveryPin(){
 const pin=$('deliveryPin').value.trim();
 if(pin && !/^[0-9]{6}$/.test(pin)){notify('Enter a valid 6-digit PIN code');return;}
 localStorage.setItem('supermart_delivery_pin',pin);
 if(pin)notify('Delivery PIN saved on this device');
}
function saveWishlist(){localStorage.setItem('supermart_wishlist_v1',JSON.stringify(wishlist));$('wishCount').textContent=wishlist.length;}
async function toggleWishlist(id){
 const key=String(id); const i=wishlist.indexOf(key);
 if(i>=0){wishlist.splice(i,1);notify('Removed from wishlist');}
 else{wishlist.push(key);notify('Added to wishlist');}
 saveWishlist();renderProducts();
 const user=await getFreshUser();
 if(user){try{if(i>=0){const {error}=await db.from('wishlists').delete().eq('user_id',user.id).eq('product_id',id);if(error)throw error;}else{const {error}=await db.from('wishlists').upsert({user_id:user.id,product_id:id},{onConflict:'user_id,product_id'});if(error)throw error;}}catch(e){notify('Wishlist cloud sync failed: '+e.message);}}
}
async function openWishlist(){
 const user=await getFreshUser();
 if(user){try{if(wishlist.length){const legacy=wishlist.map(id=>({user_id:user.id,product_id:Number(id)})).filter(x=>Number.isFinite(x.product_id));if(legacy.length){const {error:mergeError}=await db.from('wishlists').upsert(legacy,{onConflict:'user_id,product_id'});if(mergeError)throw mergeError;}}const {data,error}=await db.from('wishlists').select('product_id').eq('user_id',user.id);if(error)throw error;wishlist=(data||[]).map(x=>String(x.product_id));saveWishlist();}catch(e){console.warn('Wishlist load:',e.message);notify('Wishlist cloud sync issue: '+e.message);}}
 const items=products.filter(p=>wishlist.includes(String(p.id)));
 $('wishlistContent').innerHTML=items.length?`<div class="grid">${items.map(p=>`<article class="product"><div class="pic">${p.image_url?`<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" fetchpriority="low">`:escapeHtml(p.emoji||'🛍️')}</div><h3>${escapeHtml(p.name)}</h3><b>${money(p.price)}</b><div class="actions"><button onclick="addToCart(${p.id})">Add to Cart</button><button class="secondary" onclick="toggleWishlist(${p.id});openWishlist()">Remove</button></div></article>`).join('')}</div>`:'<div class="empty">Your wishlist is empty.</div>';
 openModal('wishlistModal');
}
function openFAQ(){openModal('faqModal');}
async function sendPasswordReset(){
 const email=$('authEmail').value.trim().toLowerCase();
 if(!email){notify('Pehle apna registered email enter karein');$('authEmail').focus();return;}
 try{const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+window.location.pathname});if(error)throw error;notify('Password reset email bhej diya gaya. Inbox check karein.');}
 catch(err){notify(err.message||'Password reset email nahi bhej paye.');}
}

function renderProducts(){
const q=$('searchInput').value.trim().toLowerCase();
const cat=$('categoryFilter').value;
const sort=$('sortFilter').value;
let list=products.filter(p=>p.category==='Clothes'&&(cat==='all'||cat==='Clothes')&&(!q||[p.name,p.category,p.description].join(' ').toLowerCase().includes(q)));
if(sort==='low')list.sort((a,b)=>a.price-b.price);
if(sort==='high')list.sort((a,b)=>b.price-a.price);
if(sort==='name')list.sort((a,b)=>a.name.localeCompare(b.name));

$('productGrid').innerHTML=list.length?list.map(p=>`
<article class="product">
<div class="pic" onclick="showProduct(${p.id})">
${p.image_url?`<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" fetchpriority="low" onerror="this.style.display='none';this.parentElement.textContent='🛍️'">`:escapeHtml(p.emoji||'🛍️')}
</div>
<div class="muted">${escapeHtml(p.category||'General')}</div>
<h3>${escapeHtml(p.name)}</h3>
<div class="price">${money(p.price)} ${p.old_price?`<span class="old">${money(p.old_price)}</span>`:''}</div>
<div class="muted">${Number(p.rating)>0?`★ ${Number(p.rating).toFixed(1)} · `:''}${Number(p.stock)>0?'In stock':'Out of stock'}</div>
<div class="actions">
<button ${Number(p.stock)<=0?'disabled':''} onclick="addToCart(${p.id})">Add to Cart</button>
<button class="secondary" onclick="showProduct(${p.id})">Details</button><button class="wish-btn" aria-label="Toggle wishlist" onclick="toggleWishlist(${p.id})">${wishlist.includes(String(p.id))?'♥':'♡'}</button>
</div></article>`).join(''):'<div class="empty">No products found.</div>';
}
function addToCart(id){
    const p=products.find(x=>x.id===id);
    if(!p)return;

    const stock=Number(p.stock)||0;

    if(stock<=0){
        notify('Out of stock');
        return;
    }

    const item=cart.find(x=>x.id===id);

    if(item){
        if(item.qty>=stock){
            notify('Available stock: '+stock);
            return;
        }
        item.qty++;
    }else{
        cart.push({
            id:p.id,
            name:p.name,
            price:Number(p.price),
            qty:1,
            emoji:p.emoji||'🛍️'
        });
    }

    saveCart();
    notify('Added to cart');
}
  
function changeQty(id,delta){
    const item=cart.find(x=>x.id===id);
    if(!item)return;

    const product=products.find(p=>p.id===id);
    if(!product)return;

    const newQty=item.qty+delta;

    if(newQty>Number(product.stock)){
        notify('Available stock: '+product.stock);
        return;
    }

    if(newQty<=0){
        cart=cart.filter(x=>x.id!==id);
    }else{
        item.qty=newQty;
    }

    saveCart();
}
function renderCart(){
$('cartCount').textContent=cart.reduce((s,x)=>s+x.qty,0);
$('cartItems').innerHTML=cart.length?cart.map(x=>`
<div class="cart-line">
<div><b>${escapeHtml(x.name)}</b><div class="muted">${money(x.price)} each</div></div>
<div class="qty"><button class="secondary" onclick="changeQty(${x.id},-1)">−</button>${x.qty}<button class="secondary" onclick="changeQty(${x.id},1)">+</button></div>
<b class="line-total">${money(x.price*x.qty)}</b>
</div>`).join(''):'<div class="empty">Your cart is empty.</div>';
$('cartTotal').textContent=money(cart.reduce((s,x)=>s+x.price*x.qty,0));
}
function openCart(){renderCart();openModal('cartModal')}
function showProduct(id){
const p=products.find(x=>x.id===id);
if(!p)return;
$('detailContent').innerHTML=`
<div style="text-align:center;font-size:75px">
${p.image_url?`<img src="${escapeHtml(p.image_url)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async" fetchpriority="low" style="max-width:100%;height:190px;object-fit:contain">`:escapeHtml(p.emoji||'🛍️')}
</div>
<h3>${escapeHtml(p.name)}</h3><p class="muted">${escapeHtml(p.category||'')}</p>
<h2>${money(p.price)}</h2><p>${escapeHtml(p.description||'')}</p>
<p class="muted">${Number(p.rating)>0?`★ ${Number(p.rating).toFixed(1)} · `:''}Stock: ${Number(p.stock)||0}</p>
<button onclick="addToCart(${p.id});closeModal('detailModal')" ${Number(p.stock)<=0?'disabled':''}>Add to Cart</button>`;
openModal('detailModal');
}
/* CUSTOMER AUTH — Email + Password. Admin login remains separate. */
function openAuth(){setAuthMode('login');openModal('authModal')}
function updateAuthFields(){
 const signup=authMode==='signup';
 $('authNameField').classList.toggle('hidden',!signup);
 $('authName').required=signup;
 $('authPassword').autocomplete=signup?'new-password':'current-password';
 $('authSubmit').textContent=signup?'Create Account':'Login';
 $('authExtraActions').textContent=signup?'Create your customer account using your name, email and password.':'Login using your registered email and password.';
}
function setAuthMode(mode){
 authMode=mode;
 $('authTitle').textContent=mode==='login'?'Sign In':'Create Account';
 $('loginTab').classList.toggle('active',mode==='login');
 $('signupTab').classList.toggle('active',mode==='signup');
 $('authName').value='';$('authEmail').value='';$('authPassword').value='';
 updateAuthFields();
}
$('authForm').addEventListener('submit',async e=>{
 e.preventDefault();const btn=$('authSubmit');btn.disabled=true;
 try{
  const email=$('authEmail').value.trim().toLowerCase();
  const password=$('authPassword').value;
  if(!email)throw new Error('Email address enter karein.');
  if(password.length<8)throw new Error('Password kam se kam 8 characters ka hona chahiye.');
  if(authMode==='signup'){
   const name=$('authName').value.trim();
   if(!name)throw new Error('Apna naam enter karein.');
   const {data,error}=await db.auth.signUp({email,password,options:{data:{name,full_name:name}}});
   if(error)throw error;
   if(data?.session){
    currentUser=data.user;await loadProfile(data.user.id);closeModal('authModal');updateAccountButton();notify('Account created successfully.');
   }else{
    notify('Signup request submitted. Email confirmation required ho sakta hai; inbox check karein.');
   }
  }else{
   const {data,error}=await db.auth.signInWithPassword({email,password});
   if(error)throw error;
   currentUser=data.user;await loadProfile(data.user.id);closeModal('authModal');updateAccountButton();notify('Login successful.');
   if(currentProfile?.role==='admin')openAdmin();
  }
 }catch(err){notify(err.message||'Authentication failed');}
 finally{btn.disabled=false;}
});

async function signOut(){
try{
await db.auth.signOut();
currentUser=null;currentProfile=null;
authGeneration++;profileGeneration++;ordersGeneration++;
closeModal('ordersModal');closeModal('adminModal');closeModal('supportModal');closeModal('profileModal');closeModal('settingsModal');
updateAccountButton();
if(adminRoute){
showAdminLogin('You have been logged out.');
$('adminPassword').value='';
}
notify('Signed out');
}catch(error){notify(error.message||'Sign out failed');}
}

/* CHECKOUT */
async function startCheckout(){
const user=await getFreshUser();
if(!cart.length){notify('Your cart is empty');return;}
if(!user){
closeModal('cartModal');openAuth();
notify('Please sign in before checkout');return;
}
await loadProfile(user.id);
appliedCoupon=null;
$('couponInput').value='';
$('couponMessage').textContent='';
$('customerName').value=currentProfile?.name||user.user_metadata?.name||'';
const savedAddress=JSON.parse(localStorage.getItem('supermart_address_'+user.id)||'null');
if(savedAddress){$('customerPhone').value=savedAddress.phone||'';$('customerAddress').value=savedAddress.address||'';$('customerCity').value=savedAddress.city||'';$('customerState').value=savedAddress.state||'';$('customerPin').value=savedAddress.pin||'';}
updateCheckoutSummary();
closeModal('cartModal');
openModal('checkoutModal');
}
function updateCheckoutSummary(){
const subtotal=cart.reduce((s,x)=>s+x.price*x.qty,0);
const discount=appliedCoupon?Math.min(Number(appliedCoupon.discount),subtotal):0;
$('checkoutSubtotal').textContent=money(subtotal);
$('checkoutDiscount').textContent=money(discount);
$('checkoutTotal').textContent=money(subtotal-discount);
}
async function applyCoupon(){
const code=$('couponInput').value.trim().toUpperCase();
const msg=$('couponMessage');
if(!code){msg.textContent='Enter coupon code';return;}
const btn=$('applyCouponBtn');
btn.disabled=true;btn.textContent='Checking...';
try{
const {data,error}=await db.from('coupons').select('code,discount,active').ilike('code',code).eq('active',true).maybeSingle();
if(error)throw error;
if(!data)throw new Error('Invalid or inactive coupon');
if(Number(data.discount)<=0)throw new Error('Invalid discount');
appliedCoupon=data;
msg.textContent='Coupon applied! You save '+money(data.discount);
msg.style.color='green';
updateCheckoutSummary();
}catch(err){
appliedCoupon=null;msg.textContent=err.message;msg.style.color='red';updateCheckoutSummary();
}finally{btn.disabled=false;btn.textContent='Apply';}
}
$('checkoutForm').addEventListener('submit',async e=>{
e.preventDefault();
const btn=$('placeOrderBtn');
btn.disabled=true;btn.textContent='Placing order...';
try{
const user=await getFreshUser();
if(!user||!cart.length)throw new Error('Please sign in and add products first');
// Recheck every cart item against the live, active Supabase products.
const cartIds=[...new Set(cart.map(x=>Number(x.id)).filter(Number.isSafeInteger))];
if(!cartIds.length)throw new Error('Cart product ID invalid hai. Cart clear karke product dobara add karein.');
const {data:liveProducts,error:checkError}=await db.from('products')
  .select('id,name,price,stock,active')
  .in('id',cartIds).eq('active',true);
if(checkError)throw checkError;
const liveById=new Map((liveProducts||[]).map(p=>[Number(p.id),p]));
const unavailable=cart.filter(x=>!liveById.has(Number(x.id)));
if(unavailable.length){
  cart=cart.filter(x=>liveById.has(Number(x.id)));
  saveCart();
  throw new Error('Cart mein purana/inactive product tha: '+unavailable.map(x=>x.name||('ID '+x.id)).join(', ')+'. Hataya gaya hai; active product dobara add karein.');
}
for(const item of cart){
  const live=liveById.get(Number(item.id));
  if(Number(item.qty)<1||Number(item.qty)>Number(live.stock)){
    throw new Error(live.name+' ka available stock '+Number(live.stock)+' hai. Cart quantity update karein.');
  }
  item.id=Number(live.id);
  item.name=live.name;
  item.price=Number(live.price);
}
const items=cart.map(x=>({product_id:Number(x.id),quantity:Number(x.qty)}));
const address={
name:$('customerName').value.trim(),
phone:$('customerPhone').value.trim(),
address:$('customerAddress').value.trim(),
city:$('customerCity').value.trim(),
state:$('customerState').value.trim(),
pin:$('customerPin').value.trim()
};
localStorage.setItem('supermart_address_'+user.id,JSON.stringify(address));
const {data,error}=await db.rpc('place_order',{
p_items:items,p_address:address,
p_payment_method:'Cash on Delivery',
p_coupon_code:appliedCoupon?.code||null
});
if(error)throw error;
cart=[];appliedCoupon=null;saveCart();
const newOrderId=data?.order_id??data?.id??'—';
closeModal('checkoutModal');$('checkoutForm').reset();
$('orderSuccessMessage').textContent='Your SUPER MART order ID is #'+newOrderId+'. Thank you for your order.';
openModal('orderSuccessModal');
await loadProducts();
}catch(err){notify('Order failed: '+(err.message||'Please try again'));}
finally{btn.disabled=false;btn.textContent='Place Order (Cash on Delivery)';}
});

/* CUSTOMER ORDERS */
async function openOrders(){
try{
const user=await getFreshUser();
if(!user){openAuth();notify('Please login to view your orders');return;}
const requestId=++ordersGeneration;
$('ordersContent').innerHTML='<div class="empty">Loading your orders...</div>';
openModal('ordersModal');
const {data,error}=await db.from('orders').select('*,order_items(*)').eq('user_id',user.id).order('created_at',{ascending:false});
if(requestId!==ordersGeneration||currentUser?.id!==user.id)return;
if(error)throw error;
if(!data||!data.length){$('ordersContent').innerHTML='<div class="empty">Is account par abhi koi order nahi hai.</div>';return;}
$('ordersContent').innerHTML=data.map(order=>{
const items=order.order_items||[];
return `<div class="panel">
<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap">
<div><b>Order #${escapeHtml(order.id)}</b><div class="muted">${new Date(order.created_at).toLocaleString('en-IN')}</div></div>
<span class="status">${escapeHtml(order.status||'Pending')}</span>
</div>
<div style="margin-top:12px">${items.map(item=>`<div class="total-row"><span>${escapeHtml(item.product_name||item.name||'Product')} × ${Number(item.quantity||1)}</span><b>${money(item.price*Number(item.quantity||1))}</b></div>`).join('')}</div>
<div class="total-row"><b>Total</b><b>${money(order.total_amount||order.total||0)}</b></div>
${order.tracking_note?`<p class="muted">Tracking update: ${escapeHtml(order.tracking_note)}</p>`:''}
<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">${['Pending','Processing'].includes(order.status)?`<button class="danger" onclick="cancelMyOrder(${Number(order.id)})">Cancel Order</button>`:''}</div>
</div>`;
}).join('');
}catch(error){
$('ordersContent').innerHTML=`<div class="empty">Orders load nahi hue.<br>${escapeHtml(error.message||'Please try again.')}</div>`;
}
}

function printDocument(title,body){
 const w=window.open('','_blank','width=900,height=700');if(!w){notify('Please allow pop-ups to print the invoice');return;}
 w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:14px Arial;padding:28px;color:#17202a}h1{color:#172536}.head{display:flex;justify-content:space-between;border-bottom:2px solid #ff9900;padding-bottom:14px}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{text-align:left;padding:10px;border-bottom:1px solid #ddd}th{background:#f2f4f7}.total{text-align:right;font-size:18px;font-weight:bold;margin-top:18px}</style></head><body>${body}<script>window.onload=()=>window.print()<\/script></body></html>`);w.document.close();
}
async function printCustomerInvoice(orderId){
 const user=await getFreshUser();if(!user){notify('Please login');return;}
 const {data:order,error}=await db.from('orders').select('*').eq('id',orderId).eq('user_id',user.id).maybeSingle();
 if(error||!order){notify('Invoice could not be loaded');return;}
 const {data:items,error:itemError}=await db.from('order_items').select('*').eq('order_id',orderId);
 if(itemError){notify('Invoice items could not be loaded');return;}
 const a=order.address&&typeof order.address==='object'?order.address:{};
 const rows=(items||[]).map(i=>`<tr><td>${escapeHtml(i.product_name||i.name||'Product')}</td><td>${Number(i.quantity||1)}</td><td>${money(i.price)}</td><td>${money(Number(i.price||0)*Number(i.quantity||1))}</td></tr>`).join('');
 printDocument('SUPER MART Invoice',`<div class="head"><div><h1>SUPER MART</h1><small>Customer Invoice · Cash on Delivery</small></div><div><b>Invoice #${escapeHtml(order.id)}</b><br>${new Date(order.created_at).toLocaleString('en-IN')}</div></div><h3>Bill To</h3><p>${escapeHtml(order.customer_name||a.name||'Customer')}<br>${escapeHtml(order.phone||a.phone||'')}<br>${escapeHtml([a.address,a.city,a.state,a.pin||a.pincode].filter(Boolean).join(', '))}</p><table><thead><tr><th>Product</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><div class="total">Total: ${money(order.total_amount||order.total||0)}</div><p>Thank you for shopping with SUPER MART.</p>`);
}

async function cancelMyOrder(orderId){
try{
const user=await getFreshUser();
if(!user){notify('Please login first');return;}
if(!confirm('Kya aap ye order cancel karna chahte hain?'))return;
const {data:ownedOrder,error:checkError}=await db.from('orders').select('id').eq('id',orderId).eq('user_id',user.id).maybeSingle();
if(checkError)throw checkError;
if(!ownedOrder)throw new Error('Ye order is account ka nahi hai.');
const {data,error}=await db.rpc('cancel_my_order',{p_order_id:orderId});
if(error)throw error;
if(!data?.success)throw new Error(data?.message||'Order cancellation failed');
notify('Order cancelled successfully');await openOrders();
}catch(error){notify(error.message||'Unable to cancel order');}
}

/* CUSTOMER SUPPORT TICKETS */
async function openSupport(){
try{
const user=await getFreshUser();
if(!user){
closeModal('supportModal');
openAuth();
notify('Support ticket banane ke liye login karein');
return;
}
customerSelectedTicket=null;
$('supportCreateBox').classList.remove('hidden');
$('customerTicketArea').classList.remove('hidden');
$('customerChatBox').classList.add('hidden');
$('supportCreateForm').reset();
openModal('supportModal');
await loadCustomerTickets();
}catch(error){notify(error.message||'Support open nahi hua');}
}

function supportStatusClass(status){
if(status==='Resolved')return 'resolved';
if(status==='In Progress')return 'inprogress';
return '';
}

async function loadCustomerTickets(){
const user=await getFreshUser();
if(!user)return;
$('customerTicketList').innerHTML='<div class="muted">Loading tickets...</div>';
const {data,error}=await db.from('support_tickets').select('*').eq('user_id',user.id).order('created_at',{ascending:false});
if(error){
$('customerTicketList').textContent='Tickets load nahi hue: '+error.message;
return;
}
if(!data?.length){
$('customerTicketList').innerHTML='<div class="empty">Abhi koi ticket nahi hai. Upar form se naya ticket banayein.</div>';
return;
}
$('customerTicketList').innerHTML=data.map(t=>`
<div class="support-ticket" onclick="openCustomerTicket(${Number(t.id)})">
<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
<b>#${Number(t.id)} — ${escapeHtml(t.subject)}</b>
<span class="support-status ${supportStatusClass(t.status)}">${escapeHtml(t.status)}</span>
</div>
<div class="muted">${escapeHtml(t.category||'General')} · ${new Date(t.created_at).toLocaleString('en-IN')}</div>
</div>`).join('');
}

async function createSupportTicket(event){
event.preventDefault();
const user=await getFreshUser();
if(!user){notify('Please login first');return;}
const subject=$('supportSubject').value.trim();
const category=$('supportCategory').value;
const message=$('supportFirstMessage').value.trim();
if(!subject||!message)return;
const btn=$('createTicketBtn');
btn.disabled=true;btn.textContent='Creating...';
try{
const {data:ticket,error}=await db.from('support_tickets').insert({
user_id:user.id,subject,category,status:'Pending'
}).select().single();
if(error)throw error;
const {error:messageError}=await db.from('support_messages').insert({
ticket_id:ticket.id,user_id:user.id,sender_role:'customer',message
});
if(messageError)throw messageError;
$('supportCreateForm').reset();
notify('Support ticket created!');
await loadCustomerTickets();
await openCustomerTicket(ticket.id);
}catch(error){
notify('Ticket create failed: '+error.message);
}finally{
btn.disabled=false;btn.textContent='Create Ticket';
}
}

async function openCustomerTicket(ticketId){
const user=await getFreshUser();
if(!user)return;
const {data:ticket,error}=await db.from('support_tickets').select('*').eq('id',ticketId).eq('user_id',user.id).maybeSingle();
if(error||!ticket){notify('Ticket nahi mila');return;}
customerSelectedTicket=ticket.id;
$('supportCreateBox').classList.add('hidden');
$('customerTicketArea').classList.add('hidden');
$('customerChatBox').classList.remove('hidden');
$('customerChatTitle').textContent='#'+ticket.id+' — '+ticket.subject+' ('+ticket.status+')';
await loadCustomerMessages(ticket.id);
}

async function loadCustomerMessages(ticketId){
const user=await getFreshUser();
if(!user||customerSelectedTicket!==ticketId)return;
const {data:ticket}=await db.from('support_tickets').select('id').eq('id',ticketId).eq('user_id',user.id).maybeSingle();
if(!ticket)return;
const {data,error}=await db.from('support_messages').select('*').eq('ticket_id',ticketId).order('created_at',{ascending:true});
if(error){$('customerMessages').textContent=error.message;return;}
$('customerMessages').innerHTML=(data||[]).map(m=>`
<div class="support-msg ${m.sender_role==='admin'?'support-admin':'support-customer'}">
<b>${m.sender_role==='admin'?'SUPER MART Support':'You'}</b>
<div>${escapeHtml(m.message)}</div>
<div class="support-meta">${new Date(m.created_at).toLocaleString('en-IN')}</div>
</div>`).join('')||'<div class="muted">No messages yet.</div>';
$('customerMessages').scrollTop=$('customerMessages').scrollHeight;
}

async function sendCustomerSupportMessage(event){
event.preventDefault();
const user=await getFreshUser();
const ticketId=customerSelectedTicket;
const message=$('customerReply').value.trim();
if(!user||!ticketId||!message)return;
const btn=$('customerReplyBtn');
btn.disabled=true;
try{
const {data:ticket,error:ticketError}=await db.from('support_tickets').select('id').eq('id',ticketId).eq('user_id',user.id).maybeSingle();
if(ticketError)throw ticketError;
if(!ticket)throw new Error('Ticket access denied');
const {error}=await db.from('support_messages').insert({
ticket_id:ticketId,user_id:user.id,sender_role:'customer',message
});
if(error)throw error;
$('customerReply').value='';
await loadCustomerMessages(ticketId);
notify('Message sent');
}catch(error){notify(error.message||'Message send nahi hua');}
finally{btn.disabled=false;}
}

function backToTickets(){
customerSelectedTicket=null;
$('customerChatBox').classList.add('hidden');
$('supportCreateBox').classList.remove('hidden');
$('customerTicketArea').classList.remove('hidden');
loadCustomerTickets();
}

/* ADMIN SECURITY */
async function requireAdmin(){
const user=await getFreshUser();
if(!user){
notify('Admin login required');
if(adminRoute)showAdminLogin('Please login as admin.');
else openAuth();
return false;
}
if(!currentProfile||currentProfile.id!==user.id)await loadProfile(user.id);
if(currentUser?.id!==user.id||currentProfile?.role!=='admin'){
notify('Access denied: Admin only');
return false;
}
return true;
}
async function openAdmin(){
if(!await requireAdmin())return;
if(adminRoute)$('adminLoginPage').classList.add('hidden');
openModal('adminModal');
await loadAdminDashboard();
}
function activateAdminMenu(button){
document.querySelectorAll('.admin-menu button').forEach(b=>b.classList.remove('active'));
if(button)button.classList.add('active');
}
function showAdminTab(tab,button){
document.querySelectorAll('#adminModal .admin-main section').forEach(section=>section.classList.add('hidden'));
$(tab).classList.remove('hidden');
if(button)activateAdminMenu(button);
if(tab==='adminOverview')loadAdminDashboard();
if(tab==='adminOrders')loadAdminOrders();
if(tab==='adminCustomers')loadAdminCustomers();
if(tab==='adminProducts')loadAdminProducts();
if(tab==='adminCategories')loadAdminCategories();
if(tab==='adminCoupons')loadAdminCoupons();
if(tab==='adminReports')loadAdminReports();
if(tab==='adminSupport')loadAdminSupportTickets();
}
async function adminRefresh(){
if(!await requireAdmin())return;
const active=document.querySelector('#adminModal .admin-main section:not(.hidden)');
if(active?.id==='adminSupport')await loadAdminSupportTickets();
else await loadAdminDashboard();
notify('Dashboard refreshed');
}

/* ADMIN SUPPORT */
async function loadAdminSupportTickets(){
if(!await requireAdmin())return;
$('adminSupportTicketList').innerHTML='<div class="muted">Loading tickets...</div>';
const {data,error}=await db.from('support_tickets').select('*').order('created_at',{ascending:false});
if(error){
$('adminSupportTicketList').textContent='Tickets load nahi hue: '+error.message;
return;
}
if(!data?.length){
$('adminSupportTicketList').innerHTML='<div class="empty">No support tickets yet.</div>';
return;
}
$('adminSupportTicketList').innerHTML=data.map(t=>`
<div class="support-ticket" onclick="openAdminSupportTicket(${Number(t.id)})">
<div style="display:flex;justify-content:space-between;gap:7px">
<b>#${Number(t.id)} ${escapeHtml(t.subject)}</b>
<span class="support-status ${supportStatusClass(t.status)}">${escapeHtml(t.status)}</span>
</div>
<div class="muted">${escapeHtml(t.category||'General')}</div>
<div class="support-meta">Customer ID: ${escapeHtml(t.user_id)}<br>${new Date(t.created_at).toLocaleString('en-IN')}</div>
</div>`).join('');
if(adminSelectedTicket&&!data.some(t=>Number(t.id)===Number(adminSelectedTicket))){
adminSelectedTicket=null;
resetAdminSupportChat();
}
}

function resetAdminSupportChat(){
$('adminSupportChatTitle').textContent='Select a ticket';
$('adminSupportMessages').textContent='Choose a customer ticket to view messages.';
$('adminSupportStatus').disabled=true;
$('adminSupportReply').disabled=true;
$('adminSupportSendBtn').disabled=true;
}

async function openAdminSupportTicket(ticketId){
if(!await requireAdmin())return;
const {data:ticket,error}=await db.from('support_tickets').select('*').eq('id',ticketId).maybeSingle();
if(error||!ticket){notify('Ticket not found');return;}
adminSelectedTicket=ticket.id;
$('adminSupportChatTitle').textContent='#'+ticket.id+' — '+ticket.subject;
$('adminSupportStatus').value=ticket.status||'Pending';
$('adminSupportStatus').disabled=false;
$('adminSupportReply').disabled=false;
$('adminSupportSendBtn').disabled=false;
await loadAdminSupportMessages(ticket.id);
}

async function loadAdminSupportMessages(ticketId){
if(!await requireAdmin())return;
if(Number(adminSelectedTicket)!==Number(ticketId))return;
const {data,error}=await db.from('support_messages').select('*').eq('ticket_id',ticketId).order('created_at',{ascending:true});
if(error){$('adminSupportMessages').textContent=error.message;return;}
$('adminSupportMessages').innerHTML=(data||[]).map(m=>`
<div class="support-msg ${m.sender_role==='admin'?'support-admin':'support-customer'}">
<b>${m.sender_role==='admin'?'SUPER MART Admin':'Customer'}</b>
<div>${escapeHtml(m.message)}</div>
<div class="support-meta">${new Date(m.created_at).toLocaleString('en-IN')}</div>
</div>`).join('')||'<div class="muted">No messages yet.</div>';
$('adminSupportMessages').scrollTop=$('adminSupportMessages').scrollHeight;
}

async function sendAdminSupportMessage(event){
event.preventDefault();
if(!await requireAdmin())return;
const ticketId=adminSelectedTicket;
const message=$('adminSupportReply').value.trim();
if(!ticketId||!message)return;
const btn=$('adminSupportSendBtn');
btn.disabled=true;
try{
const {error}=await db.from('support_messages').insert({
ticket_id:ticketId,user_id:currentUser.id,sender_role:'admin',message
});
if(error)throw error;
$('adminSupportReply').value='';
await loadAdminSupportMessages(ticketId);
notify('Reply sent to customer');
}catch(error){notify('Reply failed: '+error.message);}
finally{btn.disabled=false;}
}

async function updateSupportStatus(){
if(!await requireAdmin())return;
const ticketId=adminSelectedTicket;
if(!ticketId)return;
const status=$('adminSupportStatus').value;
const {error}=await db.from('support_tickets').update({
status,updated_at:new Date().toISOString()
}).eq('id',ticketId);
if(error){notify('Status update failed: '+error.message);return;}
$('adminSupportChatTitle').textContent=$('adminSupportChatTitle').textContent.split(' (')[0]+' ('+status+')';
notify('Ticket status updated');
await loadAdminSupportTickets();
}

/* ADMIN DASHBOARD */
async function loadAdminDashboard(){
if(!await requireAdmin())return;
const [ordersResult,productsResult]=await Promise.all([
 db.from('orders').select('id,total,status,order_items(quantity,price,subtotal,cost_price)'),
 db.from('products').select('id,stock').eq('category','Clothes')
]);
if(ordersResult.error||productsResult.error){
 notify('Dashboard data load nahi hua: '+(ordersResult.error?.message||productsResult.error?.message||'Unknown error'));
 return;
}
const orders=ordersResult.data||[];
const activeOrders=orders.filter(o=>String(o.status||'Pending').toLowerCase()!=='cancelled');
const totalSales=activeOrders.reduce((sum,o)=>sum+Number(o.total||0),0);
const netProfit=activeOrders.reduce((sum,o)=>{
 const costTotal=(o.order_items||[]).reduce((itemSum,item)=>{
  return itemSum+(Number(item.cost_price||0)*Number(item.quantity||0));
 },0);
 // Use the final order total so coupon discounts are reflected in realized profit.
 return sum+Number(o.total||0)-costTotal;
},0);
const lowStock=(productsResult.data||[]).filter(p=>Number(p.stock||0)<=5).length;
$('statSales').textContent=money(totalSales);
$('statProfit').textContent=money(netProfit);
$('statOrders').textContent=orders.length;
$('statLowStock').textContent=lowStock;
await loadAdminRecentOrders();
}
async function loadAdminRecentOrders(){
if(!await requireAdmin())return;
const {data,error}=await db.from('orders').select('id,customer_name,total,status,created_at').order('created_at',{ascending:false}).limit(5);
if(error){$('adminRecentOrders').textContent=error.message;return;}
$('adminRecentOrders').innerHTML=`<table class="admin-table">
<thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
<tbody>${(data||[]).map(o=>`<tr>
<td>#${escapeHtml(o.id)}<br><small>${new Date(o.created_at).toLocaleDateString('en-IN')}</small></td>
<td>${escapeHtml(o.customer_name||'Customer')}</td><td>${money(o.total)}</td>
<td><span class="admin-status">${escapeHtml(o.status||'Pending')}</span></td>
</tr>`).join('')}</tbody></table>`;
}

/* ADMIN PRODUCTS */
async function loadAdminProducts(){
if(!await requireAdmin())return;
const {data,error}=await db.from('products').select('*').eq('category','Clothes').order('created_at',{ascending:false});
if(error){$('adminProductList').textContent=error.message;return;}
$('adminProductList').innerHTML=`<table class="admin-table">
<thead><tr><th>Name</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead>
<tbody>${(data||[]).map(p=>`<tr>
<td>${escapeHtml(p.name)}</td><td>${money(p.price)}</td><td>${Number(p.stock||0)}</td>
<td><div class="admin-action">
<button class="secondary" onclick="editProduct(${p.id})">Edit</button>
<button class="danger" onclick="deleteProduct(${p.id})">Delete</button>
</div></td></tr>`).join('')}</tbody></table>`;
}
function resetProductForm(){
$('productForm').reset();$('editProductId').value='';$('saveProductBtn').textContent='Add Product';$('pStock').value=10;
}
async function editProduct(id){
if(!await requireAdmin())return;
const {data,error}=await db.from('products').select('*').eq('id',id).single();
if(error||!data){notify(error?.message||'Product not found');return;}
$('editProductId').value=data.id;
$('pName').value=data.name||'';
$('pCategory').value=data.category||'';
$('pPrice').value=data.price||0;
$('pOldPrice').value=data.old_price||'';
$('pStock').value=data.stock||0;
$('pEmoji').value=data.emoji||'';
$('pImage').value=data.image_url||'';
$('pDescription').value=data.description||'';
$('saveProductBtn').textContent='Update Product';
$('adminProducts').scrollIntoView({behavior:'smooth'});
}
$('productForm').addEventListener('submit',async event=>{
event.preventDefault();
if(!await requireAdmin())return;
const id=$('editProductId').value;
const product={
name:$('pName').value.trim(),category:'Clothes',
price:Number($('pPrice').value),old_price:Number($('pOldPrice').value)||null,
stock:Number($('pStock').value),cost_price:Number($('pCostPrice').value),emoji:$('pEmoji').value.trim()||'🛍️',
image_url:$('pImage').value.trim()||null,
description:$('pDescription').value.trim(),active:true
};
try{
const result=id?await db.from('products').update(product).eq('id',id):await db.from('products').insert(product);
if(result.error)throw result.error;
notify(id?'Product updated':'Product added');
resetProductForm();
await loadProducts();await loadAdminProducts();await loadAdminDashboard();
}catch(error){notify(error.message||'Product save failed');}
});
async function deleteProduct(id){
if(!await requireAdmin())return;
if(!confirm('Delete this product?'))return;
const {error}=await db.from('products').delete().eq('id',id);
if(error){notify(error.message);return;}
notify('Product deleted');
await loadProducts();await loadAdminProducts();await loadAdminDashboard();
}

/* ADMIN CATEGORIES */
async function loadAdminCategories(){
if(!await requireAdmin())return;
categories=[{name:'Clothes'}];
$('adminCategoryList').innerHTML='<div class="admin-table"><b>Clothes</b><p class="muted">Other categories are hidden and preserved for future use.</p></div>';
$('categoryOptions').innerHTML='<option value="Clothes">';
$('categoryFilter').innerHTML='<option value="Clothes">Clothes</option>';
}
async function addCategory(){notify('Only Clothes category is enabled right now.');}
async function deleteCategory(){notify('Clothes category is locked.');}

/* ADMIN ORDERS */
const ORDER_STATUSES=['Pending','Processing','Shipped','Out for Delivery','Delivered','Cancelled'];
let adminOrdersCache=[];

async function loadAdminOrders(){
if(!await requireAdmin())return;
$('adminOrderList').innerHTML='<div class="empty">Loading orders...</div>';
const {data,error}=await db.from('orders').select('*,order_items(*)').order('created_at',{ascending:false});
if(error){$('adminOrderList').textContent='Orders load nahi hue: '+error.message;return;}
adminOrdersCache=data||[];
renderAdminOrders();
}

function renderAdminOrders(){
const query=($('adminOrderSearch')?.value||'').trim().toLowerCase();
const statusFilter=$('adminOrderStatusFilter')?.value||'all';
const filtered=adminOrdersCache.filter(o=>{
 const address=(o.address&&typeof o.address==='object')?o.address:{};
 const searchText=[
  o.id,o.customer_name,o.phone,address.name,address.phone,
  address.address,address.city,address.pin,address.pincode,o.user_id
 ].join(' ').toLowerCase();
 const status=String(o.status||'Pending');
 return (!query||searchText.includes(query))&&(statusFilter==='all'||status===statusFilter);
});
if(!filtered.length){
 $('adminOrderList').innerHTML='<div class="empty">No matching orders found.</div>';
 return;
}
$('adminOrderList').innerHTML=`<table class="admin-table">
<thead><tr><th>Order Details</th><th>Customer & Address</th><th>Items</th><th>Total</th><th>Status</th><th>Tracking Note</th><th>Action</th></tr></thead>
<tbody>${filtered.map(o=>{
 const address=(o.address&&typeof o.address==='object')?o.address:{};
 const fullAddress=[address.address,address.city,address.pin||address.pincode].filter(Boolean).join(', ');
 return `<tr>
 <td><b>#${escapeHtml(o.id)}</b><br><small>${new Date(o.created_at).toLocaleString('en-IN')}</small></td>
 <td><b>${escapeHtml(o.customer_name||address.name||'Customer')}</b><br>${escapeHtml(o.phone||address.phone||'')}<br>${escapeHtml(fullAddress||'Address not available')}</td>
 <td>${(o.order_items||[]).map(item=>`${escapeHtml(item.product_name||item.name||'Product')} × ${Number(item.quantity||1)}`).join('<br>')}</td>
 <td>${money(o.total)}</td>
 <td><select class="admin-status-select" id="status-${Number(o.id)}">${ORDER_STATUSES.map(st=>`<option value="${st}" ${String(o.status||'Pending')===st?'selected':''}>${st}</option>`).join('')}</select></td>
 <td><input class="admin-note" id="note-${Number(o.id)}" value="${escapeHtml(o.tracking_note||'')}" placeholder="Tracking update"></td>
 <td><button onclick="updateOrderStatus(${Number(o.id)})">Save</button></td>
 </tr>`;
 }).join('')}</tbody></table>`;
}
async function updateOrderStatus(id){
if(!await requireAdmin())return;
const status=$('status-'+id).value;
const trackingNote=$('note-'+id).value.trim();
const {error}=await db.from('orders').update({status,tracking_note:trackingNote,updated_at:new Date().toISOString()}).eq('id',id);
if(error){notify('Update failed: '+error.message);return;}
notify('Order status and tracking updated');
await loadAdminOrders();await loadAdminRecentOrders();await loadAdminReports();
}

/* ADMIN CUSTOMERS */
async function loadAdminCustomers(){
if(!await requireAdmin())return;
const {data,error}=await db.from('profiles').select('*').order('created_at',{ascending:false});
if(error){$('adminCustomerList').textContent=error.message;return;}
$('adminCustomerList').innerHTML=`<table class="admin-table">
<thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
<tbody>${(data||[]).map(c=>`<tr><td>${escapeHtml(c.name||'Customer')}</td><td>${escapeHtml(c.email||'')}</td><td>${escapeHtml(c.role||'customer')}</td></tr>`).join('')}</tbody></table>`;
}

/* ADMIN COUPONS */
async function loadAdminCoupons(){
if(!await requireAdmin())return;
const {data,error}=await db.from('coupons').select('*').order('code');
if(error){$('adminCouponList').textContent=error.message;return;}
$('adminCouponList').innerHTML=`<table class="admin-table">
<thead><tr><th>Code</th><th>Discount</th><th>Status</th><th>Action</th></tr></thead>
<tbody>${(data||[]).map(c=>`<tr><td>${escapeHtml(c.code)}</td><td>${money(c.discount)}</td><td>${c.active?'Active':'Inactive'}</td><td><button class="danger" onclick="deleteCoupon(${c.id})">Delete</button></td></tr>`).join('')}</tbody></table>`;
}
async function addCoupon(){
if(!await requireAdmin())return;
const code=$('couponCodeAdmin').value.trim().toUpperCase();
const discount=Number($('couponDiscountAdmin').value);
if(!code||discount<=0)return notify('Enter valid coupon details');
const {error}=await db.from('coupons').insert({code,discount,active:true});
if(error){notify(error.message);return;}
$('couponCodeAdmin').value='';$('couponDiscountAdmin').value='';
notify('Coupon added');await loadAdminCoupons();
}
async function deleteCoupon(id){
if(!await requireAdmin())return;
if(!confirm('Delete this coupon?'))return;
const {error}=await db.from('coupons').delete().eq('id',id);
if(error){notify(error.message);return;}
notify('Coupon deleted');await loadAdminCoupons();
}

/* SALES REPORTS */
async function loadAdminReports(){
if(!await requireAdmin())return;
const {data,error}=await db.from('orders').select('id,total,status,created_at').order('created_at',{ascending:false});
if(error){$('adminReportContent').textContent=error.message;return;}
const orders=data||[];
const total=orders.length;
const revenue=orders.filter(o=>String(o.status||'').toLowerCase()!=='cancelled').reduce((s,o)=>s+Number(o.total||0),0);
const counts={};
ORDER_STATUSES.forEach(s=>counts[s]=0);
orders.forEach(o=>{const status=o.status||'Pending';counts[status]=(counts[status]||0)+1;});
$('adminReportContent').innerHTML=`
<div class="admin-cards">
<div class="admin-card"><small>Total Orders</small><strong>${total}</strong></div>
<div class="admin-card"><small>Sales Value (excluding cancelled)</small><strong>${money(revenue)}</strong></div>
<div class="admin-card"><small>Delivered</small><strong>${counts.Delivered||0}</strong></div>
<div class="admin-card"><small>Cancelled</small><strong>${counts.Cancelled||0}</strong></div>
</div>
<div class="admin-content"><h3>Order Status Report</h3>
${ORDER_STATUSES.map(status=>{
const count=counts[status]||0;
const percent=total?Math.round(count/total*100):0;
return `<div style="margin:14px 0">
<div style="display:flex;justify-content:space-between;gap:8px"><b>${status}</b><span>${count} orders (${percent}%)</span></div>
<div class="admin-bar"><span style="width:${percent}%"></span></div>
</div>`;
}).join('')}</div>
<div class="admin-content"><h3>Recent Sales</h3><div class="table-wrap">
<table class="admin-table"><thead><tr><th>Order ID</th><th>Date</th><th>Amount</th><th>Status</th></tr></thead>
<tbody>${orders.slice(0,20).map(o=>`<tr><td>#${escapeHtml(o.id)}</td><td>${new Date(o.created_at).toLocaleDateString('en-IN')}</td><td>${money(o.total)}</td><td>${escapeHtml(o.status||'Pending')}</td></tr>`).join('')}</tbody></table>
</div></div>`;
}

$('passwordRecoveryForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const password=$('newPassword').value;
 const confirm=$('confirmNewPassword').value;
 if(password.length<6){notify('Password must be at least 6 characters');return;}
 if(password!==confirm){notify('Passwords do not match');return;}
 const button=e.submitter; if(button){button.disabled=true;button.textContent='Updating...';}
 try{const {error}=await db.auth.updateUser({password});if(error)throw error;closeModal('passwordRecoveryModal');$('passwordRecoveryForm').reset();notify('Password updated successfully. You can now sign in.');}
 catch(err){notify(err.message||'Password update failed');}
 finally{if(button){button.disabled=false;button.textContent='Update Password';}}
});

/* AUTH STATE CHANGE */
db.auth.onAuthStateChange((event,session)=>{
if(event==='PASSWORD_RECOVERY'){openModal('passwordRecoveryModal');}
const newUser=session?.user||null;
const oldId=currentUser?.id||null;
const newId=newUser?.id||null;
if(oldId!==newId){
authGeneration++;ordersGeneration++;profileGeneration++;
currentProfile=null;
}
currentUser=newUser;
updateAccountButton();
if(newUser){
const userId=newUser.id;
const generation=authGeneration;
setTimeout(async()=>{
if(generation!==authGeneration||currentUser?.id!==userId)return;
try{await loadProfile(userId);updateAccountButton();}
catch(error){console.warn('Profile refresh:',error);}
},0);
}else{
currentProfile=null;
}
});


async function applyPublicStoreMode(){
 const gate=$('storeModeGate');
 const {data,error}=await db.from('store_settings').select('website_mode,maintenance_message').limit(1).maybeSingle();
 if(error){console.warn('Store mode check failed:',error.message);return;}
 const mode=String(data?.website_mode||'public').toLowerCase();
 if(mode==='public'){gate.style.display='none';return;}
 document.querySelectorAll('body > header, body > nav, body > section.hero, body > main, body > footer, #aiChatButton, #aiChatBox').forEach(el=>el.style.display='none');
 $('storeGateTitle').textContent=mode==='maintenance'?'We are under maintenance':mode==='private'?'Store is private':'Store is currently offline';
 $('storeGateMessage').textContent=data?.maintenance_message||'SUPER MART is temporarily unavailable. Please visit again soon.';
 gate.style.display='grid';
}


// Revalidate when the visitor returns online or switches back to the tab.
window.addEventListener('online',()=>loadProducts());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)loadProducts();});

/* INITIAL LOAD */
async function init(){
$('year').textContent=new Date().getFullYear();
$('deliveryPin').value=localStorage.getItem('supermart_delivery_pin')||'';
saveWishlist();
renderCart();
// Customer storefront paints cached products immediately, without waiting for auth/profile requests.
if(!adminRoute){loadProducts();}
await loadSession();

if(adminRoute){
if(currentUser){
await loadProfile(currentUser.id);
if(currentProfile?.role==='admin'){
$('adminLoginPage').classList.add('hidden');
await openAdmin();
}else{
showAdminLogin('This account does not have admin access.');
}
}else{
showAdminLogin();
}
return;
}
await loadCategories();
}
init();