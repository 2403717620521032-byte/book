(function () {
'use strict';
const app = document.getElementById('app');
const CATS = ['Fiction','Non-fiction','Education','Science','Biography','Children','Comics','Other'];
const CONDS = ['New','Good','Fair','Old'];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $ = (s, r) => (r || document).querySelector(s);

function fatal(msg) {
  app.innerHTML = '<div class="auth"><div class="card auth-card"><h1>⚠️ Setup needed</h1><p>' + msg + '</p></div></div>';
}
if (!window.supabase) { fatal('The Supabase library failed to load. Check your internet connection and reload.'); return; }
const C = window.CONFIG || {};
if (!C.SUPABASE_URL || /YOUR/.test(C.SUPABASE_URL) || !C.SUPABASE_ANON_KEY || /YOUR/.test(C.SUPABASE_ANON_KEY)) {
  fatal('Open <b>config.js</b> and paste your Supabase URL and key. See README.txt.'); return;
}
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);

let me = null, profile = null, timers = [], routeToken = 0, pageErrors = [];
const clearTimers = () => { timers.forEach(clearInterval); timers = []; };
function go(h) { if (location.hash === '#' + h) route(); else location.hash = h; }

async function rows(q) {
  const { data, error } = await q;
  if (error) { console.error(error); pageErrors.push(error.message || 'request failed'); return []; }
  return data || [];
}
async function profilesMap(ids) {
  ids = [...new Set(ids)].filter(Boolean); if (!ids.length) return {};
  const list = await rows(sb.from('profiles').select('id,name,city').in('id', ids));
  return Object.fromEntries(list.map(p => [p.id, p]));
}
async function booksMap(ids) {
  ids = [...new Set(ids)].filter(Boolean); if (!ids.length) return {};
  const list = await rows(sb.from('books').select('id,title,author,status').in('id', ids));
  return Object.fromEntries(list.map(b => [b.id, b]));
}
function showMsg(text, kind) {
  const el = $('#msg'); if (el) el.innerHTML = '<div class="alert ' + (kind || 'error') + '">' + esc(text) + '</div>';
}
function fmtTime(t) {
  return new Date(t).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

async function loadMe() {
  const { data } = await sb.auth.getSession();
  me = data && data.session ? data.session.user : null;
  profile = null;
  if (me) {
    let r = await sb.from('profiles').select('*').eq('id', me.id).maybeSingle();
    if (!r.data) { // self-heal: create the profile rows if they are missing
      const md = me.user_metadata || {};
      await sb.from('profiles').upsert({ id: me.id, name: md.name || 'User', city: md.city || null });
      await sb.from('private_phones').upsert({ id: me.id, phone: md.phone || '' });
      r = await sb.from('profiles').select('*').eq('id', me.id).maybeSingle();
    }
    profile = r.data || { id: me.id, name: (me.user_metadata && me.user_metadata.name) || 'User' };
  }
}

/* ---------------- Layout ---------------- */
async function shell(html) {
  let pend = 0, unread = 0;
  try {
    const a = await sb.from('swap_requests').select('id', { count: 'exact', head: true }).eq('owner_id', me.id).eq('status', 'pending');
    const b = await sb.from('messages').select('id', { count: 'exact', head: true }).eq('is_read', false).neq('sender_id', me.id);
    pend = a.count || 0; unread = b.count || 0;
  } catch (e) {}
  const badge = n => n ? '<span class="badge">' + n + '</span>' : '';
  const errHtml = pageErrors.length ? '<div class="alert error"><b>Database problem:</b> ' + esc([...new Set(pageErrors)].join(' | ')) +
    '<br><small>Run the latest supabase_setup.sql in the Supabase SQL Editor, then reload. <a href="#/diag">Run diagnostics</a></small></div>' : '';
  app.innerHTML =
    '<nav class="nav"><a class="brand" href="#/browse">📚 BookSwap</a><div class="links">' +
    '<a href="#/browse">Browse</a><a href="#/mybooks">My Books</a><a href="#/add">Add Book</a>' +
    '<a href="#/requests">Requests' + badge(pend) + '</a><a href="#/chat">Messages' + badge(unread) + '</a>' +
    '<a href="#/profile">Profile</a><a href="#" id="logout">Logout (' + esc(profile.name) + ')</a></div></nav>' +
    '<div class="container">' + errHtml + html + '</div>';
  $('#logout').onclick = async e => { e.preventDefault(); await sb.auth.signOut(); me = null; profile = null; go('/home'); };
}
function authPage(inner) {
  app.innerHTML = '<div class="auth"><form class="card auth-card" id="f" autocomplete="off">' + inner + '</form></div>';
}

/* ---------------- Home / landing page ---------------- */
function homePage() {
  const cta = me
    ? '<a class="lp-btn primary" href="#/browse">Go to my dashboard →</a>'
    : '<a class="lp-btn primary" href="#/register">Get started — it&rsquo;s free</a><a class="lp-btn ghost" href="#/login">I have an account</a>';
  const navBtns = me
    ? '<a class="lp-btn small primary" href="#/browse">Dashboard</a>'
    : '<a class="lp-btn small ghost" href="#/login">Login</a><a class="lp-btn small primary" href="#/register">Sign up</a>';
  const steps = [
    ['📖', 'Add your books', 'List the books you have finished and are happy to pass on.'],
    ['🔍', 'Find a book you want', 'Browse or search by title, author or category and see who owns it.'],
    ['🤝', 'Request a swap', 'Pick one of your books to offer. A private chat opens instantly.'],
    ['📱', 'Accept &amp; meet', 'Once accepted, both of you see each other&rsquo;s mobile number to arrange the exchange.']
  ];
  const feats = [
    ['💬', 'WhatsApp-style chat', 'Talk to the owner right after you send a request. Unread badges keep you updated.'],
    ['🔒', 'Private by design', 'Mobile numbers stay hidden until a swap is accepted. The database enforces it.'],
    ['🗂️', 'Search &amp; categories', 'Filter by fiction, science, education, comics and more.'],
    ['📍', 'Meet nearby readers', 'See the owner&rsquo;s city on every book so you can swap close to home.'],
    ['⚡', 'Accept in one tap', 'Owners accept or reject from the chat or the requests page.'],
    ['🆓', 'Free to use', 'No fees and no payments &mdash; just books changing hands.']
  ];
  app.innerHTML = `
  <div class="lp">
    <header class="lp-nav">
      <a class="lp-logo" href="#/home">📚 BookSwap</a>
      <nav class="lp-links">
        <button class="lp-link" data-scroll="how">How it works</button>
        <button class="lp-link" data-scroll="features">Features</button>
        ${navBtns}
      </nav>
    </header>

    <section class="lp-hero">
      <div class="lp-hero-text">
        <span class="lp-chip">📚 Community book exchange</span>
        <h1>Swap books.<br>Save money.<br><span>Meet readers.</span></h1>
        <p>Trade the books you&rsquo;ve already read for the ones you want next. Chat with the owner, agree on a swap and exchange numbers &mdash; all in one place.</p>
        <div class="lp-cta">${cta}</div>
        <div class="lp-trust"><span>✔ Free forever</span><span>✔ Private numbers</span><span>✔ Live chat</span></div>
      </div>
      <div class="lp-hero-art">
        <svg viewBox="0 0 420 340" class="lp-svg" role="img" aria-label="Two readers swapping books">
          <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd166"/><stop offset="1" stop-color="#ef8354"/></linearGradient>
          <linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9be7c4"/><stop offset="1" stop-color="#2ea88a"/></linearGradient></defs>
          <circle cx="210" cy="170" r="150" fill="rgba(255,255,255,.12)"/>
          <g transform="translate(40 150)">
            <rect x="0" y="100" width="130" height="28" rx="5" fill="#264653"/><rect x="8" y="72" width="118" height="28" rx="5" fill="url(#g1)"/>
            <rect x="14" y="44" width="106" height="28" rx="5" fill="#e76f51"/><rect x="22" y="16" width="92" height="28" rx="5" fill="#f4a261"/>
          </g>
          <g transform="translate(250 150)">
            <rect x="0" y="100" width="130" height="28" rx="5" fill="#1d3557"/><rect x="10" y="72" width="112" height="28" rx="5" fill="url(#g2)"/>
            <rect x="6" y="44" width="116" height="28" rx="5" fill="#457b9d"/><rect x="18" y="16" width="96" height="28" rx="5" fill="#a8dadc"/>
          </g>
          <path d="M150 120 C 190 60, 230 60, 270 120" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 12"/>
          <path d="M268 118 l-14 -4 m14 4 l-6 -14" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none"/>
          <path d="M270 80 C 230 140, 190 140, 150 80" fill="none" stroke="#25d366" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 12"/>
          <path d="M152 82 l14 4 m-14 -4 l6 14" stroke="#25d366" stroke-width="5" stroke-linecap="round" fill="none"/>
          <g><rect x="150" y="14" width="120" height="40" rx="14" fill="#fff"/><text x="210" y="39" text-anchor="middle" font-size="16" font-weight="700" fill="#075e54">Let&#39;s swap! 🤝</text></g>
        </svg>
      </div>
    </section>

    <section class="lp-strip">
      <div><b>4</b><span>simple steps</span></div><div><b>100%</b><span>free to use</span></div>
      <div><b>0</b><span>numbers shared until accepted</span></div><div><b>Live</b><span>chat with owners</span></div>
    </section>

    <section class="lp-section" id="how">
      <h2>How it works</h2><p class="lp-sub">From bookshelf to swapped in four steps</p>
      <div class="lp-steps">${steps.map((s, i) => `
        <div class="lp-step"><div class="lp-num">${i + 1}</div><div class="lp-ico">${s[0]}</div><h3>${s[1]}</h3><p>${s[2]}</p></div>`).join('')}
      </div>
    </section>

    <section class="lp-section alt" id="features">
      <h2>Everything you need to swap safely</h2><p class="lp-sub">Built for readers, simple enough for everyone</p>
      <div class="lp-feats">${feats.map(f => `
        <div class="lp-feat"><div class="lp-fico">${f[0]}</div><div><h3>${f[1]}</h3><p>${f[2]}</p></div></div>`).join('')}
      </div>
    </section>

    <section class="lp-section lp-demo">
      <div class="lp-demo-text">
        <h2>Chat first, share numbers later</h2>
        <p>Every request opens a private chat. When the owner taps <b>Accept</b>, a green bar reveals the other person&rsquo;s mobile number for both of you.</p>
        <div class="lp-cta">${me ? '' : '<a class="lp-btn primary" href="#/register">Create free account</a>'}</div>
      </div>
      <div class="lp-phone">
        <div class="lp-phone-head"><span class="lp-av">R</span><div><b>Ram</b><small>Atomic Habits ⇄ Wings of Fire</small></div></div>
        <div class="lp-phone-bar">📞 Swap accepted! Mobile number: +91 98765 43210</div>
        <div class="lp-phone-body">
          <div class="lp-b in">Hi! I&rsquo;d like to swap my book for yours.</div>
          <div class="lp-b out">Sounds good. Accepting now ✅</div>
          <div class="lp-b in">Great, can we meet this weekend?</div>
          <div class="lp-b out">Saturday evening works 👍</div>
        </div>
      </div>
    </section>

    <section class="lp-final">
      <h2>Ready to give your books a second life?</h2>
      <p>Join the exchange and find your next read.</p>
      <div class="lp-cta center">${cta}</div>
    </section>

    <footer class="lp-foot">© ${new Date().getFullYear()} BookSwap · Read more, spend less.</footer>
  </div>`;
  app.querySelectorAll('[data-scroll]').forEach(b => b.onclick = () => {
    const el = document.getElementById(b.dataset.scroll); if (el) el.scrollIntoView({ behavior: 'smooth' });
  });
}

/* ---------------- Login / Register ---------------- */
function loginPage() {
  authPage('<h1>📚 BookSwap</h1><p class="muted">Swap books with readers near you</p><div id="msg"></div>' +
    '<label>Email</label><input type="email" id="email" required autofocus>' +
    '<label>Password</label><input type="password" id="pw" required>' +
    '<button class="btn" type="submit">Login</button>' +
    '<p class="muted">New here? <a href="#/register">Create an account</a> · <a href="#/home">Home</a></p>');
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', e.target); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim().toLowerCase(), password: $('#pw').value });
    if (error) {
      let m = error.message;
      if (/invalid login/i.test(m)) m = 'Invalid email or password.';
      if (/not confirmed/i.test(m)) m = 'Email not confirmed. Confirm it from your inbox (or turn off "Confirm email" in Supabase).';
      showMsg(m); btn.disabled = false; return;
    }
    await loadMe(); go('/browse');
  };
}
function registerPage() {
  authPage('<h1>📚 Create account</h1><div id="msg"></div>' +
    '<label>Full name</label><input id="name" required>' +
    '<label>Email</label><input type="email" id="email" required>' +
    '<label>Mobile number <small>(shown only after a swap is accepted)</small></label><input id="phone" placeholder="+919876543210" required>' +
    '<label>City</label><input id="city" placeholder="e.g. Coimbatore" required>' +
    '<label>Password</label><input type="password" id="pw" minlength="6" required>' +
    '<label>Confirm password</label><input type="password" id="pw2" minlength="6" required>' +
    '<button class="btn" type="submit">Register</button>' +
    '<p class="muted">Already have an account? <a href="#/login">Login</a></p>');
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const name = $('#name').value.trim(), email = $('#email').value.trim().toLowerCase(),
          phone = $('#phone').value.replace(/[\s\-()]/g, ''), city = $('#city').value.trim(),
          pw = $('#pw').value, pw2 = $('#pw2').value;
    if (name.length < 2) return showMsg('Please enter your name.');
    if (!/^\+?[0-9]{7,15}$/.test(phone)) return showMsg('Enter a valid mobile number (7-15 digits).');
    if (!city) return showMsg('Please enter your city.');
    if (pw.length < 6) return showMsg('Password must be at least 6 characters.');
    if (pw !== pw2) return showMsg('Passwords do not match.');
    const btn = $('button', e.target); btn.disabled = true;
    const { data, error } = await sb.auth.signUp({ email, password: pw, options: { data: { name, phone, city } } });
    if (error) { showMsg(error.message); btn.disabled = false; return; }
    if (!data.session) {
      showMsg('Account created. Check your email to confirm it, then login.', 'ok'); btn.disabled = false; return;
    }
    await loadMe(); go('/browse');
  };
}

/* ---------------- Browse ---------------- */
let bq = '', bcat = '';
async function browsePage() {
  let qb = sb.from('books').select('*').eq('status', 'available').neq('user_id', me.id).order('id', { ascending: false });
  if (bcat) qb = qb.eq('category', bcat);
  const t = bq.replace(/[,()%*\\]/g, ' ').trim();
  if (t) qb = qb.or('title.ilike.%' + t + '%,author.ilike.%' + t + '%');
  const books = await rows(qb);
  const pm = await profilesMap(books.map(b => b.user_id));
  const cards = books.map(b => {
    const o = pm[b.user_id] || {};
    return '<div class="card book"><div class="card-tags"><span class="pill">' + esc(b.category) + '</span><span class="pill good">' + esc(b.book_condition) + '</span></div>' +
      '<h3>' + esc(b.title) + '</h3><p class="muted">by ' + esc(b.author) + '</p>' +
      '<p class="desc">' + esc((b.description || '').slice(0, 90)) + '</p>' +
      '<div class="owner-line">Owner: <strong>' + esc(o.name || '?') + '</strong>' + (o.city ? ' • ' + esc(o.city) : '') + '</div>' +
      '<a class="btn wide" href="#/request/' + b.id + '">Request Swap &amp; Chat</a></div>';
  }).join('');
  await shell('<h1 class="page-title">Browse Books to Swap</h1>' +
    '<p class="muted">Send a swap request to start a WhatsApp-style chat. Mobile numbers unlock after acceptance.</p>' +
    '<form class="searchbar" id="sf"><input id="q" placeholder="Search by title or author..." value="' + esc(bq) + '">' +
    '<select id="cat" style="max-width:180px;margin:0"><option value="">All categories</option>' +
    CATS.map(c => '<option' + (c === bcat ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>' +
    '<button class="btn">Search</button></form>' +
    '<div class="grid">' + (cards || '<p class="muted">No books found. Ask a friend to add some books!</p>') + '</div>');
  $('#sf').onsubmit = e => { e.preventDefault(); bq = $('#q').value; bcat = $('#cat').value; browsePage(); };
}

/* ---------------- My books / Add ---------------- */
async function myBooksPage() {
  const books = await rows(sb.from('books').select('*').eq('user_id', me.id).order('id', { ascending: false }));
  await shell('<h2>My books</h2><div class="grid">' + (books.map(b =>
    '<div class="card book"><div class="card-tags"><span class="pill">' + esc(b.category) + '</span><span class="pill good">' + esc(b.book_condition) + '</span></div>' +
    '<h3>' + esc(b.title) + '</h3><p class="muted">by ' + esc(b.author) + '</p>' +
    '<p><span class="tag ' + b.status + '">' + esc(b.status) + '</span></p>' +
    (b.status === 'available' ? '<a class="btn small" href="#/edit/' + b.id + '">Edit</a> <button class="btn danger small" data-del="' + b.id + '">Delete</button>' : '') + '</div>').join('') ||
    '<p class="muted">You haven\'t added any books yet. <a href="#/add">Add one</a>.</p>') + '</div>');
  app.querySelectorAll('[data-del]').forEach(btn => btn.onclick = async () => {
    if (!confirm('Delete this book?')) return;
    const { error } = await sb.from('books').delete().eq('id', btn.dataset.del);
    if (error) alert(error.message); else myBooksPage();
  });
}
async function addBookPage() {
  await shell('<div class="card form-card"><h2>Add a book to swap</h2><div id="msg"></div><form id="f">' +
    '<label>Title</label><input id="title" required maxlength="200"><label>Author</label><input id="author" required maxlength="150">' +
    '<label>Category</label><select id="category">' + CATS.map(c => '<option>' + c + '</option>').join('') + '</select>' +
    '<label>Condition</label><select id="cond">' + CONDS.map(c => '<option' + (c === 'Good' ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>' +
    '<label>Description</label><textarea id="desc" rows="3" maxlength="500"></textarea>' +
    '<button class="btn" type="submit">Add Book</button></form></div>');
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', e.target); btn.disabled = true;
    const { error } = await sb.from('books').insert({
      title: $('#title').value.trim(), author: $('#author').value.trim(), category: $('#category').value,
      book_condition: $('#cond').value, description: $('#desc').value.trim()
    });
    if (error) { showMsg(error.message); btn.disabled = false; } else go('/mybooks');
  };
}

/* ---------------- Edit book / Profile / Diagnostics ---------------- */
async function editBookPage(id) {
  const { data: b } = await sb.from('books').select('*').eq('id', id).eq('user_id', me.id).maybeSingle();
  if (!b || b.status !== 'available') { await shell('<div class="alert error">Book not found or already swapped.</div>'); return; }
  await shell('<div class="card form-card"><h2>Edit book</h2><div id="msg"></div><form id="f">' +
    '<label>Title</label><input id="title" required maxlength="200" value="' + esc(b.title) + '">' +
    '<label>Author</label><input id="author" required maxlength="150" value="' + esc(b.author) + '">' +
    '<label>Category</label><select id="category">' + CATS.map(c => '<option' + (c === b.category ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>' +
    '<label>Condition</label><select id="cond">' + CONDS.map(c => '<option' + (c === b.book_condition ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>' +
    '<label>Description</label><textarea id="desc" rows="3" maxlength="500">' + esc(b.description) + '</textarea>' +
    '<button class="btn" type="submit">Save changes</button> <a class="btn danger" href="#/mybooks">Cancel</a></form></div>');
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const { error } = await sb.from('books').update({
      title: $('#title').value.trim(), author: $('#author').value.trim(), category: $('#category').value,
      book_condition: $('#cond').value, description: $('#desc').value.trim()
    }).eq('id', id);
    if (error) showMsg(error.message); else go('/mybooks');
  };
}
async function profilePage() {
  const { data: ph } = await sb.from('private_phones').select('phone').eq('id', me.id).maybeSingle();
  await shell('<div class="card form-card"><h2>My profile</h2><div id="msg"></div><form id="f">' +
    '<label>Name</label><input id="name" required value="' + esc(profile.name) + '">' +
    '<label>City</label><input id="city" required value="' + esc(profile.city) + '">' +
    '<label>Mobile number <small>(shared only after a swap is accepted)</small></label><input id="phone" required value="' + esc(ph && ph.phone) + '">' +
    '<button class="btn" type="submit">Save profile</button></form></div>');
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const name = $('#name').value.trim(), city = $('#city').value.trim(), phone = $('#phone').value.replace(/[\s\-()]/g, '');
    if (!/^\+?[0-9]{7,15}$/.test(phone)) return showMsg('Enter a valid mobile number (7-15 digits).');
    const r1 = await sb.from('profiles').update({ name, city }).eq('id', me.id);
    const r2 = await sb.from('private_phones').upsert({ id: me.id, phone });
    if (r1.error || r2.error) return showMsg((r1.error || r2.error).message);
    await loadMe(); await profilePage(); showMsg('Profile updated.', 'ok');
  };
}
async function diagPage() {
  const line = (n, ok, m) => '<tr><td>' + esc(n) + '</td><td>' + (ok ? '✅ OK' : '❌ ' + esc(m)) + '</td></tr>';
  let out = '<tr><td>Logged in as</td><td>' + esc(me.email) + '</td></tr>';
  for (const t of ['profiles', 'private_phones', 'books', 'swap_requests', 'messages']) {
    const r = await sb.from(t).select('*').limit(1);
    out += line('table ' + t, !r.error, r.error && r.error.message);
  }
  const r = await sb.rpc('mark_read', { p_swap: 0 });
  out += line('function mark_read', !r.error, r.error && r.error.message);
  await shell('<div class="card"><h2>Diagnostics</h2><table class="diag">' + out + '</table>' +
    '<p class="muted">Any ❌ means the latest <b>supabase_setup.sql</b> has not been run (or failed). Run it again in the Supabase SQL Editor.</p></div>');
}

/* ---------------- Request swap ---------------- */
async function requestPage(bookId) {
  const { data: book } = await sb.from('books').select('*').eq('id', bookId).eq('status', 'available').maybeSingle();
  if (!book || book.user_id === me.id) { await shell('<div class="alert error">Book not available.</div>'); return; }
  const pm = await profilesMap([book.user_id]);
  const mine = await rows(sb.from('books').select('id,title,author').eq('user_id', me.id).eq('status', 'available'));
  await shell('<div class="card form-card"><h2>Request swap</h2>' +
    '<p>You want: <strong>' + esc(book.title) + '</strong> by ' + esc(book.author) + ' (owner: ' + esc((pm[book.user_id] || {}).name) + ')</p><div id="msg"></div>' +
    (mine.length ? '<form id="f"><label>Which of your books will you offer?</label><select id="off">' +
      mine.map(m => '<option value="' + m.id + '">' + esc(m.title) + ' — ' + esc(m.author) + '</option>').join('') +
      '</select><button class="btn">Send request &amp; open chat</button></form>'
      : '<div class="alert error">You need to <a href="#/add">add a book</a> first, so you have something to offer.</div>') + '</div>');
  const f = $('#f');
  if (f) f.onsubmit = async e => {
    e.preventDefault();
    const btn = $('button', f); btn.disabled = true;
    const { data, error } = await sb.rpc('create_swap', { p_book: book.id, p_offered: Number($('#off').value) });
    if (error) { showMsg(error.message); btn.disabled = false; } else go('/chat/' + data);
  };
}

/* ---------------- Requests ---------------- */
async function swapAction(act, id) {
  let r;
  if (act === 'accept') r = await sb.rpc('accept_swap', { p_id: id });
  else r = await sb.rpc('reject_swap', { p_id: id, p_cancel: act === 'cancel' });
  if (r.error) alert(r.error.message);
  route();
}
async function requestsPage() {
  const swaps = await rows(sb.from('swap_requests').select('*').order('id', { ascending: false }));
  const pm = await profilesMap(swaps.flatMap(s => [s.requester_id, s.owner_id]));
  const bm = await booksMap(swaps.flatMap(s => [s.book_id, s.offered_book_id]));
  const phones = Object.fromEntries((await rows(sb.from('private_phones').select('id,phone'))).map(p => [p.id, p.phone]));
  const t = (id, k) => esc((bm[id] || {})[k] || '?');
  const phoneLine = (uid, s) => (s.status === 'accepted' && phones[uid])
    ? '<div class="phone">📞 ' + esc((pm[uid] || {}).name) + ': <a href="tel:' + esc(phones[uid]) + '">' + esc(phones[uid]) + '</a></div>' : '';
  const recv = swaps.filter(s => s.owner_id === me.id), sent = swaps.filter(s => s.requester_id === me.id);
  await shell('<h2>Requests received</h2>' + (recv.map(s =>
    '<div class="card req"><div><strong>' + esc((pm[s.requester_id] || {}).name) + '</strong> wants your <strong>' + t(s.book_id, 'title') +
    '</strong> and offers <strong>' + t(s.offered_book_id, 'title') + '</strong> <span class="tag ' + s.status + '">' + s.status + '</span>' +
    phoneLine(s.requester_id, s) + '</div><div class="actions"><a class="btn small" href="#/chat/' + s.id + '">💬 Chat</a>' +
    (s.status === 'pending' ? '<button class="btn small ok" data-act="accept" data-id="' + s.id + '">Accept</button><button class="btn small danger" data-act="reject" data-id="' + s.id + '">Reject</button>' : '') +
    '</div></div>').join('') || '<p class="muted">No requests received yet.</p>') +
    '<h2>Requests sent</h2>' + (sent.map(s =>
    '<div class="card req"><div>You asked <strong>' + esc((pm[s.owner_id] || {}).name) + '</strong> for <strong>' + t(s.book_id, 'title') +
    '</strong> in exchange for <strong>' + t(s.offered_book_id, 'title') + '</strong> <span class="tag ' + s.status + '">' + s.status + '</span>' +
    phoneLine(s.owner_id, s) + '</div><div class="actions"><a class="btn small" href="#/chat/' + s.id + '">💬 Chat</a>' +
    (s.status === 'pending' ? '<button class="btn small danger" data-act="cancel" data-id="' + s.id + '">Cancel</button>' : '') +
    '</div></div>').join('') || '<p class="muted">You haven\'t sent any requests.</p>'));
  app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => swapAction(b.dataset.act, Number(b.dataset.id)));
}

/* ---------------- Chat (WhatsApp style) ---------------- */
async function loadChatList() {
  const swaps = await rows(sb.from('swap_requests').select('*'));
  const msgs = await rows(sb.from('messages').select('id,swap_id,sender_id,message,is_read').order('id', { ascending: false }).limit(500));
  const last = {}, unread = {};
  msgs.forEach(m => {
    if (!last[m.swap_id]) last[m.swap_id] = m;
    if (m.sender_id !== me.id && !m.is_read) unread[m.swap_id] = (unread[m.swap_id] || 0) + 1;
  });
  swaps.sort((a, b) => ((last[b.id] || {}).id || 0) - ((last[a.id] || {}).id || 0) || b.id - a.id);
  const otherId = s => s.requester_id === me.id ? s.owner_id : s.requester_id;
  const pm = await profilesMap(swaps.map(otherId));
  const bm = await booksMap(swaps.flatMap(s => [s.book_id, s.offered_book_id]));
  return { swaps, last, unread, pm, bm, otherId };
}
function chatListHtml(d, activeId) {
  return '<div class="chat-list-head">Chats</div>' + (d.swaps.map(s => {
    const o = d.pm[d.otherId(s)] || { name: '?' }, l = d.last[s.id], u = d.unread[s.id];
    return '<a class="chat-item' + (s.id === activeId ? ' active' : '') + '" href="#/chat/' + s.id + '">' +
      '<div class="avatar">' + esc(o.name.charAt(0).toUpperCase()) + '</div><div class="ci-body"><div class="ci-top"><strong>' + esc(o.name) + '</strong>' +
      (u && s.id !== activeId ? '<span class="badge">' + u + '</span>' : '') + '</div><div class="ci-book">' + esc((d.bm[s.book_id] || {}).title) + ' ⇄ ' + esc((d.bm[s.offered_book_id] || {}).title) +
      '</div><div class="ci-last">' + esc(l ? l.message.slice(0, 40) : '') + '</div></div><span class="dot ' + s.status + '" title="' + s.status + '"></span></a>';
  }).join('') || '<p class="muted pad">No chats yet. Request a swap to start chatting.</p>');
}
async function chatPage(activeId) {
  const token = routeToken;
  const d = await loadChatList();
  const active = d.swaps.find(s => s.id === activeId);
  const iAmOwner = active && active.owner_id === me.id;
  const other = active ? (d.pm[d.otherId(active)] || { name: '?' }) : null;
  let main;
  if (!active) {
    main = '<div class="chat-empty">💬<br>Select a chat to start messaging</div>';
  } else {
    main = '<div class="chat-head"><a class="back" href="#/chat">←</a><div class="avatar">' + esc(other.name.charAt(0).toUpperCase()) + '</div>' +
      '<div class="ch-info"><strong>' + esc(other.name) + '</strong><small>' + esc((d.bm[active.book_id] || {}).title) + ' ⇄ ' + esc((d.bm[active.offered_book_id] || {}).title) + ' · ' + active.status + '</small></div>' +
      '<div class="ch-actions">' + (iAmOwner && active.status === 'pending' ?
        '<button class="btn small ok" data-act="accept">Accept</button> <button class="btn small danger" data-act="reject">Reject</button>' : '') + '</div></div>' +
      '<div id="phoneBar" class="phone-bar" style="display:none"></div><div id="msgs" class="msgs"></div>' +
      (active.status === 'rejected' ? '<div class="closed">This request was declined/cancelled. Chat is closed.</div>' :
        '<form id="sendForm" class="composer" autocomplete="off"><input id="msgInput" placeholder="Type a message" maxlength="2000" required><button class="send" type="submit">➤</button></form>');
  }
  await shell('<div class="chat-wrap' + (active ? ' has-active' : '') + '"><aside class="chat-list" id="list">' + chatListHtml(d, activeId) + '</aside><section class="chat-main">' + main + '</section></div>');
  if (token !== routeToken) return;

  // keep the chat list fresh
  timers.push(setInterval(async () => {
    const nd = await loadChatList(); const el = $('#list'); if (el) el.innerHTML = chatListHtml(nd, activeId);
  }, 6000));
  if (!active) return;

  app.querySelectorAll('[data-act]').forEach(b => b.onclick = () => swapAction(b.dataset.act, active.id));
  const box = $('#msgs'), status = active.status;
  let lastId = 0, busy = false;

  if (status === 'accepted') {
    const { data } = await sb.from('private_phones').select('phone').eq('id', d.otherId(active)).maybeSingle();
    if (data && data.phone) {
      const bar = $('#phoneBar'); bar.style.display = 'block';
      bar.textContent = '📞 Swap accepted! ' + other.name + "'s mobile number: ";
      const a = document.createElement('a'); a.href = 'tel:' + data.phone; a.textContent = data.phone; bar.appendChild(a);
    }
  }
  function addBubble(m) {
    const div = document.createElement('div'); div.className = 'bubble ' + (m.sender_id === me.id ? 'out' : 'in');
    const t = document.createElement('div'); t.textContent = m.message;
    const s = document.createElement('span'); s.className = 'time'; s.textContent = fmtTime(m.created_at);
    div.append(t, s); box.appendChild(div);
  }
  async function poll() {
    if (busy || token !== routeToken) return; busy = true;
    try {
      const first = lastId === 0;
      const list = await rows(sb.from('messages').select('id,sender_id,message,created_at').eq('swap_id', active.id).gt('id', lastId).order('id'));
      if (token !== routeToken) return;
      const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
      list.forEach(m => { addBubble(m); lastId = Math.max(lastId, m.id); });
      if (list.length && (first || nearBottom)) box.scrollTop = box.scrollHeight;
      if (list.some(m => m.sender_id !== me.id)) sb.rpc('mark_read', { p_swap: active.id });
      const { data: s } = await sb.from('swap_requests').select('status').eq('id', active.id).maybeSingle();
      if (s && s.status !== status && token === routeToken) { route(); }
    } finally { busy = false; }
  }
  const form = $('#sendForm');
  if (form) form.onsubmit = async e => {
    e.preventDefault();
    const inp = $('#msgInput'), text = inp.value.trim(); if (!text) return;
    inp.value = '';
    const { error } = await sb.from('messages').insert({ swap_id: active.id, message: text });
    if (error) { alert(error.message); return; }
    await poll(); box.scrollTop = box.scrollHeight;
  };
  await poll();
  timers.push(setInterval(poll, 2500));
}

/* ---------------- Router ---------------- */
async function route() {
  clearTimers(); routeToken++; pageErrors = [];
  const parts = (location.hash.slice(1) || (me ? '/browse' : '/home')).split('/');
  const page = parts[1] || 'browse', arg = parts[2];
  const open = ['home', 'login', 'register'];
  if (!me && !open.includes(page)) { go('/home'); return; }
  if (me && (page === 'login' || page === 'register')) { go('/browse'); return; }
  try {
    switch (page) {
      case 'home': return homePage();
      case 'login': return loginPage();
      case 'register': return registerPage();
      case 'browse': return await browsePage();
      case 'mybooks': return await myBooksPage();
      case 'add': return await addBookPage();
      case 'edit': return await editBookPage(Number(arg));
      case 'profile': return await profilePage();
      case 'diag': return await diagPage();
      case 'request': return await requestPage(Number(arg));
      case 'requests': return await requestsPage();
      case 'chat': return await chatPage(arg ? Number(arg) : 0);
      default: go('/browse');
    }
  } catch (err) {
    console.error(err);
    app.innerHTML = '<div class="container"><div class="alert error">Something went wrong: ' + esc(err.message || err) + '</div><p><a href="#/browse">Back home</a></p></div>';
  }
}
window.addEventListener('hashchange', route);
loadMe().then(route);
})();
