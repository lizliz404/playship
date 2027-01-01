/**
 * Zero-dependency Vite plugin + pure HTML transformer for multi-target game builds.
 *
 * Replaces ad-hoc per-game regex chains in `taptap-play/scripts/build.mjs` and
 * `bilibili-toy/scripts/build.mjs` with a single tested, declarative transform.
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export const VALID_TARGETS = /** @type {const} */ (['web', 'taptap', 'toy', 'wechat', 'douyin', 'crazygames']);

export const DEFAULT_TOY_SDK_URL = 'https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
export const DEFAULT_DOUYIN_SDK_SRC = './douyin-interact-bridge-sdk.js';
export const DEFAULT_CRAZYGAMES_SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
export const DEFAULT_FEED_ANCHOR_HTML =
  '<div id="feed-anchor" data-feed-anchor aria-hidden="true" style="position:fixed;inset:0;pointer-events:none;z-index:1"></div>';

export const DEFAULT_SANDBOX_JUNK = [
  'og.png',
  'og-share.png',
  'favicon.svg',
  'favicon-16.png',
  'favicon-32.png',
  'favicon.ico',
  'apple-touch-icon.png',
  '_headers',
];

const ANALYTICS_PATTERNS = [
  /googletagmanager\.com/i,
  /google-analytics\.com/i,
  /gtag\s*\(/i,
  /hm\.baidu\.com/i,
  /plausible\.io/i,
  /analytics\.umami/i,
  /sentry\.io/i,
  /cloudflareinsights\.com/i,
];

function getAttr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = tag.match(re);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function shouldStripLink(tag, { stripSeo, stripIcons, stripPreload }) {
  const rel = (getAttr(tag, 'rel') || '').toLowerCase();
  if (!rel) return false;
  const relTokens = rel.split(/\s+/);
  if (stripSeo && relTokens.includes('canonical')) return true;
  if (stripIcons && (relTokens.includes('icon') || relTokens.includes('apple-touch-icon') || relTokens.includes('manifest'))) {
    return true;
  }
  if (stripPreload && relTokens.includes('preload')) return true;
  return false;
}

function shouldStripMeta(tag, { stripSeo }) {
  if (!stripSeo) return false;
  const name = (getAttr(tag, 'name') || '').toLowerCase();
  const prop = (getAttr(tag, 'property') || '').toLowerCase();
  if (name === 'robots' || name === 'description' || name.startsWith('twitter:')) return true;
  if (prop.startsWith('og:')) return true;
  return false;
}

function shouldStripScript(openTag, body, { stripSeo, stripAnalytics, stripInlineRedirects }) {
  const type = (getAttr(openTag, 'type') || '').toLowerCase();
  const src = getAttr(openTag, 'src') || '';

  if (stripSeo && type === 'application/ld+json') return true;
  if (stripAnalytics) {
    for (const re of ANALYTICS_PATTERNS) {
      if (re.test(src) || re.test(body)) return true;
    }
  }
  if (stripInlineRedirects && !src && /localStorage/i.test(body) && /location\.(?:replace|href|assign)/i.test(body)) {
    return true;
  }
  return false;
}

function stripTags(html, opts) {
  let out = html;

  // 1. Filter <script ...>...</script> blocks
  out = out.replace(/[ \t]*<script\b([^>]*)>([\s\S]*?)<\/script\s*>[ \t]*\r?\n?/gi, (full, attrs, body) => {
    const openTag = `<script${attrs}>`;
    return shouldStripScript(openTag, body, opts) ? '' : full;
  });

  // 2. Filter <link ...> tags (single- or multi-line)
  out = out.replace(/[ \t]*<link\b[^>]*\/?>[ \t]*\r?\n?/gi, (tag) => {
    return shouldStripLink(tag, opts) ? '' : tag;
  });

  // 3. Filter <meta ...> tags (single- or multi-line)
  out = out.replace(/[ \t]*<meta\b[^>]*\/?>[ \t]*\r?\n?/gi, (tag) => {
    return shouldStripMeta(tag, opts) ? '' : tag;
  });

  return out;
}

function rewriteEntryScriptSrc(html, fromSrc, toSrc) {
  return html.replace(/<script\b([^>]*)>/gi, (full) => {
    const type = (getAttr(full, 'type') || '').toLowerCase();
    const src = getAttr(full, 'src');
    if (type !== 'module' || !src) return full;
    if (fromSrc) {
      if (src !== fromSrc && src !== fromSrc.replace(/^\.\//, '/')) return full;
    } else if (!toSrc && !src.startsWith('/')) {
      return full;
    }
    const nextSrc = toSrc || (src.startsWith('/') ? `.${src}` : src);
    return full.replace(
      new RegExp(`(\\bsrc\\s*=\\s*)(?:"${escapeRegExp(src)}"|'${escapeRegExp(src)}'|${escapeRegExp(src)})`),
      `$1"${nextSrc}"`,
    );
  });
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function insertBeforeClosingHead(html, snippets) {
  const valid = snippets.filter(Boolean);
  if (valid.length === 0) return html;
  const block = valid.map((s) => `    ${s}`).join('\n');
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${block}\n  </head>`);
  }
  return `${block}\n${html}`;
}

function insertAfterOpenBody(html, snippets) {
  const valid = snippets.filter(Boolean);
  if (valid.length === 0) return html;
  const block = valid.map((s) => `    ${s}`).join('\n');
  if (/<body\b[^>]*>/i.test(html)) {
    return html.replace(/<body\b[^>]*>/i, (m) => `${m}\n${block}`);
  }
  return `${block}\n${html}`;
}

function insertBeforeModuleEntry(html, snippets) {
  const valid = snippets.filter(Boolean);
  if (valid.length === 0) return html;
  const block = valid.map((s) => `${s}\n    `).join('');
  const re = /<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>/i;
  if (re.test(html)) {
    return html.replace(re, (m) => `${block}${m}`);
  }
  return insertBeforeClosingBody(html, valid);
}

function insertBeforeClosingBody(html, snippets) {
  const valid = snippets.filter(Boolean);
  if (valid.length === 0) return html;
  const block = valid.map((s) => `    ${s}`).join('\n');
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${block}\n  </body>`);
  }
  return `${html}\n${block}`;
}

/**
 * Pure, deterministic HTML transformation for any studio target.
 *
 * @param {string} html Raw source index.html
 * @param {object} [options]
 * @param {'web'|'taptap'|'toy'|'wechat'|'douyin'} [options.target='web']
 * @param {string} [options.entrySrc] Rewrite module entry src to this relative path
 * @param {string} [options.matchEntrySrc] Only rewrite module script matching this src
 * @param {boolean} [options.stripSeo] Override default SEO stripping
 * @param {boolean} [options.stripIcons] Override default favicon/manifest stripping
 * @param {boolean} [options.stripAnalytics] Override default analytics stripping
 * @param {boolean} [options.stripPreload] Override default preload stripping
 * @param {boolean} [options.stripInlineRedirects] Override inline localStorage redirect stripping
 * @param {boolean} [options.injectFeedAnchor] Inject TapTap feed anchor div
 * @param {string} [options.i18nScript] Override TapTap i18n script path (default './xd-i18n.js')
 * @param {string} [options.sdkUrl] Override platform SDK script URL/src
 * @param {boolean} [options.disableExternalShare] Inject global flag on window.__GAME_HOST_BUILD__
 * @param {string[]} [options.extraHead] Extra tags before </head>
 * @param {string[]} [options.extraBodyStart] Extra tags right after <body>
 * @param {string[]} [options.extraBodyEnd] Extra tags before </body>
 * @returns {string}
 */
export function transformTargetHtml(html, options = {}) {
  const target = options.target || 'web';
  if (!VALID_TARGETS.includes(target)) {
    throw new Error(`Unsupported target "${target}". Expected one of: ${VALID_TARGETS.join(', ')}`);
  }

  const isSandbox = target !== 'web';
  const stripOpts = {
    stripSeo: options.stripSeo ?? isSandbox,
    stripIcons: options.stripIcons ?? isSandbox,
    stripAnalytics: options.stripAnalytics ?? isSandbox,
    stripPreload: options.stripPreload ?? (target === 'wechat'),
    stripInlineRedirects: options.stripInlineRedirects ?? isSandbox,
  };

  let out = stripTags(html, stripOpts);

  if (isSandbox) {
    out = rewriteEntryScriptSrc(out, options.matchEntrySrc, options.entrySrc);
  }

  const headSnippets = [...(options.extraHead || [])];
  const bodyStartSnippets = [...(options.extraBodyStart || [])];
  const bodyEndSnippets = [...(options.extraBodyEnd || [])];
  const beforeModuleSnippets = [];

  if (target === 'taptap') {
    const injectAnchor = options.injectFeedAnchor ?? true;
    if (injectAnchor && !/data-feed-anchor/i.test(out)) {
      bodyStartSnippets.unshift(DEFAULT_FEED_ANCHOR_HTML);
    }
    const i18n = options.i18nScript === undefined ? './xd-i18n.js' : options.i18nScript;
    if (i18n && !out.includes(i18n)) {
      beforeModuleSnippets.push(`<script src="${i18n}"></script>`);
    }
  } else if (target === 'toy') {
    const sdkUrl = options.sdkUrl === undefined ? DEFAULT_TOY_SDK_URL : options.sdkUrl;
    if (sdkUrl && !out.includes(sdkUrl)) {
      headSnippets.unshift(`<script src="${sdkUrl}"></script>`);
    }
  } else if (target === 'douyin') {
    const sdkUrl = options.sdkUrl === undefined ? DEFAULT_DOUYIN_SDK_SRC : options.sdkUrl;
    if (sdkUrl && !out.includes(sdkUrl)) {
      headSnippets.unshift(`<script src="${sdkUrl}"></script>`);
    }
  } else if (target === 'crazygames') {
    const sdkUrl = options.sdkUrl === undefined ? DEFAULT_CRAZYGAMES_SDK_URL : options.sdkUrl;
    if (sdkUrl && !out.includes(sdkUrl)) {
      headSnippets.unshift(`<script src="${sdkUrl}"></script>`);
    }
  }

  if (options.disableExternalShare) {
    headSnippets.push(
      `<script>window.__GAME_HOST_BUILD__=Object.assign({},window.__GAME_HOST_BUILD__,{target:${JSON.stringify(target)},disableExternalShare:true});</script>`,
    );
  }

  out = insertBeforeClosingHead(out, headSnippets);
  out = insertAfterOpenBody(out, bodyStartSnippets);
  out = insertBeforeModuleEntry(out, beforeModuleSnippets);
  out = insertBeforeClosingBody(out, bodyEndSnippets);

  // Collapse runs of 3+ blank lines left behind by stripped tags
  out = out.replace(/(\r?\n[ \t]*){3,}/g, '\n\n');
  return out;
}

/**
 * Remove known web-only junk files from a built sandbox dist directory.
 * @param {string} distDir
 * @param {string[]} [extraJunk]
 * @returns {string[]} removed filenames
 */
export function stripJunkFiles(distDir, extraJunk = []) {
  const removed = [];
  const list = [...new Set([...DEFAULT_SANDBOX_JUNK, ...extraJunk])];
  for (const rel of list) {
    if (rel.includes('..')) continue;
    const p = join(distDir, rel);
    if (existsSync(p)) {
      rmSync(p, { force: true, recursive: true });
      removed.push(rel);
    }
  }
  return removed;
}

/**
 * Zero-dependency Vite plugin that applies target HTML transformation,
 * relative `base: './'` for sandbox targets, and `__DISABLE_EXTERNAL_SHARE__` define.
 *
 * @param {Parameters<typeof transformTargetHtml>[1] & { stripJunk?: string[] }} [options]
 */
export function viteTargetPlugin(options = {}) {
  const target = options.target || 'web';
  if (!VALID_TARGETS.includes(target)) {
    throw new Error(`Unsupported target "${target}". Expected one of: ${VALID_TARGETS.join(', ')}`);
  }
  const isSandbox = target !== 'web';
  let resolvedOutDir = null;

  return {
    name: `studio-target:${target}`,
    config() {
      const disableShare = options.disableExternalShare ?? isSandbox;
      return {
        ...(isSandbox ? { base: './' } : {}),
        define: {
          __STUDIO_TARGET__: JSON.stringify(target),
          __DISABLE_EXTERNAL_SHARE__: JSON.stringify(disableShare),
        },
      };
    },
    configResolved(cfg) {
      resolvedOutDir = cfg?.build?.outDir || null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return transformTargetHtml(html, options);
      },
    },
    closeBundle() {
      if (isSandbox && resolvedOutDir && existsSync(resolvedOutDir)) {
        stripJunkFiles(resolvedOutDir, options.stripJunk || []);
      }
    },
  };
}

export default viteTargetPlugin;
