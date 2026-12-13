const STORAGE_KEY = 'linkdrop-links'
const THEME_STORAGE_KEY = 'linkdrop-theme'

export function isSavedLink(value) {
  if (
    !value ||
    typeof value.id !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.url !== 'string' ||
    (value.description !== undefined &&
      typeof value.description !== 'string') ||
    (value.faviconUrl !== undefined &&
      typeof value.faviconUrl !== 'string') ||
    (value.tags !== undefined &&
      !(typeof value.tags === 'string' ||
        (Array.isArray(value.tags) &&
          value.tags.every((tag) => typeof tag === 'string')))) ||
    typeof value.favorite !== 'boolean' ||
    !Number.isFinite(value.createdAt)
  ) {
    return false
  }

  try {
    const url = new URL(value.url)
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}

function getChromeStorageArea() {
  return globalThis.chrome?.storage?.local ?? null
}

export async function getLinks() {
  const storageArea = getChromeStorageArea()
  let links

  if (storageArea) {
    const result = await storageArea.get(STORAGE_KEY)
    links = result[STORAGE_KEY]
  } else {
    const savedLinks = globalThis.localStorage.getItem(STORAGE_KEY)
    links = savedLinks === null ? undefined : JSON.parse(savedLinks)
  }

  if (links === undefined) return []
  if (!Array.isArray(links)) {
    throw new TypeError('Saved links must be a list.')
  }

  return links
}

async function storeLinks(links) {
  const storageArea = getChromeStorageArea()
  if (storageArea) {
    await storageArea.set({ [STORAGE_KEY]: links })
  } else {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(links))
  }

  return links
}

export async function saveLink(link) {
  const links = (await getLinks()).filter(isSavedLink)
  return storeLinks([link, ...links])
}

export async function updateLink(id, changes) {
  const links = (await getLinks()).filter(isSavedLink)
  const linkIndex = links.findIndex((link) => link.id === id)

  if (linkIndex === -1) {
    throw new Error(`Cannot update missing link "${id}".`)
  }

  const updatedLinks = [...links]
  updatedLinks[linkIndex] = { ...links[linkIndex], ...changes, id }

  return storeLinks(updatedLinks)
}

export async function deleteLink(id) {
  const links = (await getLinks()).filter(isSavedLink)
  return storeLinks(links.filter((link) => link.id !== id))
}

export async function restoreLink(link) {
  if (!isSavedLink(link)) throw new TypeError('Cannot restore an invalid link.')

  const links = (await getLinks()).filter(isSavedLink)
  if (links.some((item) => item.id === link.id || item.url === link.url)) {
    return links
  }
  return storeLinks([link, ...links])
}

export async function mergeImportedLinks(importedLinks) {
  const links = (await getLinks()).filter(isSavedLink)
  const ids = new Set(links.map((link) => link.id))
  const urls = new Set(links.map((link) => new URL(link.url).href))
  const mergedLinks = [...links]

  for (const link of importedLinks.filter(isSavedLink)) {
    const normalizedUrl = new URL(link.url).href
    if (ids.has(link.id) || urls.has(normalizedUrl)) continue
    ids.add(link.id)
    urls.add(normalizedUrl)
    mergedLinks.unshift(link)
  }

  return storeLinks(mergedLinks)
}

export async function getTheme() {
  const storageArea = getChromeStorageArea()
  let theme

  if (storageArea) {
    const result = await storageArea.get(THEME_STORAGE_KEY)
    theme = result[THEME_STORAGE_KEY]
  } else {
    theme = globalThis.localStorage.getItem(THEME_STORAGE_KEY)
  }

  return ['light', 'dark'].includes(theme) ? theme : 'system'
}

export async function setTheme(theme) {
  if (!['system', 'light', 'dark'].includes(theme)) {
    throw new TypeError('Unsupported LinkDrop theme.')
  }

  const storageArea = getChromeStorageArea()
  if (storageArea) {
    if (theme === 'system') {
      await storageArea.remove(THEME_STORAGE_KEY)
    } else {
      await storageArea.set({ [THEME_STORAGE_KEY]: theme })
    }
  } else if (theme === 'system') {
    globalThis.localStorage.removeItem(THEME_STORAGE_KEY)
  } else {
    globalThis.localStorage.setItem(THEME_STORAGE_KEY, theme)
  }

  return theme
}
