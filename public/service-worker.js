const LINKS_STORAGE_KEY = 'linkdrop-links'
const SAVE_COMMAND = 'save-current-page'
let badgeTimer

function isHttpUrl(value) {
  try {
    const url = new URL(value)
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

async function setSavedBadge() {
  await chrome.action.setBadgeBackgroundColor({ color: '#22c55e' })
  await chrome.action.setBadgeText({ text: '✓' })
  clearTimeout(badgeTimer)
  badgeTimer = setTimeout(() => {
    chrome.action.setBadgeText({ text: '' })
  }, 1500)
}

async function saveToVault(url, title) {
  if (!isHttpUrl(url)) return false

  const parsedUrl = new URL(url)
  const normalizedUrl = parsedUrl.href
  const stored = await chrome.storage.local.get(LINKS_STORAGE_KEY)
  const links = Array.isArray(stored[LINKS_STORAGE_KEY])
    ? stored[LINKS_STORAGE_KEY]
    : []

  if (links.some((link) => link?.url === normalizedUrl)) return false

  const link = {
    id: crypto.randomUUID(),
    url: normalizedUrl,
    title:
      typeof title === 'string' && title.trim()
        ? title.trim()
        : parsedUrl.hostname.replace(/^www\./, ''),
    description: '',
    favorite: false,
    createdAt: Date.now(),
  }

  await chrome.storage.local.set({
    [LINKS_STORAGE_KEY]: [link, ...links],
  })
  await setSavedBadge()
  return true
}

async function saveCurrentTab(tab) {
  if (!tab?.url) return
  await saveToVault(tab.url, tab.title)
}

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'linkdrop-save-page',
      title: 'Save page to LinkDrop',
      contexts: ['page'],
    })
    chrome.contextMenus.create({
      id: 'linkdrop-save-link',
      title: 'Save link to LinkDrop',
      contexts: ['link'],
    })
  })
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
  createContextMenus()
})

chrome.runtime.onStartup.addListener(createContextMenus)

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'linkdrop-save-link') {
    const linkUrl = info.linkUrl
    if (linkUrl && isHttpUrl(linkUrl)) {
      await saveToVault(
        linkUrl,
        new URL(linkUrl).hostname.replace(/^www\./, ''),
      )
    }
    return
  }

  if (info.menuItemId === 'linkdrop-save-page') {
    await saveCurrentTab(tab)
  }
})

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== SAVE_COMMAND) return
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  })
  await saveCurrentTab(tab)
})

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'LINKDROP_SAVED') {
    setSavedBadge()
  }
})
