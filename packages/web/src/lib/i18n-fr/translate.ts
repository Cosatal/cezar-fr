/**
 * Traduction française du cockpit, appliquée à l'écran.
 *
 * Cezar n'a pas de système de traduction : ses textes anglais sont écrits en dur dans les
 * composants. Plutôt que de modifier des centaines de fichiers (et d'avoir des conflits à chaque
 * mise à jour depuis Cezar), on traduit ce que React affiche : chaque texte, et les attributs
 * title / placeholder / aria-label / alt, sont cherchés dans le dictionnaire fr.json.
 *
 * - Une clé sans « {0} » doit correspondre exactement au texte (espaces normalisés).
 * - Une clé avec « {0} », « {1} »… est un modèle : « {0} tasks » traduit « 3 tasks ».
 *   Les morceaux capturés sont eux-mêmes traduits s'ils sont dans le dictionnaire.
 * - Le code, les diffs, le terminal, l'éditeur et les messages des agents ne sont jamais touchés.
 *
 * Pour mettre à jour : node scripts/i18n-fr/extract.mjs, puis traduire scripts/i18n-fr/missing.json.
 */
import FR from './fr.json'

const DICT = FR as Record<string, string>

/** Zones dont le texte vient du projet ou des agents, pas de l'interface. */
const SKIP_SELECTOR = [
  'pre', 'code', 'textarea', 'script', 'style', 'kbd', 'samp',
  '[contenteditable=""]', '[contenteditable="true"]', '[data-no-translate]',
  '.thread-markdown', '.cm-editor', '.xterm',
  '[data-slot="diff-cell"]', '[data-slot="diff-file-path"]', '[data-slot="diff-comment-editor"]',
].join(',')
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt', 'aria-description'] as const

const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

type Pattern = { re: RegExp; fr: string; anchor: string }
const PATTERNS: Pattern[] = []
const EXACT = new Map<string, string>()
for (const [en, fr] of Object.entries(DICT)) {
  if (!fr) continue
  // un modèle identique à l'anglais sert quand même : ses morceaux sont traduits
  if (/\{\d+\}/.test(en)) {
    const pieces = en.split(/(\{\d+\})/)
    const order: number[] = []
    const src = pieces
      .map((p) => {
        const m = /^\{(\d+)\}$/.exec(p)
        if (!m) return escapeRe(p)
        order.push(Number(m[1]))
        return '(.+?)'
      })
      .join('')
    // les groupes capturés sont renumérotés dans l'ordre d'apparition de la clé anglaise
    let frOut = fr
    order.forEach((n, i) => { frOut = frOut.replaceAll(`{${n}}`, `\u0000${i + 1}\u0000`) })
    const anchor = pieces.filter((p) => !/^\{\d+\}$/.test(p)).sort((a, b) => b.length - a.length)[0] ?? ''
    PATTERNS.push({ re: new RegExp(`^${src}$`, 's'), fr: frOut, anchor })
  } else {
    EXACT.set(en, fr)
  }
}
// les modèles les plus précis (le plus de texte fixe) d'abord
PATTERNS.sort((a, b) => b.anchor.length - a.anchor.length)

const cache = new Map<string, string | null>()
/** Traduit un texte normalisé, ou renvoie null s'il n'est pas dans le dictionnaire. */
export function translateText(text: string, depth = 0): string | null {
  const hit = cache.get(text)
  if (hit !== undefined) return hit
  let out: string | null = EXACT.get(text) ?? null
  if (out === null && depth < 2) {
    for (const p of PATTERNS) {
      if (p.anchor && !text.includes(p.anchor)) continue
      const m = p.re.exec(text)
      if (!m) continue
      out = p.fr.replace(/\u0000(\d+)\u0000/g, (_, i) => {
        const part = m[Number(i)] ?? ''
        return translateText(norm(part), depth + 1) ?? part
      })
      break
    }
  }
  if (cache.size > 20000) cache.clear()
  cache.set(text, out)
  return out
}

/** Traduit en gardant les espaces de début et de fin (ils séparent les morceaux de texte de React). */
function translateKeepingSpaces(value: string): string | null {
  const key = norm(value)
  if (key.length < 2) return null
  const fr = translateText(key)
  if (fr === null) return null
  const lead = /^\s*/.exec(value)?.[0] ?? ''
  const trail = /\s*$/.exec(value)?.[0] ?? ''
  return lead + fr + trail
}

const skipped = (el: Element | null) => !!el?.closest(SKIP_SELECTOR)
const done = new WeakMap<Node, string>() // nœud -> dernier texte français écrit

function translateNode(node: Text) {
  const v = node.nodeValue
  if (!v || done.get(node) === v) return
  if (skipped(node.parentElement)) return
  const fr = translateKeepingSpaces(v)
  if (fr !== null && fr !== v) {
    done.set(node, fr)
    node.nodeValue = fr
  }
}

function translateAttrs(el: Element) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a)
    if (!v) continue
    const fr = translateKeepingSpaces(v)
    if (fr !== null && fr !== v) el.setAttribute(a, fr)
  }
}

function translateTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { translateNode(root as Text); return }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return
  if (root.nodeType === Node.ELEMENT_NODE) {
    if (skipped(root as Element)) return
    translateAttrs(root as Element)
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) =>
      n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP_SELECTOR)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) translateNode(n as Text)
    else translateAttrs(n as Element)
  }
}

let started = false
/** Lance la traduction de toute la page et la garde à jour quand React change l'affichage. */
export function startFrenchTranslation() {
  if (started || typeof document === 'undefined' || typeof MutationObserver === 'undefined') return
  started = true
  document.documentElement.lang = 'fr'

  // boîtes de dialogue natives du navigateur
  const tr = (msg?: unknown) => (typeof msg === 'string' ? (translateKeepingSpaces(msg) ?? msg) : msg)
  const { alert, confirm, prompt } = window
  window.alert = (msg?: unknown) => alert.call(window, tr(msg))
  window.confirm = (msg?: string) => confirm.call(window, tr(msg) as string | undefined)
  window.prompt = (msg?: string, def?: string) => prompt.call(window, tr(msg) as string | undefined, def)

  const translateTitle = () => {
    const fr = translateKeepingSpaces(document.title)
    if (fr !== null && fr !== document.title) document.title = fr
  }

  const observer = new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') translateNode(r.target as Text)
      else if (r.type === 'attributes') {
        if (!skipped(r.target as Element)) translateAttrs(r.target as Element)
      } else r.addedNodes.forEach(translateTree)
      if (r.target.nodeName === 'TITLE' || r.target.parentNode?.nodeName === 'TITLE') translateTitle()
    }
  })
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: [...ATTRS],
  })
  translateTree(document.body)
  translateTitle()
}
