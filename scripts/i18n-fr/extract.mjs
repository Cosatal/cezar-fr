#!/usr/bin/env node
// Extrait les textes anglais visibles de l'interface (packages/web/src) pour la traduction française.
//
// Usage : node scripts/i18n-fr/extract.mjs
//   - écrit scripts/i18n-fr/en-strings.json (tous les textes trouvés) ;
//   - liste dans scripts/i18n-fr/missing.json ceux qui n'ont pas encore de traduction
//     dans packages/web/src/lib/i18n-fr/fr.json.
// À relancer après chaque mise à jour depuis Cezar : seuls les nouveaux textes sont à traduire.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const SRC = join(ROOT, 'packages/web/src')
const DICT = join(SRC, 'lib/i18n-fr/fr.json')
const OUT = join(ROOT, 'scripts/i18n-fr')

// Attributs JSX qui ne contiennent jamais de texte affiché.
const SKIP_ATTRS = new Set([
  'className', 'class', 'id', 'key', 'href', 'src', 'type', 'name', 'role', 'variant', 'size', 'to', 'rel',
  'target', 'htmlFor', 'd', 'viewBox', 'fill', 'stroke', 'as', 'side', 'align', 'tone', 'icon', 'mode', 'kind',
  'autoComplete', 'inputMode', 'method', 'accept', 'lang', 'dir', 'testId', 'data-testid', 'value', 'defaultValue',
  'path', 'pattern', 'form', 'enterKeyHint', 'spellCheck', 'autoCapitalize', 'fontFamily', 'transform', 'mask',
  'clipPath', 'filter', 'stopColor', 'strokeLinecap', 'strokeLinejoin', 'fillRule', 'clipRule', 'xmlns', 'sizes',
  'loading', 'decoding', 'srcSet', 'media', 'language', 'theme', 'color', 'shortcut', 'hotkey', 'keys',
])
// Fonctions dont les arguments ne sont pas du texte affiché.
const SKIP_CALLS = /^(cn|clsx|cva|twMerge|querySelector|querySelectorAll|getElementById|addEventListener|removeEventListener|getItem|setItem|removeItem|fetch|startsWith|endsWith|includes|split|replace|replaceAll|match|matchAll|test|indexOf|get|set|has|delete|append|getAttribute|setAttribute|hasAttribute|closest|matches|require|import|log|debug|info|warn|error|trace|assert|postMessage|dispatchEvent|createElement|navigate|useQuery|useMutation|queryKey|invalidateQueries|setQueryData|getQueryData|apiFetch|request|emit|on|off|once|join|padStart|padEnd|localeCompare|toLocaleString|toLocaleDateString|toLocaleTimeString|DateTimeFormat|NumberFormat|RelativeTimeFormat|Intl|URL|URLSearchParams|RegExp|Symbol|structuredClone|encodeURIComponent|decodeURIComponent)$/

const isText = (s) => {
  const t = s.replace(/\s+/g, ' ').trim()
  if (t.length < 2 || !/[A-Za-z]{2}/.test(t)) return false
  if (/^(https?:|mailto:|data:|\/|\.\/|\.\.\/|#|@|--|var\(|rgb|hsl|oklch|calc\()/.test(t)) return false
  if (/^[\w.-]+\.(tsx?|jsx?|json|md|mdx|css|svg|png|ya?ml|sh|toml)$/.test(t)) return false
  if (/[{}<>=;]/.test(t) && !/[A-Z][a-z]+ [a-z]/.test(t)) return false
  const hasUpper = /[A-Z]/.test(t)
  const hasSpace = t.includes(' ')
  if (!hasUpper && !hasSpace) return false // identifiant : loading, ready, etc.
  if (!hasUpper && t.split(' ').every((w) => /^[a-z0-9\-:/[\].!%#_()&>*@,=+~]+$/.test(w)) && /[-:[]/.test(t)) return false // classes CSS
  if (/^[A-Z0-9_]+$/.test(t)) return false // CONSTANTE
  if (/^[a-z]+([A-Z][a-z0-9]*)+$/.test(t)) return false // camelCase
  if (/^[A-Z][a-zA-Z0-9]*$/.test(t) && /[a-z][A-Z]/.test(t)) return false // PascalCase (noms de composants)
  if (/^[A-Z][a-z]+(-[a-z]+)+$/.test(t)) return false
  return true
}
const norm = (s) => s.replace(/\s+/g, ' ').trim()

function walkFiles(dir, acc = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'i18n-fr') walkFiles(p, acc) }
    else if (/\.(tsx?|jsx?)$/.test(f) && !/\.(test|spec|stories)\./.test(f) && !/test-setup|\.d\.ts$/.test(f)) acc.push(p)
  }
  return acc
}

const found = new Map() // clé -> premier fichier

function add(key, file) {
  if (!found.has(key)) found.set(key, relative(SRC, file).replaceAll('\\', '/'))
}

function calleeName(node) {
  const c = node.callee
  if (!c) return ''
  if (c.type === 'Identifier') return c.name
  if (c.type === 'MemberExpression' || c.type === 'StaticMemberExpression') return c.property?.name || ''
  return ''
}

function visit(node, parents, file) {
  if (!node || typeof node.type !== 'string') return
  const parent = parents[parents.length - 1]

  // contextes à ignorer entièrement
  if (node.type === 'ImportDeclaration' || node.type === 'ExportAllDeclaration' || node.type.startsWith('TS')) return
  if (node.type === 'JSXAttribute') {
    const n = node.name?.name
    const name = typeof n === 'string' ? n : n?.name
    if (SKIP_ATTRS.has(name) || /^(data-|on[A-Z])/.test(name) || /(ClassName|Class|Id|Key|Href|Variant|Icon|Testid|TestId)$/.test(name)) return
  }
  if (node.type === 'CallExpression' || node.type === 'NewExpression') {
    if (SKIP_CALLS.test(calleeName(node))) return
    if (node.callee?.type === 'MemberExpression' && node.callee.object?.name === 'console') return
  }
  if (node.type === 'BinaryExpression' && /^(===|!==|==|!=|in|instanceof)$/.test(node.operator)) return
  if (node.type === 'SwitchCase') { for (const s of node.consequent) visit(s, [...parents, node], file); return }
  if (node.type === 'TaggedTemplateExpression') return

  if (node.type === 'JSXText') {
    if (isText(node.value)) add(norm(node.value), file)
  } else if ((node.type === 'Literal' || node.type === 'StringLiteral') && typeof node.value === 'string') {
    const isKey = parent && (parent.type === 'Property' || parent.type === 'ObjectProperty') && parent.key === node && !parent.computed
    if (!isKey && isText(node.value)) add(norm(node.value), file)
  } else if (node.type === 'TemplateLiteral') {
    const parts = node.quasis.map((q) => q.value.cooked ?? q.value.raw)
    const key = norm(parts.map((p, i) => (i < parts.length - 1 ? p + `{${i}}` : p)).join(''))
    const plain = parts.join(' ')
    if (isText(plain) && !/^\{\d+\}$/.test(key)) add(key, file)
  }

  for (const k of Object.keys(node)) {
    if (k === 'parent' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue
    const v = node[k]
    if (Array.isArray(v)) for (const c of v) { if (c && typeof c === 'object') visit(c, [...parents, node], file) }
    else if (v && typeof v === 'object' && typeof v.type === 'string') visit(v, [...parents, node], file)
  }
}

const files = walkFiles(SRC)
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  const r = parseSync(f, src)
  if (r.errors?.length) console.warn(`analyse incomplète : ${relative(ROOT, f)}`)
  visit(r.program, [], f)
}

const all = Object.fromEntries([...found.entries()].sort((a, b) => a[0].localeCompare(b[0])))
writeFileSync(join(OUT, 'en-strings.json'), JSON.stringify(all, null, 1) + '\n')
const dict = existsSync(DICT) ? JSON.parse(readFileSync(DICT, 'utf8')) : {}
const missing = Object.fromEntries(Object.entries(all).filter(([k]) => !(k in dict)))
writeFileSync(join(OUT, 'missing.json'), JSON.stringify(missing, null, 1) + '\n')
console.log(`${files.length} fichiers, ${found.size} textes, ${Object.keys(missing).length} sans traduction`)
