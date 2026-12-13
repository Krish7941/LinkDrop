(() => {
  const URL_CONTEXT_PATTERN =
    /\b(?:url|website|web\s*site|webpage|web\s*page|link|domain|homepage|home\s*page|portfolio)\b/i
  const SENSITIVE_CONTEXT_PATTERN =
    /\b(?:password|passcode|payment|credit\s*card|cardholder|card\s*number|cvv|cvc|security\s*(?:code|token)|authentication\s*(?:code|token)|auth\s*code|verification\s*code|one[\s-]*time\s*(?:code|password)|otp|totp|mfa|2fa|expiry|expiration|billing|bank|iban|routing\s*number|account\s*number)\b|\bcc\s*(?:number|exp|csc|cvv|type)\b/i
  const scannerState =
    globalThis.__linkDropScannerState ??
    (globalThis.__linkDropScannerState = {
      scannedElements: new Map(),
      lastFillUndo: [],
    })

  function getText(value) {
    return value?.replace(/\s+/g, ' ').trim() ?? ''
  }

  function getAssociatedLabels(element) {
    const labels = Array.from(element.labels ?? [], (label) =>
      getText(label.textContent),
    )
    const labelledBy = element.getAttribute('aria-labelledby')
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const referencedElement = document.getElementById(id)
        if (referencedElement) {
          labels.push(getText(referencedElement.textContent))
        }
      }
    }

    return [...new Set(labels.filter(Boolean))].join(' ')
  }

  function getNearbyText(element) {
    const nearby = [
      element.previousElementSibling?.textContent,
      element.nextElementSibling?.textContent,
      ...Array.from(element.parentElement?.childNodes ?? [])
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent),
    ]

    return getText(nearby.filter(Boolean).join(' ')).slice(0, 240)
  }

  function getElementContext(element, field) {
    return [
      field.label,
      field.placeholder,
      field.name,
      field.id,
      field.ariaLabel,
      field.nearbyText,
      element.getAttribute('autocomplete') ?? '',
    ]
      .join(' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false

    for (
      let ancestor = element;
      ancestor instanceof HTMLElement;
      ancestor = ancestor.parentElement
    ) {
      const style = window.getComputedStyle(ancestor)
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse' ||
        style.contentVisibility === 'hidden' ||
        Number(style.opacity) === 0
      ) {
        return false
      }
    }

    return true
  }

  function getUrlField(element) {
    const tagName =
      element instanceof HTMLTextAreaElement ? 'textarea' : 'input'
    const type = tagName === 'textarea' ? 'textarea' : element.type.toLowerCase()
    if (
      (tagName === 'input' && !['url', 'text', 'search'].includes(type)) ||
      element.matches(':disabled') ||
      !isVisible(element)
    ) {
      return null
    }

    const field = {
      tagName,
      type,
      label: getAssociatedLabels(element),
      placeholder: getText(element.getAttribute('placeholder') ?? ''),
      name: getText(element.getAttribute('name') ?? ''),
      id: getText(element.id),
      ariaLabel: getText(element.getAttribute('aria-label') ?? ''),
      nearbyText: getNearbyText(element),
      confidence: type === 'url' ? 'high' : 'likely',
    }
    const context = getElementContext(element, field)

    if (
      SENSITIVE_CONTEXT_PATTERN.test(context) ||
      (type !== 'url' && !URL_CONTEXT_PATTERN.test(context))
    ) {
      return null
    }

    return field
  }

  function createFieldId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) =>
      part.toString(16).padStart(8, '0'),
    ).join('')
  }

  function getScannedFields() {
    scannerState.scannedElements.clear()
    return Array.from(document.querySelectorAll('input, textarea'), (element) => {
      const field = getUrlField(element)
      if (!field) return null

      const fieldId = createFieldId()
      scannerState.scannedElements.set(fieldId, {
        element,
        originalValue: element.value,
        field,
      })
      return { ...field, fieldId }
    }).filter(Boolean)
  }

  function isSafeField(element, field) {
    const isInput = element instanceof HTMLInputElement
    const isTextarea = element instanceof HTMLTextAreaElement
    if (
      (!isInput && !isTextarea) ||
      (isInput && !['url', 'text', 'search'].includes(element.type.toLowerCase())) ||
      element.matches(':disabled') ||
      !isVisible(element)
    ) {
      return false
    }

    const currentField = getUrlField(element)
    return Boolean(
      currentField &&
        !SENSITIVE_CONTEXT_PATTERN.test(getElementContext(element, currentField)) &&
        currentField.tagName === field.tagName &&
        currentField.type === field.type,
    )
  }

  function setNativeValue(element, value) {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set
    if (!setter) throw new Error('The field does not support native value updates.')

    setter.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
    element.dispatchEvent(new Event('change', { bubbles: true, composed: true }))
  }

  function isSafeLinkUrl(value) {
    if (typeof value !== 'string' || value.length > 4096) return false
    try {
      const url = new URL(value)
      return (
        ['http:', 'https:'].includes(url.protocol) &&
        !url.username &&
        !url.password
      )
    } catch {
      return false
    }
  }

  function fillFields(operations) {
    if (
      !Array.isArray(operations) ||
      operations.length > scannerState.scannedElements.size
    ) {
      return { results: [], undoable: false }
    }

    const seenIds = new Set()
    const undoEntries = []
    const results = operations.map((operation) => {
      if (
        !operation ||
        typeof operation.fieldId !== 'string' ||
        seenIds.has(operation.fieldId) ||
        !isSafeLinkUrl(operation.value)
      ) {
        return {
          fieldId: operation?.fieldId ?? '',
          status: 'failed',
          reason: 'Invalid field or saved link.',
        }
      }
      seenIds.add(operation.fieldId)

      const scanned = scannerState.scannedElements.get(operation.fieldId)
      if (!scanned) {
        return {
          fieldId: operation.fieldId,
          status: 'failed',
          reason: 'The scanned field is no longer available. Scan the page again.',
        }
      }
      const { element, originalValue, field } = scanned
      if (!element.isConnected || !isSafeField(element, field)) {
        return {
          fieldId: operation.fieldId,
          status: 'failed',
          reason: 'The field is no longer visible or safe to fill.',
        }
      }
      if (element.value !== originalValue) {
        return {
          fieldId: operation.fieldId,
          status: 'failed',
          reason: 'The field changed after scanning; its value was left untouched.',
        }
      }
      if (operation.fillIfEmpty === true && originalValue.trim() !== '') {
        return {
          fieldId: operation.fieldId,
          status: 'failed',
          reason: 'The field already has a value and was left unchanged.',
        }
      }

      try {
        setNativeValue(element, operation.value)
        if (!element.isConnected || element.value !== operation.value) {
          return {
            fieldId: operation.fieldId,
            status: 'failed',
            reason: 'The page changed the field value during filling.',
          }
        }
        undoEntries.push({
          fieldId: operation.fieldId,
          element,
          field,
          originalValue,
          filledValue: operation.value,
        })
        return { fieldId: operation.fieldId, status: 'success' }
      } catch (error) {
        return {
          fieldId: operation.fieldId,
          status: 'failed',
          reason:
            error instanceof Error ? error.message : 'Unable to update this field.',
        }
      }
    })

    if (undoEntries.length > 0) scannerState.lastFillUndo = undoEntries
    return { results, undoable: scannerState.lastFillUndo.length > 0 }
  }

  function undoLastFill() {
    const results = scannerState.lastFillUndo.map(
      ({ fieldId, element, field, originalValue, filledValue }) => {
        if (
          !element.isConnected ||
          !isSafeField(element, field) ||
          element.value !== filledValue
        ) {
          return {
            fieldId,
            status: 'failed',
            reason: 'The field changed or is no longer safe; it was left untouched.',
          }
        }

        try {
          setNativeValue(element, originalValue)
          if (!element.isConnected || element.value !== originalValue) {
            return {
              fieldId,
              status: 'failed',
              reason: 'The page changed the field value during undo.',
            }
          }
          return { fieldId, status: 'success' }
        } catch (error) {
          return {
            fieldId,
            status: 'failed',
            reason:
              error instanceof Error ? error.message : 'Unable to restore this field.',
          }
        }
      },
    )
    scannerState.lastFillUndo = []
    return { results, undoable: false }
  }

  const messageListener = (message, _sender, sendResponse) => {
    if (message?.type === 'LINKDROP_SCAN_VISIBLE_FIELDS') {
      sendResponse({ fields: getScannedFields() })
    } else if (message?.type === 'LINKDROP_FILL_FIELDS') {
      sendResponse(fillFields(message.operations))
    } else if (message?.type === 'LINKDROP_UNDO_LAST_FILL') {
      sendResponse(undoLastFill())
    }
  }
  const previousListener = globalThis.__linkDropContentScriptListener
  if (previousListener) {
    chrome.runtime.onMessage.removeListener(previousListener)
  }
  chrome.runtime.onMessage.addListener(messageListener)
  globalThis.__linkDropContentScriptListener = messageListener
})()
