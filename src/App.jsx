import {
  forwardRef,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import Button from './components/Button.jsx'
import FocusTrap from './components/FocusTrap.jsx'
import Icon from './components/Icon.jsx'
import Modal from './components/Modal.jsx'
import TextInput from './components/TextInput.jsx'
import {
  getConfidenceBand,
  rankSavedLinks,
} from './services/fieldMatching.js'
import {
  deleteLink,
  getLinks,
  getTheme,
  isSavedLink,
  mergeImportedLinks,
  restoreLink,
  saveLink,
  setTheme,
  updateLink,
} from './services/linkStorage.js'
import './App.css'

const DATE_FILTERS = [
  ['all', 'Any time'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'This week'],
  ['month', 'Last 30 days'],
]

function normalizeUrl(value) {
  const trimmedUrl = value.trim()
  if (!trimmedUrl) throw new TypeError('Enter a website address.')

  const looksLikeHostWithPort = /^[^/:?#]+:\d+(?:[/?#]|$)/.test(trimmedUrl)
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(trimmedUrl)
  const url = new URL(
    hasScheme && !looksLikeHostWithPort ? trimmedUrl : `https://${trimmedUrl}`,
  )

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname ||
    url.username ||
    url.password
  ) {
    throw new TypeError('Enter a valid http or https address.')
  }
  return url.href
}

function getLinkDetails(url) {
  const hostname = new URL(url).hostname.replace(/^www\./, '')
  return {
    hostname,
    monogram: hostname.charAt(0).toUpperCase(),
  }
}

function getAvatarHue(hostname) {
  let hash = 0
  for (const character of hostname) {
    hash = (hash * 31 + character.charCodeAt(0)) % 360
  }
  return hash
}

function getFaviconUrl(url) {
  const extensionId = globalThis.chrome?.runtime?.id
  if (!extensionId) return ''
  return `chrome-extension://${extensionId}/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`
}

function getTags(link) {
  const tags = Array.isArray(link.tags)
    ? link.tags
    : typeof link.tags === 'string'
      ? link.tags.split(',')
      : []
  return [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))]
}

function parseTags(value) {
  return [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))]
}

function matchesSearch(link, query) {
  if (!query) return true
  const hostname = getLinkDetails(link.url).hostname
  const searchableText = [
    link.title,
    link.url,
    hostname,
    link.description ?? '',
    ...getTags(link),
  ]
  return searchableText.some((value) => value.toLowerCase().includes(query))
}

function getDateGroup(timestamp, now) {
  const date = new Date(timestamp)
  const startOfToday = new Date(now)
  startOfToday.setHours(0, 0, 0, 0)
  const startOfYesterday = new Date(startOfToday)
  startOfYesterday.setDate(startOfYesterday.getDate() - 1)

  if (date >= startOfToday) return 'Today'
  if (date >= startOfYesterday) return 'Yesterday'

  const startOfWeek = new Date(startOfToday)
  const daysSinceMonday = (startOfWeek.getDay() + 6) % 7
  startOfWeek.setDate(startOfWeek.getDate() - daysSinceMonday)
  return date >= startOfWeek ? 'This week' : 'Earlier'
}

function isWithinDateFilter(link, range, now) {
  if (range === 'all') return true
  const linkDate = new Date(link.createdAt)
  const startOfToday = new Date(now)
  startOfToday.setHours(0, 0, 0, 0)

  if (range === 'today') return linkDate >= startOfToday
  if (range === 'yesterday') {
    const startOfYesterday = new Date(startOfToday)
    startOfYesterday.setDate(startOfYesterday.getDate() - 1)
    return linkDate >= startOfYesterday && linkDate < startOfToday
  }
  if (range === 'week') {
    const startOfWeek = new Date(startOfToday)
    const daysSinceMonday = (startOfWeek.getDay() + 6) % 7
    startOfWeek.setDate(startOfWeek.getDate() - daysSinceMonday)
    return linkDate >= startOfWeek
  }
  if (range === 'month') {
    return linkDate >= new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
  }
  return true
}

function getRelativeTimestamp(timestamp, now) {
  const ageInMinutes = Math.max(0, Math.floor((now - timestamp) / 60000))
  if (ageInMinutes < 60) return `${ageInMinutes}m`
  if (ageInMinutes < 1440) return `${Math.floor(ageInMinutes / 60)}h`
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })
}

function groupByDate(links, now) {
  const groups = new Map([
    ['Today', []],
    ['Yesterday', []],
    ['This week', []],
    ['Earlier', []],
  ])
  for (const link of links) {
    groups.get(getDateGroup(link.createdAt, now)).push(link)
  }
  return [...groups].filter(([, items]) => items.length > 0)
}

function isSavablePage(url) {
  if (typeof url !== 'string') return false
  try {
    const parsedUrl = new URL(url)
    if (
      !['http:', 'https:'].includes(parsedUrl.protocol) ||
      parsedUrl.username ||
      parsedUrl.password
    ) {
      return false
    }
    if (parsedUrl.hostname === 'chromewebstore.google.com') return false
    if (
      parsedUrl.hostname === 'chrome.google.com' &&
      parsedUrl.pathname.startsWith('/webstore')
    ) {
      return false
    }
    return true
  } catch {
    return false
  }
}

function isScannedUrlField(value) {
  const textProperties = [
    'tagName',
    'type',
    'label',
    'placeholder',
    'name',
    'id',
    'ariaLabel',
    'nearbyText',
    'fieldId',
  ]
  return (
    value !== null &&
    typeof value === 'object' &&
    textProperties.every((property) => typeof value[property] === 'string') &&
    ['high', 'likely'].includes(value.confidence)
  )
}

function getActivePage() {
  if (globalThis.chrome?.tabs?.query) {
    return globalThis.chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => ({
        id: tab?.id ?? null,
        url: tab?.url ?? '',
        title: tab?.title ?? '',
      }))
  }
  return Promise.resolve({
    id: null,
    url: window.location.href,
    title: document.title,
  })
}

function notifySaved() {
  const sendMessage = globalThis.chrome?.runtime?.sendMessage
  if (!sendMessage) return
  sendMessage({ type: 'LINKDROP_SAVED' }).catch((error) => {
    console.error('Unable to notify the extension that a link was saved.', error)
  })
}

function LinkRow({
  link,
  currentTime,
  index,
  tabIndex,
  highlighted,
  rowRef,
  onRowFocus,
  onRowKeyDown,
  onToggleFavorite,
  onEdit,
  onDelete,
}) {
  const [failedFaviconUrl, setFailedFaviconUrl] = useState('')
  const { hostname, monogram } = getLinkDetails(link.url)
  const faviconUrl = getFaviconUrl(link.url)

  return (
    <article
      className={`link-row${highlighted ? ' is-highlighted' : ''}`}
      role="listitem"
    >
      <a
        ref={rowRef}
        className="link-row__main"
        href={link.url}
        target="_blank"
        rel="noreferrer"
        title={link.url}
        aria-label={`${link.title}, ${hostname}`}
        tabIndex={tabIndex}
        onFocus={() => onRowFocus(link.id)}
        onKeyDown={(event) => onRowKeyDown(event, index)}
      >
        <span
          className="link-row__avatar"
          style={{ '--avatar-hue': getAvatarHue(hostname) }}
          aria-hidden="true"
        >
          {faviconUrl && failedFaviconUrl !== faviconUrl ? (
            <img
              src={faviconUrl}
              alt=""
              width="20"
              height="20"
              onError={() => setFailedFaviconUrl(faviconUrl)}
            />
          ) : (
            monogram
          )}
        </span>
        <span className="link-row__copy">
          <span className="link-row__title">{link.title}</span>
          <span className="link-row__domain">{hostname}</span>
        </span>
        <time
          className="link-row__time"
          dateTime={new Date(link.createdAt).toISOString()}
          title={new Date(link.createdAt).toLocaleString()}
        >
          {getRelativeTimestamp(link.createdAt, currentTime)}
        </time>
      </a>
      <div className="link-row__actions">
        <Button
          variant="icon"
          className={link.favorite ? 'is-favorite' : ''}
          title={link.favorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-label={link.favorite ? 'Remove from favorites' : 'Add to favorites'}
          aria-pressed={link.favorite}
          onClick={(event) => {
            event.stopPropagation()
            onToggleFavorite(link)
          }}
        >
          <Icon name="star" size={16} />
        </Button>
        <Button
          variant="icon"
          title={`Edit ${link.title}`}
          aria-label={`Edit ${link.title}`}
          onClick={(event) => {
            event.stopPropagation()
            onEdit(link)
          }}
        >
          <Icon name="edit" size={16} />
        </Button>
        <Button
          variant="icon"
          className="link-row__delete"
          title={`Delete ${link.title}`}
          aria-label={`Delete ${link.title}`}
          onClick={(event) => {
            event.stopPropagation()
            onDelete(link)
          }}
        >
          <Icon name="trash" size={16} />
        </Button>
      </div>
    </article>
  )
}

const ForwardedLinkRow = forwardRef((props, ref) => (
  <LinkRow {...props} rowRef={ref} />
))
ForwardedLinkRow.displayName = 'LinkRow'

function SkeletonList() {
  return (
    <div className="skeleton-list" role="status" aria-label="Loading saved links">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <span className="skeleton-row__avatar" />
          <span className="skeleton-row__copy">
            <span />
            <span />
          </span>
        </div>
      ))}
    </div>
  )
}

function App() {
  const [links, setLinks] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [activeView, setActiveView] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [dateRange, setDateRange] = useState('all')
  const [selectedTag, setSelectedTag] = useState('all')
  const [theme, setThemeState] = useState('system')
  const [activePage, setActivePage] = useState({ id: null, url: '', title: '' })
  const [openPopover, setOpenPopover] = useState('')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false)
  const [editingLinkId, setEditingLinkId] = useState(null)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [tagInput, setTagInput] = useState('')
  const [formErrors, setFormErrors] = useState({ url: '', title: '' })
  const [toast, setToast] = useState(null)
  const [scanStatus, setScanStatus] = useState('')
  const [scanFields, setScanFields] = useState([])
  const [fillResults, setFillResults] = useState([])
  const [fillStatus, setFillStatus] = useState('')
  const [canUndoFill, setCanUndoFill] = useState(false)
  const [scannedTabId, setScannedTabId] = useState(null)
  const [isScanningFields, setIsScanningFields] = useState(false)
  const [isUndoingFill, setIsUndoingFill] = useState(false)
  const [highlightedLinkId, setHighlightedLinkId] = useState('')
  const [focusedLinkId, setFocusedLinkId] = useState('')
  const [currentTime, setCurrentTime] = useState(Date.now)

  const searchRef = useRef(null)
  const fileInputRef = useRef(null)
  const rowAnchorsRef = useRef(new Map())
  const filterTriggerRef = useRef(null)
  const menuTriggerRef = useRef(null)
  const popoverRef = useRef(null)
  const toastTimerRef = useRef(null)
  const highlightTimerRef = useRef(null)
  const activeTabIdRef = useRef(null)

  const favorites = useMemo(
    () => links.filter((link) => link.favorite),
    [links],
  )
  const tags = useMemo(
    () => [...new Set(links.flatMap(getTags))].sort((a, b) => a.localeCompare(b)),
    [links],
  )
  const currentDate = useMemo(() => new Date(currentTime), [currentTime])

  const filteredLinks = useMemo(() => {
    return links
      .filter(
        (link) =>
          (activeView !== 'favorites' || link.favorite) &&
          matchesSearch(link, debouncedQuery) &&
          isWithinDateFilter(link, dateRange, currentDate) &&
          (selectedTag === 'all' || getTags(link).includes(selectedTag)),
      )
      .sort((left, right) => right.createdAt - left.createdAt)
  }, [links, activeView, debouncedQuery, dateRange, selectedTag, currentDate])
  const groupedLinks = useMemo(
    () => groupByDate(filteredLinks, currentDate),
    [filteredLinks, currentDate],
  )
  const allLinkIds = useMemo(
    () => filteredLinks.map((link) => link.id),
    [filteredLinks],
  )
  const rovingLinkId = allLinkIds.includes(focusedLinkId)
    ? focusedLinkId
    : allLinkIds[0]
  const activePageUrl = isSavablePage(activePage.url)
    ? normalizeUrl(activePage.url)
    : ''
  const currentPageLink = activePageUrl
    ? links.find((link) => new URL(link.url).href === activePageUrl)
    : null
  const pageTitle =
    activePage.title.trim() ||
    (activePageUrl ? getLinkDetails(activePageUrl).hostname : 'Current page')
  const hasActiveFilters = dateRange !== 'all' || selectedTag !== 'all'

  const showToast = useCallback((message, options = {}) => {
    clearTimeout(toastTimerRef.current)
    const nextToast = {
      id: crypto.randomUUID(),
      message,
      action: options.action ?? null,
    }
    setToast(nextToast)
    if (options.duration !== 0) {
      toastTimerRef.current = setTimeout(
        () => setToast((current) => (current?.id === nextToast.id ? null : current)),
        options.duration ?? 3500,
      )
    }
  }, [])

  const dismissToast = useCallback(() => {
    clearTimeout(toastTimerRef.current)
    setToast(null)
  }, [])

  useEffect(() => {
    let isMounted = true
    async function loadInitialState() {
      try {
        const [storedLinks, storedTheme] = await Promise.all([
          getLinks(),
          getTheme(),
        ])
        if (!isMounted) return
        const validLinks = storedLinks.filter(isSavedLink)
        setLinks(validLinks.sort((left, right) => right.createdAt - left.createdAt))
        setThemeState(storedTheme)
      } catch (error) {
        console.error('Unable to load LinkDrop data from storage.', error)
        if (isMounted) showToast('Saved links could not be loaded.')
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    loadInitialState()
    const storageChanges = globalThis.chrome?.storage?.onChanged
    function handleStorageChange(changes, areaName) {
      if (areaName !== 'local') return
      if (changes['linkdrop-links']) {
        const nextLinks = changes['linkdrop-links'].newValue
        if (Array.isArray(nextLinks)) {
          setLinks(
            nextLinks
              .filter(isSavedLink)
              .sort((left, right) => right.createdAt - left.createdAt),
          )
        }
      }
      if (changes['linkdrop-theme']) {
        setThemeState(
          ['light', 'dark'].includes(changes['linkdrop-theme'].newValue)
            ? changes['linkdrop-theme'].newValue
            : 'system',
        )
      }
    }
    storageChanges?.addListener(handleStorageChange)

    return () => {
      isMounted = false
      storageChanges?.removeListener(handleStorageChange)
      clearTimeout(toastTimerRef.current)
      clearTimeout(highlightTimerRef.current)
    }
  }, [showToast])

  useEffect(() => {
    if (theme === 'system') {
      delete document.documentElement.dataset.theme
    } else {
      document.documentElement.dataset.theme = theme
    }
  }, [theme])

  useEffect(() => {
    const timeout = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim().toLowerCase())
    }, 120)
    return () => clearTimeout(timeout)
  }, [searchQuery])

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    let isMounted = true
    const chromeTabs = globalThis.chrome?.tabs
    async function refreshActivePage() {
      try {
        const page = await getActivePage()
        if (!isMounted) return
        activeTabIdRef.current = page.id
        setActivePage(page)
      } catch (error) {
        console.error('Unable to read the current browser tab.', error)
        if (isMounted) setActivePage({ id: null, url: '', title: '' })
      }
    }

    refreshActivePage()
    function handleActivated() {
      refreshActivePage()
    }
    function handleUpdated(tabId) {
      if (tabId === activeTabIdRef.current) refreshActivePage()
    }
    chromeTabs?.onActivated?.addListener(handleActivated)
    chromeTabs?.onUpdated?.addListener(handleUpdated)

    return () => {
      isMounted = false
      chromeTabs?.onActivated?.removeListener(handleActivated)
      chromeTabs?.onUpdated?.removeListener(handleUpdated)
    }
  }, [])

  useEffect(() => {
    if (!openPopover) return undefined

    function closeOnOutsideClick(event) {
      const trigger =
        openPopover === 'filter'
          ? filterTriggerRef.current
          : menuTriggerRef.current
      if (
        !popoverRef.current?.contains(event.target) &&
        !trigger?.contains(event.target)
      ) {
        setOpenPopover('')
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [openPopover])

  useEffect(() => {
    function handleGlobalKeyDown(event) {
      const target = event.target
      const isTyping =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

      if (event.key === '/' && !isTyping && !event.ctrlKey && !event.metaKey) {
        event.preventDefault()
        searchRef.current?.focus()
        return
      }
      if (
        event.key === 'Escape' &&
        !openPopover &&
        target === searchRef.current &&
        searchQuery
      ) {
        setSearchQuery('')
      }
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [openPopover, searchQuery])

  async function persist(operation, errorMessage) {
    try {
      const nextLinks = await operation()
      setLinks(
        nextLinks
          .filter(isSavedLink)
          .sort((left, right) => right.createdAt - left.createdAt),
      )
      return true
    } catch (error) {
      console.error(errorMessage, error)
      showToast(
        error instanceof Error
          ? `Could not save changes: ${error.message}`
          : 'Could not save changes to storage.',
      )
      return false
    }
  }

  function closeLinkModal() {
    setIsModalOpen(false)
    setEditingLinkId(null)
    setTitle('')
    setUrl('')
    setDescription('')
    setTagInput('')
    setFormErrors({ url: '', title: '' })
  }

  function openAddLinkModal() {
    setOpenPopover('')
    setEditingLinkId(null)
    setTitle('')
    setUrl('')
    setDescription('')
    setTagInput('')
    setFormErrors({ url: '', title: '' })
    setIsModalOpen(true)
  }

  function openEditLinkModal(link) {
    setOpenPopover('')
    setEditingLinkId(link.id)
    setTitle(link.title)
    setUrl(link.url)
    setDescription(link.description ?? '')
    setTagInput(getTags(link).join(', '))
    setFormErrors({ url: '', title: '' })
    setIsModalOpen(true)
  }

  function highlightLink(id) {
    setHighlightedLinkId(id)
    clearTimeout(highlightTimerRef.current)
    highlightTimerRef.current = setTimeout(
      () => setHighlightedLinkId(''),
      2400,
    )
    requestAnimationFrame(() => {
      rowAnchorsRef.current.get(id)?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      })
    })
  }

  async function handleSaveLink(event) {
    event.preventDefault()
    const trimmedTitle = title.trim()
    const nextErrors = {
      url: url.trim() ? '' : 'Enter a website address.',
      title: trimmedTitle ? '' : 'Enter a title for this link.',
    }
    if (nextErrors.url || nextErrors.title) {
      setFormErrors(nextErrors)
      return
    }

    let normalizedUrl
    try {
      normalizedUrl = normalizeUrl(url)
    } catch {
      setFormErrors((errors) => ({
        ...errors,
        url: 'Enter a valid http or https website address.',
      }))
      return
    }

    const isEditing = editingLinkId !== null
    if (
      links.some(
        (link) =>
          link.id !== editingLinkId &&
          new URL(link.url).href === normalizedUrl,
      )
    ) {
      setFormErrors({ url: 'This URL is already saved.', title: '' })
      return
    }

    const newLinkId = isEditing ? null : crypto.randomUUID()
    const changes = {
      url: normalizedUrl,
      title: trimmedTitle,
      description: description.trim(),
      tags: parseTags(tagInput),
    }
    const saved = await persist(
      () => {
        if (isEditing) return updateLink(editingLinkId, changes)
        return saveLink({
          id: newLinkId,
          ...changes,
          favorite: false,
          createdAt: new Date().getTime(),
        })
      },
      isEditing
        ? 'Unable to update a saved link.'
        : 'Unable to save a new link.',
    )
    if (!saved) return

    closeLinkModal()
    if (isEditing) {
      showToast('Changes saved.')
    } else {
      setActiveView('all')
      setSearchQuery('')
      setDateRange('all')
      setSelectedTag('all')
      highlightLink(newLinkId)
      showToast('Saved.')
    }
  }

  async function handleToggleFavorite(link) {
    const saved = await persist(
      () => updateLink(link.id, { favorite: !link.favorite }),
      'Unable to update the favorite status.',
    )
    if (saved) showToast(link.favorite ? 'Removed from favorites.' : 'Added to favorites.')
  }

  async function handleSaveCurrentPage() {
    try {
      const page = await getActivePage()
      if (!isSavablePage(page.url)) {
        showToast('Only regular http and https pages can be saved.')
        return
      }
      const normalizedUrl = normalizeUrl(page.url)
      const existing = links.find(
        (link) => new URL(link.url).href === normalizedUrl,
      )
      if (existing) {
        showToast('This page is already saved.')
        return
      }
      const parsedUrl = new URL(normalizedUrl)
      const link = {
        id: crypto.randomUUID(),
        url: normalizedUrl,
        title: page.title.trim() || parsedUrl.hostname.replace(/^www\./, ''),
        description: '',
        favorite: false,
        createdAt: new Date().getTime(),
      }
      const saved = await persist(
        () => saveLink(link),
        'Unable to save the current page.',
      )
      if (!saved) return

      setActiveView('all')
      setSearchQuery('')
      setDateRange('all')
      setSelectedTag('all')
      notifySaved()
      highlightLink(link.id)
      showToast('Saved.')
    } catch (error) {
      console.error('Unable to save the current browser page.', error)
      showToast(
        error instanceof Error ? error.message : 'Unable to save this page.',
      )
    }
  }

  async function handleDeleteLink(link) {
    setLinks((currentLinks) =>
      currentLinks.filter((savedLink) => savedLink.id !== link.id),
    )
    try {
      const nextLinks = await deleteLink(link.id)
      setLinks(
        nextLinks
          .filter(isSavedLink)
          .sort((left, right) => right.createdAt - left.createdAt),
      )
      showToast('Link deleted.', {
        duration: 5000,
        action: {
          label: 'Undo',
          onClick: () => handleUndoDelete(link),
        },
      })
    } catch (error) {
      console.error('Unable to delete the saved link.', error)
      setLinks((currentLinks) =>
        [...currentLinks, link].sort((left, right) => right.createdAt - left.createdAt),
      )
      showToast(
        error instanceof Error ? error.message : 'Unable to delete this link.',
      )
    }
  }

  async function handleUndoDelete(link) {
    dismissToast()
    try {
      const nextLinks = await restoreLink(link)
      if (!nextLinks.some((savedLink) => savedLink.id === link.id)) {
        showToast('Undo was unavailable because this URL is already saved.')
        return
      }
      setLinks(
        nextLinks
          .filter(isSavedLink)
          .sort((left, right) => right.createdAt - left.createdAt),
      )
      showToast('Link restored.')
    } catch (error) {
      console.error('Unable to restore the deleted link.', error)
      showToast('Unable to undo the deletion.')
    }
  }

  async function handleThemeChange(event) {
    const nextTheme = event.target.value
    const previousTheme = theme
    setThemeState(nextTheme)
    try {
      await setTheme(nextTheme)
    } catch (error) {
      console.error('Unable to save the LinkDrop theme preference.', error)
      setThemeState(previousTheme)
      showToast('Theme preference could not be saved.')
    }
  }

  function handleExport() {
    setOpenPopover('')
    const contents = JSON.stringify(
      { version: 1, exportedAt: new Date().toISOString(), links },
      null,
      2,
    )
    const objectUrl = URL.createObjectURL(
      new Blob([contents], { type: 'application/json' }),
    )
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = `linkdrop-backup-${new Date().toISOString().slice(0, 10)}.json`
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
    showToast('Export ready.')
  }

  async function handleImport(event) {
    const [file] = event.target.files ?? []
    event.target.value = ''
    setOpenPopover('')
    if (!file) return

    try {
      if (file.size > 5 * 1024 * 1024) {
        throw new TypeError('Import files must be smaller than 5 MB.')
      }
      const contents = JSON.parse(await file.text())
      const importedItems = Array.isArray(contents)
        ? contents
        : Array.isArray(contents?.links)
          ? contents.links
          : []
      const validItems = importedItems.filter(isSavedLink)
      if (validItems.length === 0) {
        throw new TypeError('The selected JSON contains no valid saved links.')
      }
      const previousCount = links.length
      const nextLinks = await mergeImportedLinks(validItems)
      setLinks(
        nextLinks
          .filter(isSavedLink)
          .sort((left, right) => right.createdAt - left.createdAt),
      )
      showToast(`${nextLinks.length - previousCount} links imported.`)
    } catch (error) {
      console.error('Unable to import saved links.', error)
      showToast(
        error instanceof Error ? error.message : 'Unable to import this file.',
      )
    }
  }

  function getFillResultCount(results, status) {
    return results.filter((result) => result.status === status).length
  }

  async function sendFillMessage(type, payload = {}, tabId = scannedTabId) {
    if (
      typeof tabId !== 'number' ||
      !globalThis.chrome?.tabs?.query ||
      !globalThis.chrome?.tabs?.sendMessage
    ) {
      throw new Error('Scan the active page again before filling fields.')
    }
    const [activeTab] = await globalThis.chrome.tabs.query({
      active: true,
      currentWindow: true,
    })
    if (activeTab?.id !== tabId) {
      throw new Error('The active tab changed. Scan that page before filling.')
    }
    const response = await globalThis.chrome.tabs.sendMessage(tabId, {
      type,
      ...payload,
    })
    if (
      !Array.isArray(response?.results) ||
      !response.results.every(
        (result) =>
          result &&
          typeof result.fieldId === 'string' &&
          ['success', 'failed'].includes(result.status) &&
          (result.reason === undefined || typeof result.reason === 'string'),
      )
    ) {
      throw new Error('The page script returned an invalid result.')
    }
    return response
  }

  async function handleScanFields() {
    setOpenPopover('')
    setScanStatus('')
    setScanFields([])
    setFillResults([])
    setFillStatus('')
    setCanUndoFill(false)
    setScannedTabId(null)
    setIsScanningFields(true)
    try {
      if (
        !globalThis.chrome?.tabs?.query ||
        !globalThis.chrome?.tabs?.sendMessage ||
        !globalThis.chrome.scripting?.executeScript ||
        !globalThis.chrome.permissions?.request
      ) {
        throw new Error('Scanning page fields is only available in LinkDrop.')
      }

      const [activeTab] = await globalThis.chrome.tabs.query({
        active: true,
        currentWindow: true,
      })
      if (typeof activeTab?.id !== 'number' || !activeTab.url) {
        throw new Error('Chrome could not identify the active page.')
      }
      const activeUrl = new URL(activeTab.url)
      if (!['http:', 'https:'].includes(activeUrl.protocol)) {
        throw new Error('Only regular http and https pages can be scanned.')
      }

      const allowed = await globalThis.chrome.permissions.request({
        origins: [`${activeUrl.protocol}//${activeUrl.hostname}/*`],
      })
      if (!allowed) {
        throw new Error('Allow LinkDrop to access this site to scan it.')
      }
      await globalThis.chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content-script.js'],
      })
      const response = await globalThis.chrome.tabs.sendMessage(activeTab.id, {
        type: 'LINKDROP_SCAN_VISIBLE_FIELDS',
      })
      if (
        !Array.isArray(response?.fields) ||
        !response.fields.every(isScannedUrlField)
      ) {
        throw new Error('The active page returned an invalid scan result.')
      }

      const preparedFields = response.fields.map((field, index) => {
        const candidates = rankSavedLinks(field, links)
        const confidenceBand = getConfidenceBand(candidates)
        return {
          ...field,
          scanId: `scan-field-${index}`,
          candidates,
          confidenceBand,
          selectedLinkId: candidates[0]?.id ?? '',
          included: confidenceBand === 'high',
        }
      })
      const strongMatches = preparedFields.filter(
        (field) => field.confidenceBand === 'high',
      )
      setScannedTabId(activeTab.id)
      setScanFields(strongMatches)
      setScanStatus(
        response.fields.length === 0
          ? 'No likely URL fields found.'
          : strongMatches.length === 0
            ? 'No strong saved-link matches found.'
            : `${strongMatches.length} strong ${
                strongMatches.length === 1 ? 'match' : 'matches'
              } found.`,
      )

      const operations = strongMatches
        .filter((field) => field.included && field.selectedLinkId)
        .flatMap((field) => {
          const link = links.find(
            (savedLink) =>
              savedLink.id === field.selectedLinkId && isSavedLink(savedLink),
          )
          return link
            ? [{ fieldId: field.fieldId, value: link.url, fillIfEmpty: true }]
            : []
        })

      if (operations.length === 0) {
        setFillStatus('No empty strong-match fields were available to fill.')
      } else {
        const fillResponse = await sendFillMessage(
          'LINKDROP_FILL_FIELDS',
          { operations },
          activeTab.id,
        )
        setFillResults(fillResponse.results)
        setCanUndoFill(fillResponse.undoable === true)
        setFillStatus(
          `${getFillResultCount(fillResponse.results, 'success')} filled; ${getFillResultCount(
            fillResponse.results,
            'failed',
          )} left unchanged.`,
        )
      }
    } catch (error) {
      console.error('Unable to scan or fill the active page.', error)
      showToast(
        error instanceof Error
          ? error.message
          : 'Unable to scan the active page.',
      )
    } finally {
      setIsScanningFields(false)
    }
  }

  async function handleUndoLastFill() {
    setIsUndoingFill(true)
    try {
      const response = await sendFillMessage('LINKDROP_UNDO_LAST_FILL')
      setFillResults(response.results)
      setCanUndoFill(false)
      setFillStatus(
        `${getFillResultCount(response.results, 'success')} restored; ${getFillResultCount(
          response.results,
          'failed',
        )} left unchanged.`,
      )
    } catch (error) {
      console.error('Unable to undo the last page fill.', error)
      showToast(error instanceof Error ? error.message : 'Unable to undo the last fill.')
    } finally {
      setIsUndoingFill(false)
    }
  }

  function handleRowKeyDown(event, index) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const offset = event.key === 'ArrowDown' ? 1 : -1
      const nextLinkId = allLinkIds[index + offset]
      if (nextLinkId) rowAnchorsRef.current.get(nextLinkId)?.focus()
      return
    }

    const link = filteredLinks[index]
    if (!link) return
    if (event.key === 'Delete') {
      event.preventDefault()
      handleDeleteLink(link)
    } else if (event.key.toLowerCase() === 'f') {
      event.preventDefault()
      handleToggleFavorite(link)
    }
  }

  function togglePopover(name) {
    setOpenPopover((current) => (current === name ? '' : name))
  }

  const themeIcon = theme === 'light' ? 'sun' : theme === 'dark' ? 'moon' : 'monitor'

  return (
    <div className="app-shell">
      <header className="top-controls">
        <div className="search-bar">
          <Icon name="search" size={18} />
          <input
            ref={searchRef}
            type="search"
            aria-label="Search links"
            placeholder="Search links…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          <kbd aria-hidden="true">/</kbd>
        </div>
        <div className="toolbar">
          <nav className="view-tabs" aria-label="Link views">
            <button
              type="button"
              className={`view-tab${activeView === 'all' ? ' is-active' : ''}`}
              aria-current={activeView === 'all' ? 'page' : undefined}
              onClick={() => setActiveView('all')}
            >
              All <span>{links.length}</span>
            </button>
            <button
              type="button"
              className={`view-tab${activeView === 'favorites' ? ' is-active' : ''}`}
              aria-current={activeView === 'favorites' ? 'page' : undefined}
              onClick={() => setActiveView('favorites')}
            >
              Favorites <span>{favorites.length}</span>
            </button>
          </nav>
          <div className="toolbar__actions">
            <div className="popover-anchor">
              <Button
                ref={filterTriggerRef}
                variant="icon"
                className="toolbar-icon"
                aria-label="Filter links"
                aria-expanded={openPopover === 'filter'}
                title="Filter links"
                onClick={() => togglePopover('filter')}
              >
                <Icon name="filter" size={18} />
                {hasActiveFilters && <span className="filter-dot" />}
              </Button>
              {openPopover === 'filter' && (
                <FocusTrap
                  className="popover filter-popover"
                  onEscape={() => setOpenPopover('')}
                  ref={popoverRef}
                >
                  <label className="filter-control">
                    <span>Date added</span>
                    <select
                      value={dateRange}
                      onChange={(event) => setDateRange(event.target.value)}
                    >
                      {DATE_FILTERS.map(([value, label]) => (
                        <option value={value} key={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="filter-control">
                    <span>Tag</span>
                    <select
                      value={selectedTag}
                      onChange={(event) => setSelectedTag(event.target.value)}
                    >
                      <option value="all">All tags</option>
                      {tags.map((tag) => (
                        <option value={tag} key={tag}>
                          {tag}
                        </option>
                      ))}
                    </select>
                  </label>
                  {hasActiveFilters && (
                    <button
                      className="popover__text-action"
                      type="button"
                      onClick={() => {
                        setDateRange('all')
                        setSelectedTag('all')
                        setOpenPopover('')
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </FocusTrap>
              )}
            </div>
            <div className="popover-anchor">
              <Button
                ref={menuTriggerRef}
                variant="icon"
                className="toolbar-icon"
                aria-label="More actions"
                aria-expanded={openPopover === 'menu'}
                title="More actions"
                onClick={() => togglePopover('menu')}
              >
                <Icon name="more" size={19} />
              </Button>
              {openPopover === 'menu' && (
                <FocusTrap
                  className="popover menu-popover"
                  onEscape={() => setOpenPopover('')}
                  ref={popoverRef}
                >
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setOpenPopover('')
                      fileInputRef.current?.click()
                    }}
                  >
                    <Icon name="upload" size={16} />
                    Import JSON
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={handleExport}
                  >
                    <Icon name="download" size={16} />
                    Export JSON
                  </button>
                  <label className="filter-control menu-theme">
                    <span>
                      <Icon name={themeIcon} size={16} />
                      Theme
                    </span>
                    <select value={theme} onChange={handleThemeChange}>
                      <option value="system">System</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setOpenPopover('')
                      setIsShortcutsOpen(true)
                    }}
                  >
                    <Icon name="keyboard" size={16} />
                    Keyboard shortcuts
                  </button>
                  <div className="menu-divider" />
                  <button
                    type="button"
                    className="menu-item"
                    onClick={openAddLinkModal}
                  >
                    <Icon name="plus" size={16} />
                    Add link manually
                  </button>
                  <button
                    type="button"
                    className="menu-item"
                    onClick={handleScanFields}
                    disabled={isScanningFields}
                  >
                    <Icon name="scan" size={16} />
                    {isScanningFields ? 'Scanning…' : 'Scan & fill fields'}
                  </button>
                </FocusTrap>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="link-list-scroll">
        {scanStatus && (
          <section className="scan-summary" aria-label="Scan results">
            <div className="scan-summary__heading">
              <p role="status" aria-live="polite">
                {scanStatus}
                {fillStatus && <span> {fillStatus}</span>}
              </p>
              {canUndoFill && (
                <Button
                  variant="secondary"
                  className="scan-summary__undo"
                  onClick={handleUndoLastFill}
                  disabled={isUndoingFill || isScanningFields}
                >
                  <Icon name="undo" size={15} />
                  {isUndoingFill ? 'Undoing…' : 'Undo'}
                </Button>
              )}
              <Button
                variant="icon"
                className="scan-summary__dismiss"
                aria-label="Dismiss scan results"
                title="Dismiss scan results"
                onClick={() => {
                  setScanStatus('')
                  setScanFields([])
                  setFillResults([])
                  setFillStatus('')
                }}
              >
                <Icon name="x" size={16} />
              </Button>
            </div>
            {scanFields.length > 0 && (
              <ul className="scan-summary__list">
                {scanFields.map((field) => {
                  const selectedLink = links.find(
                    (link) => link.id === field.selectedLinkId,
                  )
                  const result = fillResults.find(
                    (item) => item.fieldId === field.fieldId,
                  )
                  return (
                    <li key={field.fieldId}>
                      <span>
                        {field.label ||
                          field.ariaLabel ||
                          field.placeholder ||
                          field.name ||
                          'URL field'}
                      </span>
                      <span>{selectedLink?.title ?? 'Saved link unavailable'}</span>
                      <span className="scan-summary__confidence">Strong</span>
                      {result && (
                        <span
                          className={
                            result.status === 'success'
                              ? 'scan-summary__result is-success'
                              : 'scan-summary__result is-failure'
                          }
                        >
                          {result.status === 'success'
                            ? 'Filled'
                            : result.reason || 'Unchanged'}
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        <div className="list-content">
          {isLoading ? (
            <SkeletonList />
          ) : links.length === 0 ? (
            <div className="empty-state">
              <Icon name="inbox" size={24} />
              <p>Save your first link</p>
              <Button onClick={handleSaveCurrentPage}>
                <Icon name="bookmark" size={16} />
                Save this page
              </Button>
            </div>
          ) : filteredLinks.length === 0 ? (
            <div className="empty-state empty-state--results" role="status">
              {activeView === 'favorites' &&
              favorites.length === 0 &&
              !debouncedQuery &&
              !hasActiveFilters ? (
                <p>No favorites yet. Star a link to find it here.</p>
              ) : (
                <>
                  <p>
                    {debouncedQuery
                      ? `No links match “${searchQuery.trim()}”.`
                      : 'No links match these filters.'}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearchQuery('')
                      setDateRange('all')
                      setSelectedTag('all')
                    }}
                  >
                    Clear search
                  </Button>
                </>
              )}
            </div>
          ) : (
            <div className="grouped-list" role="list" aria-label="Saved links">
              {groupedLinks.map(([group, groupLinks]) => (
                <section className="date-group" key={group} aria-label={group}>
                  <h2>{group}</h2>
                  {groupLinks.map((link) => {
                    const index = allLinkIds.indexOf(link.id)
                    return (
                      <ForwardedLinkRow
                        key={link.id}
                        ref={(element) => {
                          if (element) rowAnchorsRef.current.set(link.id, element)
                          else rowAnchorsRef.current.delete(link.id)
                        }}
                        link={link}
                        currentTime={currentTime}
                        index={index}
                        tabIndex={
                          link.id === rovingLinkId ? 0 : -1
                        }
                        highlighted={highlightedLinkId === link.id}
                        onRowFocus={setFocusedLinkId}
                        onRowKeyDown={handleRowKeyDown}
                        onToggleFavorite={handleToggleFavorite}
                        onEdit={openEditLinkModal}
                        onDelete={handleDeleteLink}
                      />
                    )
                  })}
                </section>
              ))}
            </div>
          )}
        </div>
      </main>

      <footer className="save-bar">
        <div className="save-bar__page">
          <span
            className="save-bar__favicon"
            style={{
              '--avatar-hue': activePageUrl
                ? getAvatarHue(getLinkDetails(activePageUrl).hostname)
                : 0,
            }}
            aria-hidden="true"
          >
            {activePageUrl && getFaviconUrl(activePageUrl) ? (
              <img
                src={getFaviconUrl(activePageUrl)}
                alt=""
                onError={(event) => {
                  event.currentTarget.hidden = true
                }}
              />
            ) : (
              <Icon name="bookmark" size={15} />
            )}
          </span>
          <span className="save-bar__title" title={pageTitle}>
            {pageTitle}
          </span>
        </div>
        <div className="save-bar__actions">
          {currentPageLink ? (
            <>
              <Button variant="secondary" disabled aria-label="Page already saved">
                <Icon name="check" size={16} />
                Saved
              </Button>
              <a
                className="save-bar__open"
                href={currentPageLink.url}
                target="_blank"
                rel="noreferrer"
                title="Open saved page"
                aria-label="Open saved page in a new tab"
              >
                <Icon name="external" size={17} />
              </a>
            </>
          ) : (
            <Button
              onClick={handleSaveCurrentPage}
              disabled={!activePageUrl}
              title={
                activePageUrl
                  ? 'Save this page'
                  : 'Only regular http and https pages can be saved'
              }
            >
              <Icon name="bookmark" size={16} />
              Save
            </Button>
          )}
        </div>
      </footer>

      <input
        ref={fileInputRef}
        className="visually-hidden"
        type="file"
        accept="application/json,.json"
        aria-label="Import LinkDrop JSON"
        onChange={handleImport}
      />

      {toast && (
        <div className="toast-region" aria-live="polite" aria-atomic="true">
          <div className="toast">
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast__action"
                onClick={toast.action.onClick}
              >
                {toast.action.label}
              </button>
            )}
            <button
              type="button"
              className="toast__dismiss"
              title="Dismiss notification"
              aria-label="Dismiss notification"
              onClick={dismissToast}
            >
              <Icon name="x" size={15} />
            </button>
          </div>
        </div>
      )}

      {isModalOpen && (
        <Modal
          title={editingLinkId ? 'Edit link' : 'Add a link'}
          onClose={closeLinkModal}
        >
          <p className="modal-description">
            {editingLinkId
              ? 'Update this saved link.'
              : 'Save a page to find it here later.'}
          </p>
          <form className="link-form" onSubmit={handleSaveLink}>
            <TextInput
              id="link-url"
              label="Website URL"
              type="text"
              inputMode="url"
              placeholder="https://example.com"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                if (formErrors.url) {
                  setFormErrors((errors) => ({ ...errors, url: '' }))
                }
              }}
              error={formErrors.url}
              aria-required="true"
            />
            <TextInput
              id="link-title"
              label="Title"
              placeholder="A useful page"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
                if (formErrors.title) {
                  setFormErrors((errors) => ({ ...errors, title: '' }))
                }
              }}
              error={formErrors.title}
              aria-required="true"
            />
            <label className="form-field" htmlFor="link-description">
              <span className="form-field__label">Description</span>
              <textarea
                className="form-input form-input--textarea"
                id="link-description"
                placeholder="Optional note"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={2}
              />
            </label>
            <TextInput
              id="link-tags"
              label="Tags"
              placeholder="portfolio, reference"
              value={tagInput}
              onChange={(event) => setTagInput(event.target.value)}
            />
            <div className="modal-actions">
              <Button variant="secondary" onClick={closeLinkModal}>
                Cancel
              </Button>
              <Button type="submit">
                <Icon name="check" size={16} />
                {editingLinkId ? 'Save changes' : 'Save link'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {isShortcutsOpen && (
        <Modal title="Keyboard shortcuts" onClose={() => setIsShortcutsOpen(false)}>
          <dl className="shortcut-list">
            <div><dt>Focus search</dt><dd><kbd>/</kbd></dd></div>
            <div><dt>Close or clear</dt><dd><kbd>Esc</kbd></dd></div>
            <div><dt>Move between links</dt><dd><kbd>↑</kbd> <kbd>↓</kbd></dd></div>
            <div><dt>Delete focused link</dt><dd><kbd>Delete</kbd></dd></div>
            <div><dt>Toggle favorite</dt><dd><kbd>F</kbd></dd></div>
            <div><dt>Save current page</dt><dd><kbd>Alt</kbd> <kbd>Shift</kbd> <kbd>S</kbd></dd></div>
          </dl>
          <div className="modal-actions">
            <Button onClick={() => setIsShortcutsOpen(false)}>Done</Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default App
