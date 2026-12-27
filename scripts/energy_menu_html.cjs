// Writes the top menu into a page as plain HTML, from the list in energy-menu.js, between <!-- energy-menu --> and <!-- /energy-menu -->.
// node scripts/energy_menu_html.cjs map.html     puts it first in that page's body, or renews it there
// node scripts/energy_menu_html.cjs              renews every page that has it
// node scripts/energy_menu_html.cjs --check      changes nothing; fails when a page has an older menu
const fs = require('node:fs'), path = require('node:path'), { html, FIRST } = require('../energy-menu.js');
const root = path.join(__dirname, '..'), args = process.argv.slice(2), check = args.includes('--check'), named = args.filter(a => a !== '--check');
const FROM = '<!-- energy-menu -->', TO = '<!-- /energy-menu -->';
const pages = named.length ? named : fs.readdirSync(root).filter(f => f.endsWith('.html') && fs.readFileSync(path.join(root, f), 'utf8').includes(FROM));
let old = 0;
for (const page of pages) {
  const file = path.join(root, page), was = fs.readFileSync(file, 'utf8'), eol = was.includes('\r\n') ? '\r\n' : '\n', block = (FROM + '\n' + html(page) + '\n' + TO).split('\n').join(eol);
  const a = was.indexOf(FROM), b = was.indexOf(TO), body = was.indexOf('<body'), start = was.indexOf('>', body) + 1; let now;
  if (a >= 0 && b > a) now = was.slice(0, a) + block + was.slice(b + TO.length); else if (body >= 0 && start) now = was.slice(0, start) + eol + block + was.slice(start); else throw Error(page + ': no body');
  const line = now.indexOf('<meta charset="utf-8"'), after = now.indexOf('>', line) + 1; if (line < 0) throw Error(page + ': no <meta charset="utf-8">');
  now = now.split(FIRST).join(''); now = now.slice(0, after) + FIRST + now.slice(after);
  if (now === was) continue; old++;
  if (check) console.error(page + ': the menu is not the one in energy-menu.js. Run node scripts/energy_menu_html.cjs'); else { fs.writeFileSync(file, now); console.log('menu written: ' + page); }
}
if (check && old) process.exit(1); if (check) console.log('menu up to date in ' + pages.join(', '));
