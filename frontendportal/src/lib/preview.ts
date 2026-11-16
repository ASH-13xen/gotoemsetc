// What a link we sent can be shown as, right in the page: a picture, a video,
// a Google Drive or YouTube player — otherwise a button that opens it.
export type Preview = { kind: 'image' | 'video' | 'frame' | 'link'; src: string }

const IMAGE = /\.(jpe?g|png|webp|gif|avif)$/i
const VIDEO = /\.(mp4|webm|mov|m4v)$/i

export function previewOf(link: string | null | undefined): Preview | null {
  if (!link) return null
  let u: URL
  try {
    u = new URL(link)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.replace(/^www\./, '')
  if (host === 'drive.google.com') {
    const id = u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1] || u.searchParams.get('id')
    if (id && /^[\w-]+$/.test(id)) return { kind: 'frame', src: `https://drive.google.com/file/d/${id}/preview` }
  }
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'm.youtube.com') {
    const id = host === 'youtu.be' ? u.pathname.slice(1) : u.pathname.startsWith('/shorts/') ? u.pathname.split('/')[2] : u.searchParams.get('v')
    if (id && /^[\w-]{6,20}$/.test(id)) return { kind: 'frame', src: `https://www.youtube.com/embed/${id}` }
  }
  if (IMAGE.test(u.pathname)) return { kind: 'image', src: u.href }
  if (VIDEO.test(u.pathname)) return { kind: 'video', src: u.href }
  return { kind: 'link', src: u.href }
}
