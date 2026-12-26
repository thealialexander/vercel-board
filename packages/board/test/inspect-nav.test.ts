import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The page's navigation, with the browser's History API faked: which URL each move leaves in the
// address bar, and what the page hears.

const address = { origin: 'https://board.example', pathname: '/', search: '' }
const pushState = vi.fn((_: unknown, __: string, to: string) => go(to))
const replaceState = vi.fn((_: unknown, __: string, to: string) => go(to))
const heard = vi.fn()
const go = (to: string) => {
  const at = to.indexOf('?')
  address.pathname = at === -1 ? to : to.slice(0, at)
  address.search = at === -1 ? '' : to.slice(at)
}

let nav: typeof import('../inspector/nav.tsx')

beforeAll(async () => {
  vi.stubGlobal('document', { querySelector: () => null })
  vi.stubGlobal('location', address)
  vi.stubGlobal('history', { pushState, replaceState, state: null })
  vi.stubGlobal('dispatchEvent', heard)
  vi.stubGlobal('PopStateEvent', class extends Event {})
  nav = await import('../inspector/nav.tsx')
})

beforeEach(() => {
  go('/')
  pushState.mockClear()
  replaceState.mockClear()
  heard.mockClear()
})

describe("the inspector's page, served under a path", () => {
  it("moves under the path it's mounted at, and knows its own path there", () => {
    nav.mountAt('/board/')
    try {
      nav.navigate('/c/dev')
      expect(pushState).toHaveBeenCalledWith(null, '', '/board/c/dev')
      // It's there now, so going there again is no move.
      nav.navigate('/c/dev')
      expect(pushState).toHaveBeenCalledTimes(1)
    } finally {
      nav.mountAt('')
    }
  })
})

describe("the inspector's page, pointing at a message", () => {
  it('opens the thread at the message', () => {
    nav.pointAt('50', 'dev', '51')
    expect(pushState).toHaveBeenCalledWith({ pointed: expect.any(Number) }, '', '/c/dev?thread=50&message=51')
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('drops the message on any other move, keeping the rest', () => {
    nav.pointAt('50', 'dev', '51')
    nav.navigate(nav.here({ params: { label: 'kind=bug' } }))
    expect(address.search).toBe('?thread=50&label=kind%3Dbug')
    nav.pointAt('50', 'dev', '51')
    nav.navigate(nav.here({ thread: '60' }))
    expect(address.search).toBe('?thread=60')
  })

  it("names a message by its full address, wherever it's pasted", () => {
    expect(nav.messageLink('50', 'dev', '51')).toBe('https://board.example/c/dev?thread=50&message=51')
    // A nested channel keeps its path, and a page served under a path keeps that too.
    nav.mountAt('/board')
    try {
      expect(nav.messageLink('50', 'teams/web', '51')).toBe('https://board.example/board/c/teams/web?thread=50&message=51')
    } finally {
      nav.mountAt('')
    }
  })

  it('names the clicked message in place, without a move or a history entry', () => {
    nav.navigate('/c/general?thread=2')
    pushState.mockClear()
    heard.mockClear()
    nav.selectMessage('2', '5')
    // The address bar now names thread and message; the page hears nothing, so nothing scrolls or marks.
    expect(address.pathname + address.search).toBe('/c/general?thread=2&message=5')
    expect(replaceState).toHaveBeenCalledWith(null, '', '/c/general?thread=2&message=5')
    expect(pushState).not.toHaveBeenCalled()
    expect(heard).not.toHaveBeenCalled()
    // Clicking it again is no move at all, and clicking another message renames in place.
    nav.selectMessage('2', '5')
    expect(replaceState).toHaveBeenCalledTimes(1)
    nav.selectMessage('2', '7')
    expect(address.search).toBe('?thread=2&message=7')
    expect(pushState).not.toHaveBeenCalled()
  })

  it('keeps the view and its filters when naming a message, under a base path too', () => {
    nav.mountAt('/board')
    try {
      nav.navigate('/activity?thread=2&label=kind%3Dbug')
      nav.selectMessage('2', '5')
      expect(replaceState).toHaveBeenCalledWith(null, '', '/board/activity?thread=2&label=kind%3Dbug&message=5')
    } finally {
      nav.mountAt('')
    }
  })

  it('leaves the named message behind on any other move', () => {
    nav.navigate('/c/general?thread=2')
    nav.selectMessage('2', '5')
    nav.navigate(nav.here({ thread: '9' }))
    expect(address.search).toBe('?thread=9')
    nav.selectMessage('9', '10')
    nav.navigate('/c/dev')
    expect(address.pathname + address.search).toBe('/c/dev')
    nav.navigate('/c/general?thread=2')
    nav.selectMessage('2', '5')
    nav.navigate(nav.here({ thread: null }))
    expect(address.search).toBe('')
  })

  it('points at the message the URL already points at again, as a new pointing', () => {
    nav.pointAt('50', 'dev', '51')
    const [first] = pushState.mock.calls[0]!
    nav.pointAt('50', 'dev', '51')
    // The same URL, so nothing new in the history; the page hears it, and the pointing is a new one.
    expect(pushState).toHaveBeenCalledTimes(1)
    expect(replaceState).toHaveBeenCalledWith({ pointed: expect.any(Number) }, '', '/c/dev?thread=50&message=51')
    expect(replaceState.mock.calls[0]![0]).not.toEqual(first)
    expect(heard).toHaveBeenCalledTimes(2)
  })
})

describe("the inspector's page, at a path", () => {
  it('opens on your inbox, with the activity view at a path of its own', () => {
    expect(nav.route('/')).toEqual({ view: 'inbox' })
    expect(nav.route('/activity')).toEqual({ view: 'activity' })
    // A channel named like a view is still a channel.
    expect(nav.route('/c/activity')).toEqual({ view: 'channel', channel: 'activity' })
  })

  it('opens a page of your own at its path, and your inbox at /inbox when that path is /', () => {
    const home = { path: '/', name: 'home', show: () => null }
    const about = { path: '/about', name: 'about', show: () => null }
    expect(nav.route('/', [home])).toEqual({ view: 'page', page: home })
    expect(nav.route('/inbox', [home])).toEqual({ view: 'inbox' })
    // A page anywhere else leaves the inbox where it was, and /inbox names nothing.
    expect(nav.route('/about', [about])).toEqual({ view: 'page', page: about })
    expect(nav.route('/', [about])).toEqual({ view: 'inbox' })
    expect(nav.route('/inbox', [about])).toEqual({ view: 'missing' })
    expect(nav.route('/inbox')).toEqual({ view: 'missing' })
  })

  it('sends a link from before where it goes now, and leaves a page of your own at its path', () => {
    expect(nav.oldLink('/t/12')).toBe('/activity?thread=12')
    expect(nav.oldLink('/inbox/slack')).toBe('/settings/sync/slack')
    expect(nav.oldLink('/settings')).toBe('/settings/access')
    expect(nav.oldLink('/settings/access')).toBeNull()
    expect(nav.oldLink('/c/web')).toBeNull()
    // A page of your own at one of those paths is shown there: nothing moves it.
    const own = ['/t/12', '/inbox/slack', '/settings'].map((path) => ({ path, name: path, show: () => null }))
    expect(own.map((page) => nav.oldLink(page.path, own))).toEqual([null, null, null])
    // And only at its own: another link from before still goes on.
    expect(nav.oldLink('/t/13', own)).toBe('/activity?thread=13')
  })
})
