(() => {
  const URL_CONTEXT_PATTERN =
    /\b(?:url|website|web\s*site|webpage|web\s*page|link|domain|homepage|home\s*page|portfolio)\b/i
  const SENSITIVE_CONTEXT_PATTERN =
    /\b(?:password|passcode|payment|credit\s*card|cardholder|card\s*number|cvv|cvc|security\s*code|expiry|expiration|billing|bank|iban|routing\s*number|account\s*number)\b|\bcc[-_]?(?:number|exp|csc|cvv|type)\b/i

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
    const context = [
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

    if (
      SENSITIVE_CONTEXT_PATTERN.test(context) ||
      (type !== 'url' && !URL_CONTEXT_PATTERN.test(context))
    ) {
      return null
    }

    return field
  }

  const messageListener = (message, _sender, sendResponse) => {
    if (message?.type !== 'LINKDROP_SCAN_VISIBLE_FIELDS') return

    const fields = Array.from(
      document.querySelectorAll('input, textarea'),
      getUrlField,
    ).filter(Boolean)

    sendResponse({ fields })
  }
  const previousListener = globalThis.__linkDropContentScriptListener
  if (previousListener) {
    chrome.runtime.onMessage.removeListener(previousListener)
  }
  chrome.runtime.onMessage.addListener(messageListener)
  globalThis.__linkDropContentScriptListener = messageListener
})()
