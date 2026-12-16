import DOMPurify from 'dompurify';
import { Marked, type TokenizerExtension, type Tokens } from 'marked';
import { matchLatex, renderLatex } from './latex';
import { isExternalLink, requestOpenExternalLink } from '../stores/externalLink';

let linkHookInstalled = false;
function ensureExternalLinkHook(): void {
  if (linkHookInstalled) return;
  linkHookInstalled = true;
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeName !== 'A' || !(node instanceof HTMLAnchorElement)) return;
    if (!/^https?:/i.test(node.getAttribute('href') ?? '')) return;
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
    node.setAttribute('data-bio-link', '1');
  });
}

// Bio HTML is set as innerHTML, so its links cannot carry handlers; one delegated listener
// sends them through the same "leaving Strafe" confirmation every other link gets. A bio
// is the one place a stranger's link sits beside a trusted-looking profile.
let clickHookInstalled = false;
function ensureBioLinkClickHook(): void {
  if (clickHookInstalled || typeof document === 'undefined') return;
  clickHookInstalled = true;
  document.addEventListener(
    'click',
    (ev) => {
      // Already taken: a link to a room here opens in the app (lib/openRoomLink).
      if (ev.defaultPrevented) return;
      const a = (ev.target as Element | null)?.closest?.('a[data-bio-link]');
      if (!(a instanceof HTMLAnchorElement)) return;
      const href = a.getAttribute('href') ?? '';
      if (!isExternalLink(href)) return;
      ev.preventDefault();
      requestOpenExternalLink(href);
    },
    true
  );
}

/**
 * Bio field: Markdown + limited HTML, rendered then sanitized for safe innerHTML.
 *
 * Beyond DOMPurify's script/event-handler stripping, anything that makes the viewer's
 * browser fetch a URL of the author's choosing is removed: an <img> in a bio is a tracking
 * pixel that reports every profile viewer's IP address to whoever wrote it. Text-level
 * formatting stays available; math is generated locally by the same untrusted-mode renderer
 * used for messages, only after author HTML has been sanitized.
 */
export function markdownAndHtmlToSanitizedBioHtml(src: string): string {
  const t = src.trim();
  if (!t) return '';
  ensureExternalLinkHook();
  ensureBioLinkClickHook();
  const math: Array<{ tex: string; display: boolean }> = [];
  const marker = crypto.randomUUID();
  const placeholder = (tex: string, display: boolean) => {
    const index = math.push({ tex, display }) - 1;
    return `<span data-bio-math="${marker}-${index}"></span>`;
  };
  const mathToken = (source: string, block: boolean) => {
    const match = matchLatex(source, 0);
    if (!match || (block && !match.display)) return undefined;
    return { type: block ? 'bioMathBlock' : 'bioMathInline', raw: source.slice(0, match.end), tex: match.tex, display: match.display };
  };
  const extensions: TokenizerExtension[] = [false, true].map((block) => ({
    name: block ? 'bioMathBlock' : 'bioMathInline',
    level: block ? 'block' : 'inline',
    start: (source: string) => {
      const at = source.search(block ? /(?:^|\n)(?:\$\$|\\\[|\\begin\{)/ : /\$|\\[([]|\\begin\{/);
      return at < 0 ? undefined : at;
    },
    tokenizer: (source: string) => mathToken(source, block),
  }));
  const parser = new Marked({ gfm: true, breaks: true });
  parser.use({ extensions: extensions.map((extension) => ({
    ...extension,
    renderer: (token) => placeholder(token.tex as string, token.display as boolean),
  })), renderer: {
    code(token: Tokens.Code) {
      if (token.text.length <= 5000 && /^(math|latex|tex)$/i.test(token.lang ?? '')) return placeholder(token.text, true);
      return false;
    },
  } });
  const raw = parser.parse(t, { async: false }) as string;
  // class and id go too: with them a bio can borrow the app's own styles - a full-viewport
  // "page" over the profile, a fake dialog - and style is already out for the same reason.
  const sanitized = DOMPurify.sanitize(raw, {
    ALLOWED_TAGS: ['p', 'br', 'div', 'span', 'a', 'b', 'strong', 'i', 'em', 's', 'del', 'u', 'ins', 'mark', 'small', 'sub', 'sup', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'kbd', 'samp', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'hr', 'details', 'summary', 'dl', 'dt', 'dd', 'bdi', 'bdo', 'ruby', 'rt', 'rp', 'abbr'],
    ALLOWED_ATTR: ['href', 'title', 'target', 'rel', 'open', 'start', 'reversed', 'type', 'colspan', 'rowspan', 'dir', 'lang', 'data-bio-link', 'data-bio-math'],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'iframe', 'object', 'embed', 'svg', 'math', 'style', 'form', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'class', 'id', 'srcset', 'src', 'poster', 'background'],
  });
  const template = document.createElement('template');
  template.innerHTML = sanitized;
  for (const node of template.content.querySelectorAll('[data-bio-math]')) {
    const key = node.getAttribute('data-bio-math') ?? '';
    if (!key.startsWith(`${marker}-`)) { node.removeAttribute('data-bio-math'); continue; }
    const expression = math[Number(key.slice(marker.length + 1))];
    if (!expression) continue;
    node.removeAttribute('data-bio-math');
    node.className = expression.display ? 'latex-block block' : 'latex-inline';
    // Only local KaTeX output enters after sanitizing the author's HTML. trust:false blocks
    // URL, HTML and style commands; maxExpand/maxSize are bounded by lib/latex.ts.
    const rendered = renderLatex(expression.tex, expression.display);
    if (rendered) node.innerHTML = rendered.html;
    else node.textContent = expression.tex;
  }
  return template.innerHTML;
}
