const STORAGE_KEY = 'linkdrop-links'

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
    typeof value.favorite !== 'boolean' ||
    !Number.isFinite(value.createdAt)
  ) {
    return false
  }

  try {
    return ['http:', 'https:'].includes(new URL(value.url).protocol)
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
