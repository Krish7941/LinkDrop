import { useEffect, useState } from 'react'
import Button from './components/Button.jsx'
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
  isSavedLink,
  saveLink,
  updateLink,
} from './services/linkStorage.js'
import './App.css'

function getLinkDetails(url) {
  const hostname = new URL(url).hostname.replace(/^www\./, '')

  return {
    hostname,
    monogram: hostname.charAt(0).toUpperCase(),
  }
}

function formatSavedDate(timestamp) {
  const minutesSinceSaved = Math.floor((Date.now() - timestamp) / 60000)

  if (minutesSinceSaved < 1) return 'Saved just now'
  if (minutesSinceSaved < 60) return `Saved ${minutesSinceSaved}m ago`
  if (minutesSinceSaved < 1440) {
    return `Saved ${Math.floor(minutesSinceSaved / 60)}h ago`
  }

  return `Saved ${new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  })}`
}

function matchesSearch(link, query) {
  if (!query) return true

  const tags = Array.isArray(link.tags)
    ? link.tags.filter((tag) => typeof tag === 'string').join(' ')
    : typeof link.tags === 'string'
      ? link.tags
      : ''
  const searchableText = [
    link.title,
    link.url,
    getLinkDetails(link.url).hostname,
    link.description ?? '',
    tags,
  ]

  return searchableText.some((value) =>
    value.toLowerCase().includes(query),
  )
}

function getDateAddedStart(dateAdded, now) {
  if (dateAdded === 'today') {
    const startOfToday = new Date(now)
    startOfToday.setHours(0, 0, 0, 0)
    return startOfToday.getTime()
  }
  if (dateAdded === 'week') return now - 7 * 24 * 60 * 60 * 1000
  if (dateAdded === 'month') return now - 30 * 24 * 60 * 60 * 1000
  return 0
}

function normalizeUrl(value) {
  const trimmedUrl = value.trim()
  if (!trimmedUrl) {
    throw new TypeError('Enter a website address.')
  }

  const looksLikeHostWithPort = /^[^/:?#]+:\d+(?:[/?#]|$)/.test(trimmedUrl)
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(trimmedUrl)
  const urlWithProtocol = hasScheme && !looksLikeHostWithPort
    ? trimmedUrl
    : `https://${trimmedUrl}`
  const parsedUrl = new URL(urlWithProtocol)

  if (
    !['http:', 'https:'].includes(parsedUrl.protocol) ||
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password
  ) {
    throw new TypeError('Enter an http or https address.')
  }

  return parsedUrl.href
}

function hasDuplicateUrl(links, normalizedUrl, exceptId) {
  return links.some(
    (link) =>
      link.id !== exceptId && new URL(link.url).href === normalizedUrl,
  )
}

function isSafeFaviconUrl(value) {
  if (typeof value !== 'string') return false
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) return true

  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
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
  ]

  return (
    value !== null &&
    typeof value === 'object' &&
    textProperties.every((property) => typeof value[property] === 'string') &&
    ['high', 'likely'].includes(value.confidence)
  )
}

function EmptyState({ isFavoritesView, onAddLink, onShowAll }) {
  return (
    <section className="empty-state" aria-live="polite">
      <div className="empty-state__art" aria-hidden="true">
        <Icon name={isFavoritesView ? 'star' : 'inbox'} size={25} />
      </div>
      <h2>{isFavoritesView ? 'No favorites yet' : 'Your link list is empty'}</h2>
      <p>
        {isFavoritesView
          ? 'Mark a saved link as a favorite and it will be waiting here.'
          : 'Keep the good stuff close. Add a link and find it here whenever you need it.'}
      </p>
      {isFavoritesView ? (
        <Button variant="secondary" onClick={onShowAll}>
          Browse all links
        </Button>
      ) : (
        <Button onClick={onAddLink}>
          <Icon name="plus" size={17} />
          Save your first link
        </Button>
      )}
    </section>
  )
}

function LinkCard({ link, onToggleFavorite, onEdit, onDelete }) {
  const { hostname, monogram } = getLinkDetails(link.url)
  const [faviconFailed, setFaviconFailed] = useState(false)
  const faviconUrl = isSafeFaviconUrl(link.faviconUrl) ? link.faviconUrl : ''

  return (
    <article className="link-card">
      <div className="link-card__monogram">
        {faviconUrl && !faviconFailed ? (
          <img
            className="link-card__favicon"
            src={faviconUrl}
            alt=""
            aria-hidden="true"
            onError={() => setFaviconFailed(true)}
          />
        ) : (
          <span aria-hidden="true">{monogram}</span>
        )}
      </div>
      <div className="link-card__content">
        <div className="link-card__meta">
          <span className="link-card__domain">{hostname}</span>
          <span className="link-card__separator" aria-hidden="true">
            ·
          </span>
          <span>{formatSavedDate(link.createdAt)}</span>
        </div>
        <a
          className="link-card__title"
          href={link.url}
          target="_blank"
          rel="noreferrer"
        >
          {link.title}
          <Icon name="arrow-up-right" size={15} />
        </a>
        {link.description && (
          <p className="link-card__description">{link.description}</p>
        )}
        <p className="link-card__url">{link.url}</p>
      </div>
      <div className="link-card__actions">
        <Button
          variant="icon"
          className={link.favorite ? 'is-favorite' : ''}
          aria-label={
            link.favorite ? 'Remove from favorites' : 'Add to favorites'
          }
          aria-pressed={link.favorite}
          onClick={() => onToggleFavorite(link.id)}
        >
          <Icon name="star" size={17} />
        </Button>
        <Button
          variant="icon"
          aria-label={`Edit ${link.title}`}
          onClick={() => onEdit(link)}
        >
          <Icon name="edit" size={17} />
        </Button>
        <Button
          variant="icon"
          className="link-card__delete"
          aria-label={`Delete ${link.title}`}
          onClick={() => onDelete(link.id)}
        >
          <Icon name="trash" size={17} />
        </Button>
      </div>
    </article>
  )
}

function App() {
  const [links, setLinks] = useState([])
  const [storageError, setStorageError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isScanningFields, setIsScanningFields] = useState(false)
  const [scanStatus, setScanStatus] = useState('')
  const [scanFields, setScanFields] = useState([])
  const [activeView, setActiveView] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [dateAdded, setDateAdded] = useState('all')
  const [dateAddedStart, setDateAddedStart] = useState(0)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLinkId, setEditingLinkId] = useState(null)
  const [pendingDeleteId, setPendingDeleteId] = useState(null)
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [formErrors, setFormErrors] = useState({ url: '', title: '' })

  const favorites = links.filter((link) => link.favorite)
  const searchTerm = searchQuery.trim().toLowerCase()
  const visibleLinks = links.filter(
    (link) =>
      (activeView !== 'favorites' || link.favorite) &&
      matchesSearch(link, searchTerm) &&
      link.createdAt >= dateAddedStart,
  )
  const hasActiveFilters = Boolean(searchTerm) || dateAdded !== 'all'
  const pendingDeleteLink = links.find((link) => link.id === pendingDeleteId)

  useEffect(() => {
    let isMounted = true

    async function loadLinks() {
      try {
        const savedLinks = await getLinks()
        const restoredLinks = savedLinks.filter(isSavedLink)

        if (!isMounted) return

        setLinks(restoredLinks)
        if (restoredLinks.length !== savedLinks.length) {
          setStorageError('Some saved links could not be restored.')
        }
      } catch (error) {
        console.error('Unable to load LinkDrop links from Chrome storage.', error)
        if (isMounted) {
          setStorageError(
            'Saved links could not be loaded. New links may not persist.',
          )
        }
      } finally {
        if (isMounted) setIsLoading(false)
      }
    }

    loadLinks()
    return () => {
      isMounted = false
    }
  }, [])

  async function persistLinks(operation, errorMessage) {
    try {
      const nextLinks = await operation()
      setLinks(nextLinks)
      setStorageError('')
      return true
    } catch (error) {
      console.error(errorMessage, error)
      setStorageError(
        error instanceof Error
          ? `Your changes could not be saved: ${error.message}`
          : 'Your changes could not be saved in storage.',
      )
      return false
    }
  }

  function closeModal() {
    setIsModalOpen(false)
    setEditingLinkId(null)
    setTitle('')
    setUrl('')
    setDescription('')
    setFormErrors({ url: '', title: '' })
  }

  function openAddLinkModal() {
    setEditingLinkId(null)
    setTitle('')
    setUrl('')
    setDescription('')
    setFormErrors({ url: '', title: '' })
    setIsModalOpen(true)
  }

  function openEditLinkModal(link) {
    setEditingLinkId(link.id)
    setTitle(link.title)
    setUrl(link.url)
    setDescription(link.description ?? '')
    setFormErrors({ url: '', title: '' })
    setIsModalOpen(true)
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
    const isDuplicate = hasDuplicateUrl(links, normalizedUrl, editingLinkId)
    if (isDuplicate) {
      setFormErrors({
        url: 'This URL is already in your collection.',
        title: '',
      })
      return
    }

    const changes = {
      url: normalizedUrl,
      title: trimmedTitle,
      description: description.trim(),
    }
    const saved = await persistLinks(
      () => {
        if (isEditing) return updateLink(editingLinkId, changes)
        return saveLink({
          id: crypto.randomUUID(),
          ...changes,
          favorite: false,
          createdAt: Date.now(),
        })
      },
      isEditing
        ? 'Unable to update LinkDrop link in Chrome storage.'
        : 'Unable to save LinkDrop link to Chrome storage.',
    )
    if (!saved) return

    if (!isEditing) setActiveView('all')
    closeModal()
  }

  async function handleToggleFavorite(id) {
    const link = links.find((savedLink) => savedLink.id === id)
    if (!link) return

    await persistLinks(
      () => updateLink(id, { favorite: !link.favorite }),
      'Unable to update LinkDrop link in Chrome storage.',
    )
  }

  async function handleSaveCurrentPage() {
    setStorageError('')
    setScanStatus('')
    setScanFields([])

    try {
      if (!globalThis.chrome?.tabs?.query) {
        throw new Error('Save Current Page is only available in the extension.')
      }

      const [activeTab] = await globalThis.chrome.tabs.query({
        active: true,
        currentWindow: true,
      })
      if (!activeTab?.url) {
        throw new Error(
          'Chrome did not expose this tab URL. Reload LinkDrop and allow tab access, or try a regular http or https page.',
        )
      }

      let normalizedUrl
      try {
        normalizedUrl = normalizeUrl(activeTab.url)
      } catch {
        throw new Error(
          'This browser page cannot be saved. Only http and https pages are supported.',
        )
      }

      if (hasDuplicateUrl(links, normalizedUrl)) {
        setStorageError('This page is already in your collection.')
        return
      }

      const title =
        activeTab.title?.trim() ||
        new URL(normalizedUrl).hostname.replace(/^www\./, '')
      const link = {
        id: crypto.randomUUID(),
        url: normalizedUrl,
        title,
        description: '',
        ...(typeof activeTab.favIconUrl === 'string' &&
        activeTab.favIconUrl
          ? { faviconUrl: activeTab.favIconUrl }
          : {}),
        favorite: false,
        createdAt: Date.now(),
      }

      const saved = await persistLinks(
        () => saveLink(link),
        'Unable to save the current page to storage.',
      )
      if (saved) setActiveView('all')
    } catch (error) {
      console.error('Unable to save the current LinkDrop page.', error)
      setStorageError(
        error instanceof Error
          ? error.message
          : 'Unable to save the current page.',
      )
    }
  }

  async function handleScanFields() {
    setStorageError('')
    setScanStatus('')
    setScanFields([])
    setIsScanningFields(true)

    try {
      if (
        !globalThis.chrome?.tabs?.query ||
        !globalThis.chrome?.tabs?.sendMessage
      ) {
        throw new Error(
          'Scanning page fields is only available in the extension.',
        )
      }
      if (!globalThis.chrome.scripting?.executeScript) {
        throw new Error(
          'Page scanning is unavailable. Reload the LinkDrop extension and try again.',
        )
      }
      if (!globalThis.chrome.permissions?.request) {
        throw new Error(
          'Chrome site access is unavailable. Reload the LinkDrop extension and try again.',
        )
      }

      const [activeTab] = await globalThis.chrome.tabs.query({
        active: true,
        currentWindow: true,
      })
      if (typeof activeTab?.id !== 'number') {
        throw new Error('Chrome could not identify the active page to scan.')
      }
      if (!activeTab.url) {
        throw new Error('Chrome did not expose the active page address.')
      }

      const activePageUrl = new URL(activeTab.url)
      if (!['http:', 'https:'].includes(activePageUrl.protocol)) {
        throw new Error(
          'Chrome cannot scan browser-internal or restricted pages. Use a regular http or https page.',
        )
      }
      const originPattern = `${activePageUrl.protocol}//${activePageUrl.hostname}/*`
      const hasSiteAccess = await globalThis.chrome.permissions.request({
        origins: [originPattern],
      })
      if (!hasSiteAccess) {
        throw new Error(
          'Allow LinkDrop to access this site in Chrome to scan its fields.',
        )
      }

      await globalThis.chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content-script.js'],
      })

      const result = await globalThis.chrome.tabs.sendMessage(activeTab.id, {
        type: 'LINKDROP_SCAN_VISIBLE_FIELDS',
      })
      if (
        !Array.isArray(result?.fields) ||
        !result.fields.every(isScannedUrlField)
      ) {
        throw new Error('The active page returned an invalid scan result.')
      }

      setScanFields(
        result.fields.map((field, index) => {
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
        }),
      )
      setScanStatus(
        result.fields.length === 0
          ? 'No likely URL fields found.'
          : `Found ${result.fields.length} likely URL ${
              result.fields.length === 1 ? 'field' : 'fields'
            }.`,
      )
    } catch (error) {
      console.error('Unable to scan visible fields on the active page.', error)
      const errorMessage =
        error instanceof Error ? error.message : 'Unable to scan the active page.'
      const cannotAccessPage = /cannot access|not allowed/i.test(errorMessage)
      const contentScriptUnavailable =
        /receiving end does not exist|could not establish connection/i.test(
          errorMessage,
        )
      setStorageError(
        errorMessage.includes('Allow LinkDrop to access this site')
          ? errorMessage
          : cannotAccessPage
          ? 'Chrome denied access to this tab. Open LinkDrop from the toolbar and try again on a regular http or https page.'
          : contentScriptUnavailable
            ? 'LinkDrop could not reach its page script. Reload the page and try again; if it persists, reload the extension.'
          : `Unable to scan the active page: ${errorMessage}`,
      )
    } finally {
      setIsScanningFields(false)
    }
  }

  function updateScannedField(scanId, changes) {
    setScanFields((fields) =>
      fields.map((field) =>
        field.scanId === scanId ? { ...field, ...changes } : field,
      ),
    )
  }

  function handleScannedLinkSelection(scanId, linkId) {
    updateScannedField(scanId, {
      selectedLinkId: linkId,
      included: Boolean(linkId),
    })
  }

  function handleDeleteLink(id) {
    setPendingDeleteId(id)
  }

  async function confirmDeleteLink() {
    if (!pendingDeleteId) return

    const deleted = await persistLinks(
      () => deleteLink(pendingDeleteId),
      'Unable to delete LinkDrop link from Chrome storage.',
    )
    if (deleted) setPendingDeleteId(null)
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand" aria-label="LinkDrop">
          <span className="brand__mark" aria-hidden="true">
            <Icon name="link" size={21} />
          </span>
          <span className="brand__copy">
            <span className="brand__name">LinkDrop</span>
            <span className="brand__tagline">A home for your good finds</span>
          </span>
        </div>
        <div className="header-actions">
          <Button
            variant="secondary"
            className="header-scan"
            aria-label="Scan visible fields"
            title="Scan visible fields"
            onClick={handleScanFields}
            disabled={isScanningFields}
          >
            <Icon name="scan" size={17} />
            <span>{isScanningFields ? 'Scanning…' : 'Scan fields'}</span>
          </Button>
          <Button
            variant="secondary"
            className="header-save"
            aria-label="Save current page"
            title="Save current page"
            onClick={handleSaveCurrentPage}
          >
            <Icon name="bookmark" size={17} />
            <span>Save current page</span>
          </Button>
          <Button className="header-add" onClick={openAddLinkModal}>
            <Icon name="plus" size={17} />
            <span>Add link</span>
          </Button>
        </div>
      </header>

      <main className="main-content">
        <section className="collection-heading">
          <div>
            <p className="eyebrow">YOUR COLLECTION</p>
            <h1>Your links</h1>
          </div>
          <span className="link-count">
            {links.length} {links.length === 1 ? 'link' : 'links'}
          </span>
        </section>

        <nav className="view-navigation" aria-label="Link views">
          <button
            type="button"
            className={`view-navigation__item ${
              activeView === 'all' ? 'is-active' : ''
            }`}
            aria-pressed={activeView === 'all'}
            onClick={() => setActiveView('all')}
          >
            All links
            <span>{links.length}</span>
          </button>
          <button
            type="button"
            className={`view-navigation__item ${
              activeView === 'favorites' ? 'is-active' : ''
            }`}
            aria-pressed={activeView === 'favorites'}
            onClick={() => setActiveView('favorites')}
          >
            <Icon name="star" size={15} />
            Favorites
            <span>{favorites.length}</span>
          </button>
        </nav>

        {storageError && (
          <p className="storage-message" role="alert">
            {storageError}
          </p>
        )}
        {scanStatus && (
          <section className="scan-results" aria-label="Page scan results">
            <p className="scan-results__summary" role="status" aria-live="polite">
              {scanStatus}
            </p>
            {scanFields.length > 0 && (
              <ul className="scan-results__list">
                {scanFields.map((field, index) => {
                  const title =
                    field.label ||
                    field.ariaLabel ||
                    field.placeholder ||
                    field.name ||
                    field.id ||
                    'URL field'
                  const metadata = [
                    ['Type', field.type],
                    ['Label', field.label],
                    ['Placeholder', field.placeholder],
                    ['Name', field.name],
                    ['ID', field.id],
                    ['ARIA label', field.ariaLabel],
                    ['Nearby text', field.nearbyText],
                  ].filter(([, value]) => value)

                  return (
                    <li
                      className="scan-results__item"
                      key={`${field.id || field.name || 'field'}-${index}`}
                    >
                      <div className="scan-results__heading">
                        <strong>{title}</strong>
                        <span className="scan-results__field-type">
                          {field.confidence === 'high'
                            ? 'URL field'
                            : 'Likely URL field'}
                        </span>
                        <span
                          className={`scan-results__confidence scan-results__confidence--${field.confidenceBand}`}
                        >
                          {field.confidenceBand.charAt(0).toUpperCase() +
                            field.confidenceBand.slice(1)}
                        </span>
                      </div>
                      <dl className="scan-results__metadata">
                        {metadata.map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                      <p className="scan-results__suggestion">
                        <span>Suggested saved link:</span>{' '}
                        {field.candidates[0]
                          ? `${field.candidates[0].title} (${field.candidates[0].score} points)`
                          : 'No match found'}
                      </p>
                      {field.candidates[0] && (
                        <p className="scan-results__match-reason">
                          Matched on{' '}
                          {field.candidates[0].matchedTerms
                            .map(
                              ({ keyword, match, source }) =>
                                keyword === match
                                  ? `${keyword} (${source})`
                                  : `${keyword} ~ ${match} (${source})`,
                            )
                            .join(', ')}
                        </p>
                      )}
                      <label
                        className="scan-results__override"
                        htmlFor={field.scanId}
                      >
                        <span>Manual override</span>
                        <select
                          id={field.scanId}
                          value={field.selectedLinkId}
                          onChange={(event) =>
                            handleScannedLinkSelection(
                              field.scanId,
                              event.target.value,
                            )
                          }
                        >
                          <option value="">Choose a saved link</option>
                          {field.candidates.map((candidate) => (
                            <option key={candidate.id} value={candidate.id}>
                              {candidate.title} — {candidate.score} points
                            </option>
                          ))}
                          {links
                            .filter(
                              (link) =>
                                !field.candidates.some(
                                  (candidate) => candidate.id === link.id,
                                ),
                            )
                            .map((link) => (
                            <option key={link.id} value={link.id}>
                              {link.title}
                            </option>
                            ))}
                        </select>
                      </label>
                      <label className="scan-results__include">
                        <input
                          type="checkbox"
                          checked={field.included}
                          disabled={!field.selectedLinkId}
                          onChange={(event) =>
                            updateScannedField(field.scanId, {
                              included: event.target.checked,
                            })
                          }
                        />
                        Include this field
                      </label>
                      {field.confidenceBand === 'unmatched' && (
                        <p className="scan-results__guidance">
                          No saved link matched. Choose one manually to include
                          this field.
                        </p>
                      )}
                      {field.confidenceBand === 'ambiguous' && (
                        <p className="scan-results__guidance">
                          Several matches are similarly ranked. Review the
                          suggestion or choose a saved link manually.
                        </p>
                      )}
                      {field.confidenceBand === 'low' && (
                        <p className="scan-results__guidance">
                          This is a weak match. Review it before including this
                          field.
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        <section className="links-section" aria-label="Saved links">
          <div className="link-filters">
            <TextInput
              id="link-search"
              label="Search links"
              type="search"
              placeholder="Title, URL, hostname, description, or tag"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="link-filters__search"
            />
            <label className="form-field link-filters__date" htmlFor="date-added">
              <span className="form-field__label">Date added</span>
              <select
                className="form-field__input"
                id="date-added"
                value={dateAdded}
                onChange={(event) => {
                  const value = event.target.value
                  setDateAdded(value)
                  setDateAddedStart(getDateAddedStart(value, Date.now()))
                }}
              >
                <option value="all">Any time</option>
                <option value="today">Today</option>
                <option value="week">Last 7 days</option>
                <option value="month">Last 30 days</option>
              </select>
            </label>
          </div>
          {isLoading ? (
            <p className="loading-message" role="status">
              Loading links…
            </p>
          ) : visibleLinks.length > 0 ? (
            <>
              <div className="list-heading">
                <h2>
                  {activeView === 'favorites'
                    ? 'Your favorites'
                    : 'Recently saved'}
                </h2>
                <span>Newest first</span>
              </div>
              <div className="link-list">
                {visibleLinks.map((link) => (
                  <LinkCard
                    key={link.id}
                    link={link}
                    onToggleFavorite={handleToggleFavorite}
                    onEdit={openEditLinkModal}
                    onDelete={handleDeleteLink}
                  />
                ))}
              </div>
            </>
          ) : links.length === 0 ||
            (activeView === 'favorites' &&
              favorites.length === 0 &&
              !hasActiveFilters) ? (
            <EmptyState
              isFavoritesView={activeView === 'favorites'}
              onAddLink={openAddLinkModal}
              onShowAll={() => setActiveView('all')}
            />
          ) : (
            <div className="empty-results" role="status">
              <p>No links match your search and filters.</p>
              <button
                type="button"
                className="empty-results__clear"
                onClick={() => {
                  setSearchQuery('')
                  setDateAdded('all')
                  setActiveView('all')
                }}
              >
                Clear search and filters
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="app-footer">
        <span className="footer-dot" aria-hidden="true" />
        Your bookmarks, minus the clutter.
      </footer>

      {isModalOpen && (
        <Modal
          title={editingLinkId ? 'Edit link' : 'Save a link'}
          onClose={closeModal}
        >
          <p className="modal-description">
            {editingLinkId
              ? 'Update the details for this saved link.'
              : 'Drop in a URL and we’ll keep it handy for later.'}
          </p>
          <form className="link-form" onSubmit={handleSaveLink}>
            {storageError && (
              <p className="storage-message" role="alert">
                {storageError}
              </p>
            )}
            <TextInput
              id="link-url"
              label="Website URL"
              type="text"
              inputMode="url"
              placeholder="https://example.com/article"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                if (formErrors.url) {
                  setFormErrors((errors) => ({ ...errors, url: '' }))
                }
              }}
              error={formErrors.url}
              aria-required="true"
              autoFocus
            />
            <TextInput
              id="link-title"
              label="Title"
              placeholder="A useful article"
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
              <span className="form-field__label">Description (optional)</span>
              <textarea
                className="form-field__input form-field__textarea"
                id="link-description"
                placeholder="Add a note about this link"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                rows={3}
              />
            </label>
            <div className="modal-actions">
              <Button variant="secondary" onClick={closeModal}>
                Cancel
              </Button>
              <Button type="submit">
                <Icon
                  name={editingLinkId ? 'edit' : 'bookmark'}
                  size={16}
                />
                {editingLinkId ? 'Save changes' : 'Save link'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {pendingDeleteLink && (
        <Modal
          title="Delete link?"
          onClose={() => setPendingDeleteId(null)}
        >
          <p className="modal-description">
            “{pendingDeleteLink.title}” will be permanently removed from your
            collection.
          </p>
          {storageError && (
            <p className="storage-message" role="alert">
              {storageError}
            </p>
          )}
          <div className="modal-actions">
            <Button
              variant="secondary"
              onClick={() => setPendingDeleteId(null)}
            >
              Cancel
            </Button>
            <Button className="button--danger" onClick={confirmDeleteLink}>
              <Icon name="trash" size={16} />
              Delete link
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default App
