import {
  createIcons,
  createElement,
  LockKeyhole,
  LockKeyholeOpen,
  Tag,
  Delete,
  ChevronsDownUp,
  ChevronsUpDown,
  Palette,
  MessageSquare,
  MessageSquarePlus,
  Reply,
  Send,
  History,
  Bell,
  Star,
  Presentation,
  CalendarDays,
  CircleDot,
  Clock,
  Sigma,
  Copy,
  Expand,
  Shrink,
  Maximize2,
  ZoomIn,
  ZoomOut,
  CornerDownRight,
  FolderTree,
  ListChecks,
  FilePlus,
  GripVertical,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Table2,
  Undo2,
  Redo2,
  Plus,
  Upload,
  Library,
  UserRound,
  FileText,
  PanelsTopLeft,
  Settings2,
  Menu,
  Search,
  X,
  FileCode2,
  Trash2,
  Download,
  Share2,
  Pencil,
  Save,
  Files,
  Eye,
  CodeXml,
  Bold,
  Italic,
  Heading2,
  List,
  ListOrdered,
  Quote,
  Minus,
  Image,
  Film,
  Workflow,
  Ellipsis,
  ChevronRight,
  FolderOpen,
  LogOut,
  Link,
  Type,
  Check,
  ExternalLink,
} from 'lucide'
const icons = {
  LockKeyhole,
  LockKeyholeOpen,
  Tag,
  Delete,
  ChevronsDownUp,
  ChevronsUpDown,
  Palette,
  MessageSquare,
  MessageSquarePlus,
  Reply,
  Send,
  History,
  Bell,
  Star,
  Presentation,
  CalendarDays,
  CircleDot,
  Clock,
  Sigma,
  Copy,
  Expand,
  Shrink,
  Maximize2,
  ZoomIn,
  ZoomOut,
  CornerDownRight,
  FolderTree,
  ListChecks,
  FilePlus,
  GripVertical,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  Table2,
  Undo2,
  Redo2,
  Plus,
  Upload,
  Library,
  UserRound,
  FileText,
  PanelsTopLeft,
  Settings2,
  Menu,
  Search,
  X,
  FileCode2,
  Trash2,
  Download,
  Share2,
  Pencil,
  Save,
  Files,
  Eye,
  CodeXml,
  Bold,
  Italic,
  Heading2,
  List,
  ListOrdered,
  Quote,
  Minus,
  Image,
  Film,
  Workflow,
  Ellipsis,
  ChevronRight,
  FolderOpen,
  LogOut,
  Link,
  Type,
  Check,
  ExternalLink,
}
export function menuIcon(name) {
  const key = name.replace(/(^|-)([a-z])/g, (_, sep, c) => c.toUpperCase())
  return createElement(icons[key], { class: 'wikigent-icon' }).outerHTML
}
export const refresh = () => createIcons({ icons })
export const $ = (s) => document.querySelector(s)
export const el = (tag, text, cls) => {
  const e = document.createElement(tag)
  if (text != null) e.textContent = text
  if (cls) e.className = cls
  return e
}
export function icon(name) {
  const e = el('i')
  e.dataset.lucide = name
  return e
}
let toastTimer
export function toast(message) {
  const e = $('#toast')
  const d = $('#modal')
  if (d.open) d.append(e)
  else $('#app').append(e)
  e.textContent = message
  e.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (e.hidden = true), 4500)
}
export const guard =
  (fn) =>
  async (...args) => {
    try {
      await fn(...args)
    } catch (e) {
      toast(e.message)
    }
  }
export function btn(text, name, fn, cls = '', hide = false) {
  const b = el('button', null, cls)
  b.type = 'button'
  b.title = text
  b.setAttribute('aria-label', text)
  if (name) b.append(icon(name))
  if (!hide) b.append(el('span', text))
  b.onclick = guard(fn)
  return b
}
export const close = () => $('#modal').close()
export function modal(label, drop = '') {
  const d = $('#modal')
  d.dataset.drop = drop
  d.className = ''
  d.querySelector('h2').textContent = label
  const body = $('#body')
  body.replaceChildren()
  if (!d.open) d.showModal()
  return body
}
export function pick(
  { folder = false, multiple = false, accept = '' },
  onfiles,
) {
  const input = el('input')
  input.type = 'file'
  input.multiple = multiple
  input.accept = accept
  if (folder) input.webkitdirectory = true
  input.onchange = guard(() => onfiles([...input.files]))
  input.click()
}
