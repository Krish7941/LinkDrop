const FIELD_STOP_WORDS = new Set([
  'a',
  'add',
  'address',
  'an',
  'and',
  'enter',
  'field',
  'for',
  'home',
  'homepage',
  'http',
  'https',
  'input',
  'link',
  'of',
  'page',
  'paste',
  'please',
  'site',
  'the',
  'to',
  'url',
  'web',
  'webpage',
  'website',
  'www',
  'your',
])

const HOST_STOP_WORDS = new Set([
  'app',
  'co',
  'com',
  'dev',
  'info',
  'io',
  'me',
  'net',
  'org',
  'uk',
  'www',
])

const PORTFOLIO_ROLE_WORDS = new Set([
  'artist',
  'designer',
  'developer',
  'engineer',
  'photographer',
  'writer',
])

const SYNONYM_GROUPS = [
  ['article', 'blog', 'post', 'writing'],
  ['documentation', 'docs', 'guide', 'manual', 'reference'],
  ['help', 'support'],
  ['personal', 'portfolio'],
  ['portfolio', 'project', 'projects', 'showcase', 'work'],
  ['profile', 'social', 'network'],
  ['github', 'git', 'repo', 'repository', 'source', 'code'],
  ['shop', 'store', 'storefront', 'commerce'],
  ['stream', 'video', 'watch'],
]

function getTokens(value, stopWords = new Set()) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token && !stopWords.has(token))
}

function getFieldKeywords(field) {
  const keywords = [
    field.label,
    field.placeholder,
    field.name,
    field.id,
    field.ariaLabel,
    field.nearbyText,
  ].flatMap((value) => getTokens(value, FIELD_STOP_WORDS))

  return [...new Set(keywords)]
}

function getSynonyms(keyword) {
  const synonyms = SYNONYM_GROUPS.filter((group) =>
    group.includes(keyword),
  ).flat()
  return synonyms.length > 0 ? [...new Set(synonyms)] : [keyword]
}

function getLinkSources(link) {
  const hostname = new URL(link.url).hostname
  const tags = Array.isArray(link.tags)
    ? link.tags.filter((tag) => typeof tag === 'string').join(' ')
    : typeof link.tags === 'string'
      ? link.tags
      : ''

  return [
    { name: 'title', weight: 6, tokens: new Set(getTokens(link.title)) },
    {
      name: 'hostname',
      weight: 5,
      tokens: new Set(getTokens(hostname, HOST_STOP_WORDS)),
    },
    { name: 'tags', weight: 4, tokens: new Set(getTokens(tags)) },
  ]
}

function getPortfolioEvidence(fieldKeywords, link) {
  if (!fieldKeywords.some((keyword) => ['personal', 'portfolio'].includes(keyword))) {
    return null
  }

  const firstHostnameLabel = new URL(link.url).hostname.split('.')[0]
  if (!/^(?:portfolio(?:-?[a-z0-9]{4,})?|port-?[a-z0-9]{4,})$/i.test(firstHostnameLabel)) {
    return null
  }

  const role = getTokens(link.title).find((token) =>
    PORTFOLIO_ROLE_WORDS.has(token),
  )
  if (!role) return null

  return {
    score: 10,
    matchedTerms: [
      { keyword: 'portfolio', match: role, source: 'professional title' },
      {
        keyword: 'portfolio',
        match: firstHostnameLabel,
        source: 'hostname',
      },
    ],
  }
}

function rankLink(fieldKeywords, link) {
  const sources = getLinkSources(link)
  let score = 0
  const matchedTerms = []

  for (const keyword of fieldKeywords) {
    const synonyms = getSynonyms(keyword)

    for (const source of sources) {
      if (source.tokens.has(keyword)) {
        score += source.weight
        matchedTerms.push({
          keyword,
          match: keyword,
          source: source.name,
        })
        continue
      }

      const synonymMatch = synonyms.find(
        (synonym) => synonym !== keyword && source.tokens.has(synonym),
      )
      if (synonymMatch) {
        score += source.weight - 2
        matchedTerms.push({
          keyword,
          match: synonymMatch,
          source: source.name,
        })
      }
    }
  }

  const portfolioEvidence = getPortfolioEvidence(fieldKeywords, link)
  if (portfolioEvidence) {
    score += portfolioEvidence.score
    matchedTerms.push(...portfolioEvidence.matchedTerms)
  }

  if (score === 0) return null

  return {
    id: link.id,
    title: link.title,
    url: link.url,
    score,
    matchedTerms,
  }
}

function compareStrings(left, right) {
  const normalizedLeft = left.toLowerCase()
  const normalizedRight = right.toLowerCase()
  if (normalizedLeft < normalizedRight) return -1
  if (normalizedLeft > normalizedRight) return 1
  return 0
}

export function rankSavedLinks(field, links) {
  const fieldKeywords = getFieldKeywords(field)
  if (fieldKeywords.length === 0) return []

  return links
    .map((link) => rankLink(fieldKeywords, link))
    .filter(Boolean)
    .sort((left, right) => {
      if (left.score !== right.score) return right.score - left.score
      const titleOrder = compareStrings(left.title, right.title)
      if (titleOrder !== 0) return titleOrder
      const urlOrder = compareStrings(left.url, right.url)
      return urlOrder || compareStrings(left.id, right.id)
    })
}

export function getConfidenceBand(candidates) {
  const [best, second] = candidates
  if (!best) return 'unmatched'

  const margin = best.score - (second?.score ?? 0)
  if (second && margin <= 2) return 'ambiguous'
  if (best.score >= 10 && margin >= 4) return 'high'
  if (best.score >= 6 && margin >= 2) return 'medium'
  return 'low'
}
