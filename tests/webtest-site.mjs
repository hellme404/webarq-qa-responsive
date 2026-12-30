/* A small shop to record and play web tests on: login, a menu that closes on a phone, choices that load
 * later, a dialog, a link to a new tab, and a few things that are wrong on purpose (?broken=1). */

import http from 'node:http';

const PAGE = (title, body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>
<style>body{margin:0;font:16px system-ui;padding:0 16px 40px}header{display:flex;gap:16px;align-items:center;padding:12px 0}nav a{margin-right:12px}#burger{display:none}
label{display:block;margin:10px 0}input,select,button,textarea{font:inherit;padding:8px}.drop{position:relative;display:inline-block}.drop ul{display:none;position:absolute;top:100%;left:0;margin:0;padding:8px;background:#eee;list-style:none;white-space:nowrap}.drop:hover ul{display:block}
.off{position:absolute;opacity:0;width:0;height:0}#cover{position:fixed;inset:0;background:#0008}ul.items{padding:0;list-style:none}ul.items li{padding:6px 0}
@media(max-width:767px){#burger{display:inline-block}nav{display:none}nav.open{display:block}}</style></head><body>
<header><strong>Test shop</strong><button id="burger" aria-label="Menu" onclick="document.querySelector('nav').classList.toggle('open')">≡</button>
<nav><a href="/">Home</a><a href="/products">Products</a><a href="/account">Account</a><span class="drop"><a href="#more">More</a><ul><li><a href="/about">About us</a></li></ul></span></nav></header>
<main>${body}</main><script>${script}</script></body></html>`;

const LOGIN = `<h1>Log in</h1><form method="post" action="/login"><label>Email <input name="email" type="email"></label><label>Password <input name="password" type="password"></label>
<label><input type="checkbox" class="off" name="stay"><span>Keep me logged in</span></label><button>Log in</button></form>`;

const ORDER = `<h1>Order</h1><form id="f"><label>Search <input id="q" placeholder="Search products" autocomplete="off"></label><ul id="hints" class="items"></ul>
<label>Province <select name="province"><option value="">Choose</option><option value="31">Jakarta</option><option value="32">West Java</option></select></label>
<label>City <select name="city"><option value="">Choose</option></select></label>
<label>Note <textarea name="note"></textarea></label><div id="plain" onclick="this.textContent='Plain clicked'">Plain area</div>
<button type="button" id="buy">Order now</button> <a href="/about" target="_blank">Terms</a></form><div id="out"></div>`;
const ORDER_JS = `const $=(s)=>document.querySelector(s);
$('#q').addEventListener('keyup',()=>{const v=$('#q').value.toLowerCase();$('#hints').innerHTML='';if(v.length<3)return;setTimeout(()=>{$('#hints').innerHTML=['Red shirt','Red shoes','Blue shirt'].filter(x=>x.toLowerCase().includes(v)).map(x=>'<li role="option">'+x+'</li>').join('')},200)});
$('#hints').addEventListener('click',e=>{$('#q').value=e.target.textContent;$('#hints').innerHTML=''});
$('[name=province]').addEventListener('change',async()=>{const r=await fetch('/cities?p='+$('[name=province]').value);$('[name=city]').innerHTML='<option value="">Choose</option>'+(await r.json()).map(c=>'<option value="'+c[0]+'">'+c[1]+'</option>').join('')});
$('#buy').addEventListener('click',()=>{$('#out').innerHTML='<div role="dialog"><p>Order <b>received</b></p><button>Close</button></div>';$('#out button').onclick=()=>$('#out').innerHTML=''});`;

/** @returns {Promise<{url: string, close: () => void, logins: object[]}>} */
export function startShop() {
  const logins = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const html = (title, body, script, status = 200) => res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE(title, body, script));
    const broken = /broken=1/.test(req.headers.cookie || '');
    if (url.pathname === '/break' || url.pathname === '/mend') return res.writeHead(302, { location: '/', 'set-cookie': `broken=${url.pathname === '/break' ? 1 : 0}; Path=/` }).end();
    if (url.pathname === '/') return html('Home', `<h1>Welcome</h1><p>Prices from Rp<br>10.000</p><a href="/order">Start order</a>`, broken ? 'throw new Error("shop is broken")' : '');
    if (url.pathname === '/login' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      return req.on('end', () => {
        const f = new URLSearchParams(body);
        logins.push(Object.fromEntries(f));
        const ok = f.get('password') === 'shop-pass-1';
        res.writeHead(302, { location: ok ? '/account' : '/login?wrong=1', ...(ok && { 'set-cookie': 'who=ana; Path=/' }) }).end();
      });
    }
    if (url.pathname === '/login') return html('Log in', `${url.search ? '<p role="alert">Wrong password</p>' : ''}${LOGIN}`);
    if (url.pathname === '/account') return html('Account', /who=ana/.test(req.headers.cookie || '') ? '<h1>Hello Ana</h1><button onclick="setTimeout(()=>{document.querySelector(\'#late\').textContent=\'Saved\'},700)">Save</button><p id="late"></p>' : LOGIN);
    if (url.pathname === '/order') return html('Order', ORDER, ORDER_JS);
    if (url.pathname === '/cities') return setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(url.searchParams.get('p') === '32' ? [['3273', 'Bandung'], ['3276', 'Depok']] : [['3171', 'South Jakarta']])), 400);
    if (url.pathname === '/products') return html('Products', `<h1>Products</h1><ul class="items">${['Shirt', 'Shoes', 'Hat'].map((p) => `<li>${p} <button>Add</button></li>`).join('')}</ul><p>In cart: <b id="n">none</b></p>`, `document.querySelectorAll('.items button').forEach(b=>b.onclick=()=>document.querySelector('#n').textContent=b.parentElement.firstChild.data.trim())`);
    if (url.pathname === '/covered') return html('Covered', `<h1>Covered</h1><button>Pay</button><button disabled>Send</button><div id="cover" class="[&>*]:p-0">cookies</div>`);
    // A side menu that waits next to the screen on a phone, with a part in it that opens on its own.
    if (url.pathname === '/drawer') return html('Drawer', `<style>@media(max-width:767px){#side{position:fixed;inset:0;background:#fff;padding:60px 20px;transform:translateX(100%);transition:transform .3s}#side.open{transform:none}}@media(min-width:768px){#more-side{display:none}}</style>
<button id="more-side" aria-controls="side" aria-expanded="false">≡ All</button><div id="side"><form><label>Find <input name="find"></label><button>Go</button></form><button aria-controls="sub" aria-expanded="false" id="s">Company</button><div id="sub" hidden><a href="/about">Our story</a></div></div><p id="found"></p>`, `const $=(s)=>document.querySelector(s),side=$('#side'),small=matchMedia('(max-width:767px)').matches;
const set=(open)=>{side.classList.toggle('open',open);side.inert=small&&!open;$('#more-side').setAttribute('aria-expanded',open)};set(false);
$('#more-side').onclick=()=>set(!side.classList.contains('open'));$('#s').onclick=()=>{const s=$('#sub');s.hidden=!s.hidden;$('#s').setAttribute('aria-expanded',!s.hidden)};
$('form').onsubmit=(e)=>{e.preventDefault();$('#found').textContent='Found: '+$('[name=find]').value;set(false)}`);
    // Three of four related articles on a phone.
    if (url.pathname === '/related') return html('Related', '<style>@media(max-width:767px){.items li:nth-child(4){display:none}}</style><h1>Related</h1><ul class="items">' + ['First', 'Second', 'Third', 'Fourth'].map((x) => `<li><a href="/about?${x}">${x}</a></li>`).join('') + '</ul>');
    if (url.pathname === '/frame') return html('Frame', `<h1>Frame</h1><iframe src="/about" width="300" height="200"></iframe>`);
    // The eye button is used before typing; the form then puts the password in the address, and the next page repeats it everywhere.
    if (url.pathname === '/eye') return html('Eye', '<h1>Log in</h1><form action="/mirror"><label>Password <input name="password" type="password"></label><button type="button" onclick="document.querySelector(\'input\').type=\'text\'">Show</button> <button>Go</button></form>');
    if (url.pathname === '/mirror') return html('Mirror', '<h1>Mirror</h1><p id="p"></p><button>Pay</button><input id="cover" type="text">', "const p=new URLSearchParams(location.search).get('password');document.querySelector('#p').textContent='You typed '+p;document.querySelector('#cover').setAttribute('value',p);fetch('/fail'+location.search);throw new Error('bad password '+p)");
    // A message that is always there but see-through, and a text that appears once it is scrolled to.
    if (url.pathname === '/fade') return html('Fade', '<h1>Payment failed</h1><div style="position:fixed;top:4px;right:4px;opacity:0">Changes saved</div><button>Delete</button><div style="height:2500px"></div><h2 id="s" style="opacity:0;transition:opacity .3s">Our clients</h2>', "new IntersectionObserver((x)=>x[0].isIntersecting&&(document.querySelector('#s').style.opacity=1)).observe(document.querySelector('#s'))");
    // "I am not a robot", as the real ones are built in: a frame of another website, which tells the page.
    if (url.pathname === '/captcha') return html('Contact', `<h1>Contact</h1><label>Name <input name="name"></label><label>Topic <select name="topic"><option value="">Choose</option><option value="s">Sales</option></select></label><button id="send">Send</button><p id="msg"></p><iframe src="http://localhost:${server.address().port}/robot" style="position:absolute;left:20px;top:360px;width:200px;height:60px;border:1px solid"></iframe>`, "let human=false;addEventListener('message',(e)=>{if(e.data==='human')human=true});document.querySelector('#send').onclick=()=>document.querySelector('#msg').textContent=human?'Thank you '+document.querySelector('[name=name]').value+document.querySelector('[name=topic]').value:'Confirm that you are not a robot'");
    if (url.pathname === '/robot') return res.writeHead(200, { 'content-type': 'text/html' }).end('<body style="margin:0"><button style="width:200px;height:58px" onclick="if(event.isTrusted){this.textContent=\'OK\';parent.postMessage(\'human\',\'*\')}">I am not a robot</button>');
    if (url.pathname === '/about') return html('About', '<h1>About us</h1><p>We sell clothes.</p>');
    if (url.pathname === '/fail') return html('Fail', '<h1>Down</h1>', '', 500);
    return html('Not found', '<h1>Not found</h1>', '', 404);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ url: `http://127.0.0.1:${server.address().port}`, logins, close: () => (server.closeAllConnections(), server.close()) })));
}
