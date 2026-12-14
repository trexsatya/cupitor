// The account record and what follows from it: which repo is "self" (writes
// go there), which repo is "other" (read-only layer), and how localStorage /
// IndexedDB names are scoped so two people's data on one device never mix.
// Pure: storage is injected (defaults to localStorage) so jest can drive it.
//
// Record shape in localStorage `cupitor:account`:
//   { login, repo, branch, other, otherChosen, otherData }
//   login  — GitHub login, null for a guest
//   repo / branch — the user's data repo; both null until setup created it
//   other  — a users.json entry { login, name, repo, branch } to layer on
//            read-only, or null for none. Stored only with otherChosen: true
//            (the person picked a library or none). Otherwise the default for
//            the login and the page language (the owner of that language),
//            worked out on every read.
//   otherData — optional false flags for hidden categories of that library.
//   missingRepo — optional { repo, branch }: the user's recorded data repo
//            that had no cupitor.json at the last sign-in (deleted, renamed
//            or made private). Only while repo is null; the user has no
//            self until it is found again or setup makes a new one.
// No record at all is a guest (see noRecord), the same as an explicit record
// with a null login, written by saveGuest.

import { LANGUAGE_KEY, languageKeyFromLocation } from './language-config.js'

export const ACCOUNT_KEY = 'cupitor:account'
export const OTHER_DATA_KEYS = Object.freeze(['vocabulary', 'subtitles', 'playlists', 'wordMaps'])

// Store only explicit exclusions so existing accounts keep all shared data.
export function normalizeOtherData(value) {
  return Object.fromEntries(OTHER_DATA_KEYS.filter(key => value?.[key] === false).map(key => [key, false]))
}

export const USERS_CACHE_KEY = 'cupitor:users'
export const APP_CONFIG_CACHE_KEY = 'cupitor:appConfig'

export const OWNER = Object.freeze({ login: 'trexsatya', name: 'Satya', repo: 'trexsatya.github.io', branch: 'gh-pages' })
export const USERS_REPO = 'cupitor-users'
export const TEMPLATE_REPO = 'cupitor-data-template'
export const DATA_REPO = 'cupitor-data'

// Any access to the global localStorage can throw (SecurityError when site
// data is blocked), so reaching it is guarded too.
function store(storage) {
  if (storage) return storage
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null
  } catch (_) {
    return null
  }
}

// These values are put into raw URLs and API paths, so only GitHub-shaped
// names pass.
const LOGIN_RE = /^[A-Za-z0-9-]+$/
const REPO_RE = /^[A-Za-z0-9_.-]+$/
// eslint-disable-next-line no-control-regex
const BRANCH_BAD_RE = /[\s\u0000-\u001f\u007f]/

export function isValidLogin(v) {
  return typeof v === 'string' && LOGIN_RE.test(v)
}

export function isValidRepo(v) {
  return typeof v === 'string' && REPO_RE.test(v) && v !== '.' && v !== '..'
}

export function isValidBranch(v) {
  return typeof v === 'string' && v.length > 0 && !v.includes('..') &&
    !v.startsWith('/') && !BRANCH_BAD_RE.test(v)
}

export function sameLogin(a, b) {
  return typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase()
}

// ---- owners per language ----
// config.json (cupitor-users) names one owner per language key. A language
// without a valid entry is owned by OWNER. The registry is kept in memory;
// it is filled at import from the cached config and again when a fresh one
// is read.
let owners = {}

// The `owners` object of config.json → { languageKey: entry }. A key that is
// not a language key, or an entry that is not a valid user, is dropped.
export function parseOwners(value) {
  const out = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [key, raw] of Object.entries(value)) {
    if (!LANGUAGE_KEY.test(key)) continue
    const entry = normalizeUser(raw)
    if (entry) out[key] = entry
  }
  return out
}

export function setOwners(map) { owners = parseOwners(map) }
export function currentOwners() { return { ...owners } }

// The owner of a language: its config entry, else OWNER.
export function ownerFor(lang = languageKeyFromLocation()) {
  return { ...(owners[lang] || OWNER) }
}

// The repo entry of an owner login, or null when the login owns nothing.
// A login that owns several languages gets the entry of the page language
// first, else the first one in the config.
export function ownerEntryOf(login, lang = languageKeyFromLocation()) {
  if (owners[lang] && sameLogin(owners[lang].login, login)) return { ...owners[lang] }
  const found = Object.values(owners).find(entry => sameLogin(entry.login, login))
  if (found) return { ...found }
  return sameLogin(login, OWNER.login) ? { ...OWNER } : null
}

// Whether the login owns any language (config) or is OWNER.
export function isOwnerLogin(login) {
  return !!ownerEntryOf(login)
}

// Whether the login is the owner of the language (the one whose "not shared"
// marks readers respect).
export function isOwnerOf(login, lang = languageKeyFromLocation()) {
  return sameLogin(login, ownerFor(lang).login)
}

// Whether this account is the owner of the language: the one who may mark
// playlists, folders and word maps as shared or not shared.
export function isOwnerHere(state, lang = languageKeyFromLocation()) {
  return !!state && !!state.login && isOwnerOf(state.login, lang)
}

// The cached config text → owners, so that the first read of the page
// already knows them. Unreadable storage or text means no owners.
function hydrateOwners() {
  try {
    const text = store()?.getItem(APP_CONFIG_CACHE_KEY)
    if (text) setOwners(JSON.parse(text)?.owners)
  } catch (_) {}
}

// A display name comes from strangers: control characters (C0, DEL, C1),
// bidi marks/overrides/isolates and invisible characters (soft hyphen,
// zero-width space, line/paragraph separators, BOM, Hangul fillers, braille
// blank, combining grapheme joiner, tag characters) are removed. The
// zero-width non-joiner and joiner stay: Persian, Hindi and emoji sequences
// need them. The rest is cut to 64 code points (a surrogate pair is never
// split) and trimmed of whitespace and joiners at both ends. Nothing left →
// fallback.
export const MAX_NAME_LENGTH = 64
// Code point ranges removed from names (kept as numbers so no invisible
// character ever sits in this source file).
const NAME_STRIP_RANGES = [
  [0x0000, 0x001f], [0x007f, 0x009f], [0x00ad, 0x00ad], [0x034f, 0x034f],
  [0x061c, 0x061c], [0x115f, 0x1160], [0x200b, 0x200b], [0x200e, 0x200f],
  [0x2028, 0x202e], [0x2060, 0x2069], [0x2800, 0x2800], [0x3164, 0x3164],
  [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xe0000, 0xe007f],
]
const JOINERS = [0x200c, 0x200d]
const inRanges = (ch, ranges) => {
  const c = ch.codePointAt(0)
  return ranges.some(([a, b]) => c >= a && c <= b)
}
const stripped = ch => inRanges(ch, NAME_STRIP_RANGES)
const blankEnd = ch => ch.trim() === '' || JOINERS.includes(ch.codePointAt(0))

// Array of characters → the same without blank / joiner characters at the ends.
function trimEnds(chars) {
  let a = 0, b = chars.length
  while (a < b && blankEnd(chars[a])) a++
  while (b > a && blankEnd(chars[b - 1])) b--
  return chars.slice(a, b)
}

export function cleanName(name, fallback) {
  if (typeof name !== 'string') return fallback
  const kept = trimEnds(Array.from(name).filter(ch => !stripped(ch)))
  const s = trimEnds(kept.slice(0, MAX_NAME_LENGTH))
  return s.length ? s.join('') : fallback
}

// A users.json entry made safe: login and repo are required, name defaults
// to the login, a missing or empty branch to main. Anything invalid is null.
export function normalizeUser(u) {
  if (!u || typeof u !== 'object' || Array.isArray(u)) return null
  const { login, repo } = u
  if (!isValidLogin(login) || !isValidRepo(repo)) return null
  const branch = u.branch == null || u.branch === '' ? 'main' : u.branch
  if (!isValidBranch(branch)) return null
  return {
    login,
    name: cleanName(u.name, login),
    repo,
    branch,
  }
}

// Guests and every user but the owner of the language start out reading that
// owner's library.
export function defaultOther(login, lang = languageKeyFromLocation()) {
  const owner = ownerFor(lang)
  return sameLogin(login, owner.login) ? null : owner
}

// Only a saved account record says who the user is. With no usable record
// (absent, unreadable, unparsable, or not a JSON object) the device is a guest,
// like a saved guest record, reading the owner of the page language. A token
// becomes an account only through the boot check (reconcileLogin), which
// adopts the login. The owner's local data stays where it is until then.
function noRecord(lang) {
  return { login: null, repo: null, branch: null, other: defaultOther(null, lang) }
}

// A JSON object record is taken as chosen: one whose login is null, absent
// or invalid is a guest (self none, other the owner unless one is stored).
export function loadAccount(storage, lang = languageKeyFromLocation()) {
  const s = store(storage)
  let raw = null
  try { raw = s ? s.getItem(ACCOUNT_KEY) : null } catch (_) {}
  let v = null
  try { v = raw ? JSON.parse(raw) : null } catch (_) {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return noRecord(lang)
  const login = isValidLogin(v.login) ? v.login : null
  let repo = login && isValidRepo(v.repo) ? v.repo : null
  let branch = repo && isValidBranch(v.branch) ? v.branch : null
  if (!branch) repo = null
  if (!repo && isOwnerLogin(login)) { ({ repo, branch } = ownerEntryOf(login, lang)) }
  // otherChosen: the person picked a library, or none (other null). Without
  // it the library is the default for the page language.
  let other = null, chosen = v.otherChosen === true
  if (chosen && v.other !== null) {
    other = normalizeUser(v.other)
    if (!other) chosen = false
  }
  if (!chosen) other = defaultOther(login, lang)
  if (other && sameLogin(other.login, login)) other = null
  const state = { login, repo, branch, other }
  if (chosen) state.otherChosen = true
  const otherData = normalizeOtherData(v.otherData)
  if (Object.keys(otherData).length) state.otherData = otherData
  const missing = missingRepoOf(state, v.missingRepo)
  if (missing) state.missingRepo = missing
  return state
}

// The recorded data repo that could not be found at the last sign-in
// ({ repo, branch }), kept so it can be named and checked again. Only for a
// signed-in user other than the owner who has no repo; null otherwise.
function missingRepoOf(state, m) {
  if (!state.login || state.repo || isOwnerLogin(state.login)) return null
  if (!m || typeof m !== 'object' || Array.isArray(m)) return null
  if (!isValidRepo(m.repo) || !isValidBranch(m.branch)) return null
  return { repo: m.repo, branch: m.branch }
}

// Returns true when the record was written, false otherwise; never throws.
export function saveAccount(state, storage) {
  const s = store(storage)
  if (!s || !state) return false
  const { login, repo, branch, other } = state
  const rec = { login, repo, branch }
  if (state.otherChosen === true && other !== undefined) { rec.other = other ? normalizeUser(other) : null; rec.otherChosen = true }
  const otherData = normalizeOtherData(state.otherData)
  if (Object.keys(otherData).length) rec.otherData = otherData
  const missing = missingRepoOf(rec, state.missingRepo)
  if (missing) rec.missingRepo = missing
  try {
    s.setItem(ACCOUNT_KEY, JSON.stringify(rec))
    notifyAccountChanged(storage)
    return true
  } catch (_) {
    return false
  }
}

// Writes the explicit guest record. Sign-out uses this.
// Returns true when written, false otherwise; never throws.
export function saveGuest(storage) {
  const s = store(storage)
  if (!s) return false
  try {
    s.setItem(ACCOUNT_KEY, JSON.stringify({ login: null, repo: null, branch: null }))
    notifyAccountChanged(storage)
    return true
  } catch (_) {
    return false
  }
}

// Removes the record, so the device reads as a guest with no record. Not for
// sign-out: that writes the guest record with saveGuest.
// Returns true when the record was removed, false otherwise; never throws.
export function clearAccount(storage) {
  const s = store(storage)
  if (!s) return false
  try {
    s.removeItem(ACCOUNT_KEY)
    notifyAccountChanged(storage)
    return true
  } catch (_) {
    return false
  }
}

// Storage events reach other tabs only. Notify open personal views in this
// page too; injected stores used by pure callers do not represent its account.
function notifyAccountChanged(storage) {
  if (storage || typeof window === 'undefined') return
  try { window.dispatchEvent(new CustomEvent('cupitor:account-changed')) } catch (_) {}
}

// { self, other } as { owner, repo, branch } or null. The owner without a
// repo of record writes to the owner repo; an other equal to self is none.
export function sources(state) {
  let self = null
  if (state.login && state.repo && state.branch) {
    self = { owner: state.login, repo: state.repo, branch: state.branch }
  } else if (isOwnerLogin(state.login)) {
    const entry = ownerEntryOf(state.login)
    self = { owner: state.login, repo: entry.repo, branch: entry.branch }
  }
  const o = state.other && !sameLogin(state.other.login, state.login)
    ? { owner: state.other.login, repo: state.other.repo, branch: state.other.branch }
    : null
  return { self, other: o }
}

// Whose local data a storage key belongs to, lowercased so a login's case
// never splits its data. An explicit owner record keeps the plain keys
// (where the pre-account data lives); any other login gets its own suffix.
// An absent account record is a guest too, so the owner's plain-key data is
// left intact until sign-in adopts the owner login. Guests get
// GUEST_STORAGE_OWNER, which no GitHub login can equal ('~' is never in
// one), so a guest's data never mixes with the owner's or a user's.
export const GUEST_STORAGE_OWNER = '~guest'
export function storageOwner(state) {
  return state.login ? state.login.toLowerCase() : GUEST_STORAGE_OWNER
}

export function scopedKey(base, state = loadAccount()) {
  const owner = storageOwner(state)
  return owner === OWNER.login ? base : `${base}@${owner}`
}

hydrateOwners()
