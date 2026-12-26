// Parse URLs, never HTML. Only generate frames for known providers, and
// never forward user credentials, tracking query strings or the wiki path.
function seconds(value) {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(value || '')
  return m
    ? Math.min(604800, (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0))
    : 0
}
export function player(raw) {
  if (
    typeof raw !== 'string' ||
    raw.length > 2048 ||
    !/^https?:\/\/[^\s]+$/i.test(raw)
  )
    return
  let url
  try {
    url = new URL(raw)
  } catch {
    return
  }
  if (url.username || url.password || url.port) return
  const host = url.hostname.replace(/^www\./, '')
  const path = url.pathname.replace(/\/$/, '')
  const q = url.searchParams
  if (
    [
      'youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtu.be',
      'youtube-nocookie.com',
    ].includes(host)
  ) {
    const id =
      host === 'youtu.be'
        ? path.slice(1)
        : path === '/watch'
          ? q.get('v')
          : /^\/(?:embed|live|shorts)\/([\w-]+)$/.exec(path)?.[1]
    const start = seconds(
      q.get('t') || q.get('start') || url.hash.replace(/^#t=/, ''),
    )
    if (/^[\w-]{11}$/.test(id || ''))
      return {
        name: 'YouTube',
        src:
          'https://www.youtube-nocookie.com/embed/' +
          id +
          '?playsinline=1' +
          (start ? '&start=' + start : ''),
      }
    const list = q.get('list')
    if (path === '/playlist' && /^[\w-]{10,100}$/.test(list || ''))
      return {
        name: 'YouTube',
        src: 'https://www.youtube-nocookie.com/embed/videoseries?list=' + list,
      }
  }
  if (['vimeo.com', 'player.vimeo.com'].includes(host)) {
    const match = /^\/(?:video\/)?(\d{1,15})(?:\/([a-fA-F0-9]{10}))?$/.exec(
      path,
    )
    if (match) {
      const hash = match[2] || q.get('h')
      return {
        name: 'Vimeo',
        src:
          'https://player.vimeo.com/video/' +
          match[1] +
          '?dnt=1' +
          (/^[a-fA-F0-9]{10}$/.test(hash || '') ? '&h=' + hash : ''),
      }
    }
  }
  if (host === 'open.spotify.com') {
    const item =
      /^\/(?:intl-[\w-]+\/)?(?:embed\/)?((?:track|album|playlist|episode|show|artist)\/[a-zA-Z0-9]{22})$/.exec(
        path,
      )
    if (item)
      return {
        name: 'Spotify',
        src: 'https://open.spotify.com/embed/' + item[1],
        audio: true,
      }
  }
  if (host === 'loom.com') {
    const id = /^\/(?:share|embed)\/([a-f0-9]{32})$/i.exec(path)?.[1]
    if (id) return { name: 'Loom', src: 'https://www.loom.com/embed/' + id }
  }
  if (host === 'soundcloud.com' && /^\/[\w-]+\/(?:sets\/)?[\w-]+$/.test(path))
    return {
      name: 'SoundCloud',
      src:
        'https://w.soundcloud.com/player/?url=' +
        encodeURIComponent('https://soundcloud.com' + path) +
        '&auto_play=false',
      audio: true,
    }
}
