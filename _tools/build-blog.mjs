#!/usr/bin/env node
/* Builds the blog: one page per post (/blog/<slug>/ in English, /<lang>/blog/<slug>/ in the other languages),
   a plain-text Markdown copy beside each post, and an index and feed for every language that has posts.
   Called by build-locales.mjs, which also puts the posts in sitemap.xml; it can run on its own too:
     node _tools/build-blog.mjs          write the pages
     node _tools/build-blog.mjs --check  exit 1 if a page is out of date or a post is invalid
   Posts: _content/blog/<slug>.json (written in that language) and _content/blog/<lang>/<slug>.json (translations).
   Posts that are versions of each other share "group", the slug of the original; without it a post stands alone.
   Covers live in blog/img/<file> (16:9) and blog/img/og/<file> (1200×630). */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { marked, Renderer } from '../assets/vendor/marked.esm.js';
import { LANGS } from '../assets/i18n.js';
import { LOCALES } from './locales.mjs';
import { BLOG_TEXT } from './blog-langs.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://quickwebnotepad.com';
const SRC = ROOT + '_content/blog/';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const L = Object.fromEntries(Object.keys(LANGS).map((code) => {
  const t = BLOG_TEXT[code], pre = code === 'en' ? '/' : `/${code}/`, blog = t.blog || 'Blog', arrow = t.rtl ? '→' : '←';
  return [code, {
    ...t, blog, og: LOCALES[code].ogLocale, base: `${pre}blog/`, home: pre, name: LANGS[code].name,
    back: `${arrow} ${blog}`, backHome: `${arrow} ${t.backHome}`,
    nav: [[pre, t.notepad], ['/markdown-viewer/', t.viewer], [`${pre}blog/`, blog], [LANGS[code].aboutUrl || '/about.html', t.about], ['/privacy.html', t.privacy]],
  }];
}));
export const BLOG_LANGS = Object.keys(L);

/* Markdown → HTML. Raw HTML in a post is shown as text, headings get ids for links. */
const slugId = (t) => t.toLowerCase().normalize('NFKD').replace(/([a-z])[\u0300-\u036f]+/g, '$1').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
marked.use({
  gfm: true,
  renderer: {
    html({ text }) { return esc(text); },
    heading({ tokens, depth, text }) { return `<h${depth} id="${slugId(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`; },
    table(token) { return `<div class="table">${Renderer.prototype.table.call(this, token)}</div>`; },
  },
});
const render = (s) => marked.parse(s);
/* Chinese, Japanese and Thai do not put spaces between words, so their letters are counted and divided by the
   usual length of a word. Kept free of Intl.Segmenter: its dictionaries differ between Node versions. */
const NO_SPACES = { zh: [/\p{Script=Han}/gu, 1.6], ja: [/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, 2.2], th: [/\p{Script=Thai}/gu, 5] };
function words(s, lang) {
  const rule = NO_SPACES[lang];
  if (!rule) return (s.match(/\S+/g) || []).length;
  return Math.round((s.match(rule[0]) || []).length / rule[1]) + (s.replace(rule[0], ' ').match(/[^\s\p{P}\p{S}]+/gu) || []).length;
}
const fmtDate = (d, lang) => new Intl.DateTimeFormat(L[lang].dateLocale || L[lang].locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const isTranslation = (p) => p.group !== undefined && p.group !== p.slug;
const CJK = ['zh', 'ja', 'ko'];
export const postPath = (p) => `${L[p.lang].base}${p.slug}/`;

/* Problems that stop a post from being published. The automation calls this before it asks the owner. */
export function validatePost(p, { root = ROOT } = {}) {
  const bad = [];
  const need = ['slug', 'lang', 'title', 'description', 'date', 'updated', 'image', 'body', 'faq', 'cta'];
  for (const k of need) if (p[k] === undefined || p[k] === '') bad.push(`missing ${k}`);
  if (bad.length) return bad;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug) || p.slug.length > 70) bad.push('slug must be lowercase words joined by hyphens, at most 70 characters');
  if (!L[p.lang]) bad.push(`unknown language ${p.lang}`);
  const [tMax, dMin, dMax] = CJK.includes(p.lang) ? [45, 50, 90] : [70, 110, 165]; // search results cut wide characters sooner
  if (p.title.length > tMax) bad.push(`title is ${p.title.length} characters (at most ${tMax})`);
  if (p.description.length < dMin || p.description.length > dMax) bad.push(`description is ${p.description.length} characters (${dMin} to ${dMax})`);
  if (p.group !== undefined && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.group)) bad.push('group must be the slug of the original post');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || !/^\d{4}-\d{2}-\d{2}$/.test(p.updated) || p.updated < p.date) bad.push('dates must be YYYY-MM-DD, and updated cannot be before date');
  const n = words(p.body, p.lang), [nMin, nMax] = isTranslation(p) ? [400, 3200] : [600, 2400]; // a translation can be shorter or longer
  if (n < nMin || n > nMax) bad.push(`body has ${n} words (${nMin} to ${nMax})`);
  const prose = p.body.replace(/^```[\s\S]*?^```/gm, ''); // a Markdown example may hold any heading
  if (/^#\s/m.test(prose)) bad.push('body must not contain a level-1 heading; the title is the heading');
  if (/^#{2,3}\s+(faq|frequently asked|perguntas frequentes)/im.test(prose)) bad.push('the FAQ belongs in the faq field, not in the body');
  if (!Array.isArray(p.faq) || p.faq.length < 2 || p.faq.length > 6 || p.faq.some((f) => !f.q || !f.a)) bad.push('faq needs 2 to 6 items with q and a');
  if (!p.image.file || !p.image.alt) bad.push('image needs file and alt');
  else for (const f of [`blog/img/${p.image.file}`, `blog/img/og/${p.image.file}`]) if (!existsSync(root + f)) bad.push(`missing ${f}`);
  if (!p.cta.href || !p.cta.text || !p.cta.lead) bad.push('cta needs href, text and lead');
  const links = [...p.body.matchAll(/\]\(([^)\s]+)/g)].map((m) => m[1]).concat(p.cta.href || []);
  for (const href of links) {
    if (href.startsWith('/')) {
      const file = href.split('#')[0].replace(/\/$/, '/index.html');
      if (!existsSync(root + file.slice(1))) bad.push(`internal link to a missing page: ${href}`);
    } else if (!/^https:\/\//.test(href) && !href.startsWith('#')) bad.push(`link must be https or site-relative: ${href}`);
  }
  for (const s of p.sources || []) if (!/^https:\/\//.test(s.url || '') || !s.title) bad.push('each source needs a title and an https url');
  return bad;
}

export function loadPosts({ root = ROOT } = {}) {
  const dir = root + '_content/blog/';
  if (!existsSync(dir)) return [];
  const folders = [['', null], ...BLOG_LANGS.filter((l) => existsSync(dir + l)).map((l) => [`${l}/`, l])];
  const posts = folders.flatMap(([sub, lang]) => readdirSync(dir + sub).filter((f) => f.endsWith('.json')).map((f) => {
    const p = JSON.parse(readFileSync(dir + sub + f, 'utf8'));
    if (`${p.slug}.json` !== f) throw new Error(`build-blog: ${sub}${f} has slug "${p.slug}"`);
    if (lang && p.lang !== lang) throw new Error(`build-blog: ${sub}${f} has language "${p.lang}"`);
    return p;
  }));
  const seen = new Map();
  for (const p of posts) for (const key of [`${p.lang}: slug ${p.slug}`, `${p.lang}: a version of ${p.group || p.slug}`]) {
    if (seen.has(key) && seen.get(key) !== p) throw new Error(`build-blog: two posts for ${key}`);
    seen.set(key, p);
  }
  return posts.sort((a, b) => (b.date + b.slug).localeCompare(a.date + a.slug));
}

/* The versions of a post in site order, this one included. */
const versions = (p, posts) => BLOG_LANGS.map((l) => posts.find((q) => q.lang === l && (q.group || q.slug) === (p.group || p.slug))).filter(Boolean);
const hreflang = (entries) => (entries.length < 2 ? '' : [...entries, ['x-default', (entries.find(([l]) => l === 'en') || entries[0])[1]]]
  .map(([l, url]) => `  <link rel="alternate" hreflang="${l}" href="${SITE}${url}">\n`).join(''));
/* A translation keeps the original's internal links; here they go to the reader's language where that page exists. */
function localLinks(p, posts) {
  if (!isTranslation(p)) return p.body;
  const map = new Map([['/', L[p.lang].home], ['/about.html', L[p.lang].nav[3][0]], ['/pt/', L[p.lang].home], ['/pt/sobre.html', L[p.lang].nav[3][0]]]);
  for (const q of posts) { const own = versions(q, posts).find((v) => v.lang === p.lang); if (own) map.set(postPath(q), postPath(own)); }
  return p.body.replace(/\]\((\/[^)\s#]*)/g, (all, href) => `](${map.get(href) || href}`);
}
/* Links to the same page in the other languages, folded so that they do not push the text down. */
const languageLinks = (lang, entries) => (entries.length < 2 ? '' : `      <details class="versions">
        <summary>${esc(L[lang].others)}</summary>
        <ul class="langs">
${entries.filter(([l]) => l !== lang).map(([l, url]) => `          <li><a href="${url}" lang="${L[l].locale}" hreflang="${l}">${esc(L[l].name)}</a></li>`).join('\n')}
        </ul>
      </details>
`);

const head = ({ lang, title, desc, url, image, type, extra = '', ld, robots }) => `<!doctype html>
<html lang="${L[lang].locale}"${L[lang].rtl ? ' dir="rtl"' : ''}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
${robots ? `  <meta name="robots" content="${robots}">\n` : ''}  <link rel="canonical" href="${SITE}${url}">
${extra}  <meta property="og:site_name" content="Quick Web Notepad">
  <meta property="og:type" content="${type}">
  <meta property="og:locale" content="${L[lang].og}">
  <meta property="og:url" content="${SITE}${url}">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${SITE}${image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" type="image/svg+xml" href="/icon.svg">
  <script>/* The theme chosen in the notepad, before first paint. */(function(){var t;try{t=JSON.parse(localStorage.getItem('qwn:prefs')||'{}').theme}catch(e){}if(t==='light'||t==='dark')document.documentElement.dataset.theme=t})();</script>
  <script src="/assets/consent.js"></script>
  <link rel="stylesheet" href="/assets/page.css">
  <link rel="alternate" type="application/rss+xml" title="Quick Web Notepad blog" href="${SITE}${L[lang].base}feed.xml">
  <meta name="google-adsense-account" content="ca-pub-6268520629380408">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6268520629380408" crossorigin="anonymous"></script>
  <script type="application/ld+json">
${JSON.stringify(ld)}
  </script>
</head>
<body>
  <!-- Generated by _tools/build-blog.mjs from _content/blog/. Do not edit by hand. -->
`;
const nav = (lang) => `    <nav>
${L[lang].nav.map(([h, t]) => `      <a href="${h}">${esc(t)}</a>`).join('\n')}
    </nav>
  </main>
</body>
</html>
`;

function renderPost(p, posts) {
  const t = L[p.lang], url = postPath(p), all = versions(p, posts), source = isTranslation(p) && posts.find((q) => q.slug === p.group && q.lang !== p.lang), img = `/blog/img/${p.image.file}`, og = `/blog/img/og/${p.image.file}`;
  const mins = Math.max(1, Math.round(words(p.body + ' ' + p.faq.map((f) => f.q + ' ' + f.a).join(' '), p.lang) / 220));
  const ld = { '@context': 'https://schema.org', '@graph': [
    { '@type': 'BlogPosting', '@id': `${SITE}${url}#post`, headline: p.title, description: p.description, image: [`${SITE}${img}`, `${SITE}${og}`],
      datePublished: p.date, dateModified: p.updated, inLanguage: t.locale, url: `${SITE}${url}`, mainEntityOfPage: `${SITE}${url}`,
      translationOfWork: source ? { '@id': `${SITE}${postPath(source)}#post` } : undefined,
      keywords: (p.keywords || []).join(', ') || undefined,
      author: { '@type': 'Organization', name: 'OFCode-dev', url: 'https://github.com/OFCode-dev' },
      publisher: { '@id': `${SITE}/#publisher` }, isPartOf: { '@type': 'Blog', '@id': `${SITE}${t.base}#blog`, url: `${SITE}${t.base}` } },
    { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Quick Web Notepad', item: `${SITE}${t.home}` },
      { '@type': 'ListItem', position: 2, name: t.blog, item: `${SITE}${t.base}` },
      { '@type': 'ListItem', position: 3, name: p.title, item: `${SITE}${url}` }] },
    { '@type': 'FAQPage', '@id': `${SITE}${url}#faq`, mainEntity: p.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    { '@type': 'Organization', '@id': `${SITE}/#publisher`, name: 'OFCode-dev', url: 'https://github.com/OFCode-dev' },
  ] };
  const meta = `${t.published} <time datetime="${p.date}">${fmtDate(p.date, p.lang)}</time>${p.updated !== p.date ? ` · ${t.updated} <time datetime="${p.updated}">${fmtDate(p.updated, p.lang)}</time>` : ''} · ${t.minRead(mins)}`;
  const credit = `${esc(t.by)}${source ? ` · ${esc(t.original)}: <a href="${postPath(source)}" lang="${L[source.lang].locale}" hreflang="${source.lang}">${esc(L[source.lang].name)}</a>` : ''}`;
  const extra = hreflang(all.map((q) => [q.lang, postPath(q)])) + `  <link rel="alternate" type="text/plain" title="Markdown" href="${SITE}${url}post.txt">\n  <meta property="article:published_time" content="${p.date}">\n  <meta property="article:modified_time" content="${p.updated}">\n`;
  return head({ lang: p.lang, title: `${p.title} | Quick Web Notepad`, desc: p.description, url, image: og, type: 'article', extra, ld }) + `  <main>
    <a class="back" href="${t.base}">${t.back}</a>
    <article>
      <h1>${esc(p.title)}</h1>
      <p class="meta">${meta}<br>${credit}</p>
${languageLinks(p.lang, all.map((q) => [q.lang, postPath(q)]))}      <img class="cover" src="${img}" width="${p.image.width || 1376}" height="${p.image.height || 768}" alt="${esc(p.image.alt)}" decoding="async" fetchpriority="high">
${render(localLinks(p, posts)).trim()}
      <aside class="try">
        <p>${esc(p.cta.lead)}</p>
        <p><a class="cta" href="${esc(p.cta.href)}">${esc(p.cta.text)}</a></p>
      </aside>
      <h2 id="faq">${t.faq}</h2>
${p.faq.map((f) => `      <h3>${esc(f.q)}</h3>\n      <p>${esc(f.a)}</p>`).join('\n')}
${(p.sources || []).length ? `      <h2 id="sources">${t.sources}</h2>\n      <ul class="sources">\n${p.sources.map((s) => `        <li><a href="${esc(s.url)}" rel="noopener">${esc(s.title)}</a></li>`).join('\n')}\n      </ul>\n` : ''}    </article>
` + nav(p.lang);
}

function renderIndex(lang, posts) {
  const t = L[lang], mine = posts.filter((p) => p.lang === lang);
  const all = BLOG_LANGS.filter((l) => posts.some((p) => p.lang === l)).map((l) => [l, L[l].base]);
  const ld = { '@context': 'https://schema.org', '@type': 'Blog', '@id': `${SITE}${t.base}#blog`, url: `${SITE}${t.base}`, name: 'Quick Web Notepad blog', inLanguage: t.locale,
    blogPost: mine.map((p) => ({ '@type': 'BlogPosting', headline: p.title, url: `${SITE}${postPath(p)}`, datePublished: p.date })) };
  const cards = mine.map((p) => `        <li><a href="${postPath(p)}">
          <img src="/blog/img/${p.image.file}" width="${p.image.width || 1376}" height="${p.image.height || 768}" alt="" loading="lazy" decoding="async">
          <span><span class="t">${esc(p.title)}</span><span class="d">${esc(p.description)}</span><time datetime="${p.date}">${fmtDate(p.date, lang)}</time></span>
        </a></li>`).join('\n');
  return head({ lang, title: t.indexTitle, desc: t.indexDesc, url: t.base, image: '/og-image.png', type: 'website', extra: mine.length ? hreflang(all) : '', ld, robots: mine.length ? '' : 'noindex' }) + `  <main>
    <a class="back" href="${t.home}">${t.backHome}</a>
    <section>
      <h1>${esc(t.blog)}</h1>
      <p>${esc(t.indexDesc)}</p>
${mine.length ? `      <ul class="cards">\n${cards}\n      </ul>` : `      <p>${esc(t.empty)}</p>`}
${mine.length ? languageLinks(lang, all) : ''}    </section>
` + nav(lang);
}

function renderFeed(lang, posts) {
  const t = L[lang], mine = posts.filter((p) => p.lang === lang).slice(0, 20);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>Quick Web Notepad blog</title>
  <link>${SITE}${t.base}</link>
  <description>${esc(t.indexDesc)}</description>
  <language>${t.locale}</language>
  <atom:link href="${SITE}${t.base}feed.xml" rel="self" type="application/rss+xml"/>
${mine.map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${SITE}${postPath(p)}</link>
    <guid>${SITE}${postPath(p)}</guid>
    <pubDate>${new Date(p.date + 'T09:00:00Z').toUTCString()}</pubDate>
    <description>${esc(p.description)}</description>
  </item>`).join('\n')}
</channel>
</rss>
`;
}

/* The post as Markdown, for AI agents and anyone who wants the plain text. A .txt file, because GitHub Pages turns .md into HTML. */
function renderText(p, posts) {
  const t = L[p.lang], abs = (s) => s.replace(/\]\(\//g, `](${SITE}/`);
  return `# ${p.title}

> ${p.description}

${t.by} · ${p.updated} · ${SITE}${postPath(p)}

${abs(localLinks(p, posts)).trim()}

## ${t.faq}

${p.faq.map((f) => `### ${f.q}\n\n${f.a}`).join('\n\n')}
${(p.sources || []).length ? `\n## ${t.sources}\n\n${p.sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}\n` : ''}`;
}

/* The blog's part of llms.txt: every English post, or the original where there is no English version, and each language's index. */
function renderLlms(posts, current) {
  const list = posts.filter((p) => p.lang === 'en' || (!isTranslation(p) && !versions(p, posts).some((q) => q.lang === 'en')));
  const langs = BLOG_LANGS.filter((l) => l !== 'en' && posts.some((p) => p.lang === l));
  const part = `## Blog posts as plain Markdown
Each post has a Markdown copy at \`post.txt\` in its folder.
${list.map((p) => `- [${p.title}](${SITE}${postPath(p)}post.txt): ${p.description}`).join('\n')}
- The blog in other languages: ${langs.map((l) => `[${L[l].name}](${SITE}${L[l].base})`).join(', ')}

`;
  const rest = current.replace(/## Blog posts as plain Markdown\n[\s\S]*?\n(?=## )/, '');
  if (!rest.includes('## Source\n')) throw new Error('build-blog: llms.txt has no "## Source" heading');
  return rest.replace('## Source\n', () => part + '## Source\n');
}

/* Every generated file: [path relative to the site root, content]. */
export function blogFiles(posts = loadPosts(), root = ROOT) {
  const out = [];
  for (const p of posts) out.push([postPath(p).slice(1) + 'index.html', renderPost(p, posts)], [postPath(p).slice(1) + 'post.txt', renderText(p, posts)]);
  for (const lang of BLOG_LANGS) {
    if (lang !== 'en' && !posts.some((p) => p.lang === lang)) continue;
    out.push([L[lang].base.slice(1) + 'index.html', renderIndex(lang, posts)]);
    out.push([L[lang].base.slice(1) + 'feed.xml', renderFeed(lang, posts)]);
  }
  if (existsSync(root + 'llms.txt')) out.push(['llms.txt', renderLlms(posts, readFileSync(root + 'llms.txt', 'utf8'))]);
  return out;
}

/* [path, lastmod] for the sitemap. An empty index is not listed (it is noindex). */
export function blogSitemap(posts = loadPosts()) {
  const out = [];
  for (const lang of BLOG_LANGS) {
    const mine = posts.filter((p) => p.lang === lang);
    if (mine.length) out.push([L[lang].base.slice(1), mine.map((p) => p.updated).sort().at(-1)]);
    for (const p of mine) out.push([postPath(p).slice(1), p.updated]);
  }
  return out;
}

export function buildBlog({ check = false, root = ROOT } = {}) {
  const posts = loadPosts({ root });
  let problems = 0;
  for (const p of posts) for (const b of validatePost(p, { root })) { console.error(`invalid post ${p.lang}/${p.slug}: ${b}`); problems++; }
  for (const [path, html] of blogFiles(posts, root)) {
    const file = root + path;
    if (check) {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== html) { console.error(`out of date: ${path}`); problems++; }
    } else {
      mkdirSync(file.replace(/[^/]+$/, ''), { recursive: true });
      writeFileSync(file, html);
    }
  }
  return { posts: posts.length, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = buildBlog({ check: process.argv.includes('--check') });
  if (r.problems) process.exit(1);
  if (!process.argv.includes('--check')) console.log(`built the blog: ${r.posts} posts`);
}
