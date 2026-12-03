import { openAsBlob, createWriteStream } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { Writable } from 'node:stream'
import { DOMParser } from '@xmldom/xmldom'
import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js/index-native.js'
import { newLayer, safeSrc } from '../src/project.js'

const elements = node => Array.from(node?.childNodes ?? []).filter(child => child.nodeType === 1)
const child = (node, name) => elements(node).find(element => element.localName === name)
const children = (node, name) => elements(node).filter(element => element.localName === name)
const descendants = (node, name) => Array.from(node?.getElementsByTagNameNS('*', name) ?? [])
const attr = (node, name) => node?.getAttribute(name) ?? ''
const number = (node, name, fallback = 0) => Number(attr(node, name) || fallback)
const yes = value => ['1', 'true'].includes(value)
const relId = (node, name = 'id') => Array.from(node?.attributes ?? [])
  .find(attribute => attribute.localName === name && attribute.namespaceURI?.endsWith('/relationships'))?.value
const percent = value => Number.parseFloat(value || '0') / (value?.endsWith('%') ? 100 : 100000)
const mediaTypes = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml',
  webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
}

function parseXml(xml, name) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error('Unexpected XML document type in ' + name)
  return new DOMParser({ onError: level => {
    if (level !== 'warning') throw new Error('Invalid XML in ' + name)
  } }).parseFromString(xml, 'application/xml').documentElement
}

function resolvePart(part, target) {
  if (!target || /[\\?#]/.test(target)) return ''
  const decoded = decodeURIComponent(target)
  if (/[\\?#]/.test(decoded)) return ''
  return decoded.startsWith('/') ? path.posix.normalize(decoded).slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(part), decoded))
}

const identity = [1, 0, 0, 1, 0, 0]
function multiply([a, b, c, d, x, y], [e, f, g, h, u, v]) {
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h, a * u + c * v + x, b * u + d * v + y]
}
const translate = (x, y) => [1, 0, 0, 1, x, y]
function frame(transform) {
  const off = child(transform, 'off')
  const ext = child(transform, 'ext')
  if (!off || !ext) return null
  const x = number(off, 'x')
  const y = number(off, 'y')
  const w = number(ext, 'cx')
  const h = number(ext, 'cy')
  const angle = number(transform, 'rot') / 60000 * Math.PI / 180
  const flipX = yes(attr(transform, 'flipH'))
  const flipY = yes(attr(transform, 'flipV'))
  const sx = flipX ? -1 : 1
  const sy = flipY ? -1 : 1
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const rotation = [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0]
  const matrix = multiply(multiply(translate(x + w / 2, y + h / 2), rotation), translate(-w / 2, -h / 2))
  return { matrix, w, h, flipX }
}

const placeholder = shape => child(child(elements(shape)[0], 'nvPr'), 'ph')
const tree = part => child(child(part, 'cSld'), 'spTree')
const properties = shape => child(shape, 'spPr')
const transform = shape => child(properties(shape), 'xfrm') ?? child(shape, 'xfrm')
function matchingPlaceholder(shape, source) {
  const ph = placeholder(shape)
  if (!ph) return undefined
  const candidates = elements(tree(source)).filter(placeholder)
  const idx = attr(ph, 'idx')
  const type = attr(ph, 'type') || 'obj'
  if (idx) {
    const indexed = candidates.find(candidate => attr(placeholder(candidate), 'idx') === idx)
    if (indexed) return indexed
  }
  return candidates.find(candidate => (attr(placeholder(candidate), 'type') || 'obj') === type)
}

function themeValues(theme, master, mapping) {
  const themeElements = child(theme, 'themeElements')
  const colors = Object.fromEntries(elements(child(themeElements, 'clrScheme')).map(item => {
    const color = elements(item)[0]
    return [item.localName, attr(color, 'lastClr') || attr(color, 'val')]
  }))
  const clrMap = child(master, 'clrMap')
  const aliases = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' }
  for (const item of [clrMap, ...mapping]) {
    for (const attribute of Array.from(item?.attributes ?? [])) aliases[attribute.localName] = attribute.value
  }
  const fontScheme = child(themeElements, 'fontScheme')
  const fonts = {}
  for (const [prefix, type] of [['+mj', 'majorFont'], ['+mn', 'minorFont']]) {
    for (const [suffix, script] of [['lt', 'latin'], ['ea', 'ea'], ['cs', 'cs']]) {
      fonts[prefix + '-' + suffix] = attr(child(child(fontScheme, type), script), 'typeface')
    }
  }
  const format = child(themeElements, 'fmtScheme')
  return { colors, aliases, fonts, fillStyles: elements(child(format, 'fillStyleLst')),
    backgroundStyles: elements(child(format, 'bgFillStyleLst')) }
}

function colorOf(fill, theme, warn, placeholderColor) {
  const color = elements(fill)[0]
  const value = attr(color, 'val')
  const resolved = { srgbClr: value, sysClr: attr(color, 'lastClr'),
    schemeClr: value === 'phClr' ? placeholderColor?.slice(1) : theme.colors[theme.aliases[value] || value] }[color?.localName]
  if (color && (!resolved || elements(color).length)) warn('Color transformations or unsupported color values were approximated.')
  return /^[0-9a-f]{6}$/i.test(resolved ?? '') ? '#' + resolved.toLowerCase() : undefined
}

function pictureCrop(fill) {
  const source = child(fill, 'srcRect')
  const target = child(child(fill, 'stretch'), 'fillRect')
  const [left, top, right, bottom] = ['l', 't', 'r', 'b'].map(edge => percent(attr(source, edge)))
  const [targetLeft, targetTop, targetRight, targetBottom] = ['l', 't', 'r', 'b'].map(edge => percent(attr(target, edge)))
  if (!source && ![targetLeft, targetTop, targetRight, targetBottom].some(Boolean)) return undefined
  const x = (1 - left - right) / Math.max(.01, 1 - targetLeft - targetRight)
  const y = (1 - top - bottom) / Math.max(.01, 1 - targetTop - targetBottom)
  return { left: left - targetLeft * x, top: top - targetTop * y,
    right: right - targetRight * x, bottom: bottom - targetBottom * y }
}

function readText(shape, inherited, defaultSize, units, theme, warn) {
  const body = child(shape, 'txBody')
  const bodies = [body, ...inherited.map(item => child(item, 'txBody'))]
  if (!body) return null
  const get = (nodes, key) => nodes.map(item => attr(item, key)).find(value => value !== '') ?? ''
  const getNumber = (nodes, key, fallback) => Number(get(nodes, key) || fallback)
  const styles = bodies.map(item => child(item, 'bodyPr'))
  if (styles.some(item => ['spAutoFit', 'normAutofit'].some(name => child(item, name)) ||
    (attr(item, 'vert') && attr(item, 'vert') !== 'horz'))) warn('Text autofit or vertical text was approximated.')
  const fontSize = value => units(value * 127)
  const alignment = value => ({ l: 'left', ctr: 'center', r: 'right', just: 'justify' }[value])
  const paragraphs = children(body, 'p').map(paragraph => {
    const local = child(paragraph, 'pPr')
    const level = 'lvl' + (number(local, 'lvl') + 1) + 'pPr'
    const defaults = [local, ...bodies.map(item => child(child(item, 'lstStyle'), level)),
      ...bodies.slice(1).map(item => child(child(item, 'p'), 'pPr')),
      ...defaultSize.map(item => child(item, level))]
    const setting = name => defaults.map(item => child(item, name)).find(Boolean)
    const spacing = name => number(child(setting(name), 'spcPts'), 'val')
    const runs = []
    const bullet = setting('buChar')
    if ((bullet || setting('buAutoNum')) && !setting('buNone')) {
      runs.push({ text: (attr(bullet, 'char') || '•') + ' ' })
      warn('Bullets and list indentation were approximated.')
    }
    for (const run of elements(paragraph)) {
      const text = run.localName === 'br' ? '\n' : child(run, 't')?.textContent
      if (text === undefined) continue
      const props = [child(run, 'rPr'), ...defaults.map(item => child(item, 'defRPr'))]
      const scripts = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/u.test(text) ? ['ea', 'latin'] : ['latin']
      const fontName = props.flatMap(item => scripts.map(script => {
        const face = attr(child(item, script), 'typeface')
        return face.startsWith('+') ? theme.fonts[face] : face
      })).find(Boolean)
      const underline = get(props, 'u')
      const fill = props.map(item => child(item, 'solidFill')).find(Boolean)
      runs.push({ text, size: fontSize(getNumber(props, 'sz', 1800)), weight: yes(get(props, 'b')) ? 700 : 400,
        italic: yes(get(props, 'i')), font: fontName,
        underline: Boolean(underline && underline !== 'none'), caps: get(props, 'cap') === 'all',
        color: colorOf(fill, theme, warn) || '#191b19' })
    }
    const line = setting('lnSpc')
    return { align: alignment(get(defaults, 'algn')) || 'left', runs,
      ...(child(line, 'spcPts') && { lineSize: fontSize(number(child(line, 'spcPts'), 'val')) }),
      ...(child(line, 'spcPct') && { leading: percent(attr(child(line, 'spcPct'), 'val')) * 1.15 }),
      ...(spacing('spcBef') && { before: fontSize(spacing('spcBef')) }),
      ...(spacing('spcAft') && { after: fontSize(spacing('spcAft')) }) }
  })
  const text = paragraphs.map(paragraph => paragraph.runs.map(run => run.text).join('')).join('\n')
  if (!text.trim()) return null
  const first = paragraphs.flatMap(paragraph => paragraph.runs).find(run => run.size)
  return { ...first, text, paragraphs, align: paragraphs[0]?.align,
    anchor: { ctr: 'middle', b: 'bottom' }[get(styles, 'anchor')] || 'top', noWrap: get(styles, 'wrap') === 'none',
    insets: Object.fromEntries([['left', 'lIns', 91440], ['right', 'rIns', 91440], ['top', 'tIns', 45720],
      ['bottom', 'bIns', 45720]].map(([edge, key, fallback]) => [edge, units(getNumber(styles, key, fallback))])) }
}

export async function importPptx(archive, mediaDirectory, name) {
  const zip = new ZipReader(new BlobReader(await openAsBlob(archive)), { useWebWorkers: false })
  try {
    const entries = new Map()
    let total = 0
    for (const entry of await zip.getEntries()) {
      total += entry.uncompressedSize
      if (total > 20 * 1024 ** 3 || entries.size >= 20000) throw new Error('PowerPoint file exceeds local import limits.')
      if (entries.has(entry.filename)) throw new Error('Duplicate part in PowerPoint file.')
      if (!entry.directory) entries.set(entry.filename, entry)
    }
    const documents = new Map()
    async function read(part, required = false) {
      const entry = entries.get(part)
      if (!entry && !required) return undefined
      if (!entry || entry.uncompressedSize > 32 * 1024 ** 2) throw new Error('Missing or invalid PowerPoint part: ' + part)
      if (!documents.has(part)) documents.set(part, parseXml(await entry.getData(new TextWriter(), { checkSignature: true }), part))
      return documents.get(part)
    }
    async function relationships(part) {
      const relsPath = path.posix.join(path.posix.dirname(part), '_rels', path.posix.basename(part) + '.rels')
      const node = await read(relsPath)
      return new Map(children(node, 'Relationship').map(item => {
        const external = attr(item, 'TargetMode') === 'External'
        const target = attr(item, 'Target')
        return [attr(item, 'Id'), { external, target: external ? target : resolvePart(part, target),
          type: attr(item, 'Type').split('/').at(-1) }]
      }))
    }
    const root = await read('_rels/.rels', true)
    const main = children(root, 'Relationship').find(item => attr(item, 'Type').endsWith('/officeDocument') &&
      attr(item, 'TargetMode') !== 'External')
    const presentationPart = resolvePart('', attr(main, 'Target'))
    const presentation = await read(presentationPart, true)
    const size = child(presentation, 'sldSz')
    const width = number(size, 'cx'), height = number(size, 'cy')
    if (presentation.localName !== 'presentation' || ![width, height].every(value =>
      Number.isSafeInteger(value) && value > 0 && value <= 51206400)) throw new Error('Invalid PowerPoint presentation.')
    const units = emu => emu * 1600 / width
    const presentationRels = await relationships(presentationPart)
    const ids = children(child(presentation, 'sldIdLst'), 'sldId')
    if (!ids.length) throw new Error('PowerPoint presentation has no slides.')
    const sectionList = children(child(presentation, 'extLst'), 'ext').map(ext => child(ext, 'sectionLst')).find(Boolean)
    const sections = children(sectionList, 'section').map(node => ({ id: attr(node, 'id'), name: attr(node, 'name') }))
    const sectionForSlide = new Map(children(sectionList, 'section').flatMap(section =>
      children(child(section, 'sldIdLst'), 'sldId').map(slide => [attr(slide, 'id'), attr(section, 'id')])))
    const related = (rels, type) => [...rels.values()].find(rel => rel.type === type && !rel.external)?.target
    const assets = new Map()
    await mkdir(mediaDirectory, { recursive: true })
    async function media(rel, warn) {
      if (!rel) return ''
      if (rel.external) {
        if (/^https?:\/\//i.test(rel.target) && safeSrc(rel.target)) return rel.target
        warn('A linked local media file could not be imported.')
        return ''
      }
      if (assets.has(rel.target)) return assets.get(rel.target).path
      const extension = path.posix.extname(rel.target).slice(1).toLowerCase()
      const entry = entries.get(rel.target)
      if (!entry || !mediaTypes[extension]) {
        warn('Missing or unsupported media: ' + path.posix.basename(rel.target))
        return ''
      }
      const filename = String(assets.size + 1).padStart(4, '0') + '.' + extension
      await entry.getData(Writable.toWeb(createWriteStream(path.join(mediaDirectory, filename), { flags: 'wx' })),
        { checkSignature: true })
      const source = './media/' + filename
      assets.set(rel.target, { path: source, type: mediaTypes[extension] })
      return source
    }
    const slides = []
    const warnings = []
    for (const [index, id] of ids.entries()) {
      const issues = new Set()
      const warn = message => issues.add(message)
      const part = presentationRels.get(relId(id))
      const doc = await read(!part?.external && part?.target, true)
      const rels = await relationships(part.target)
      const layoutPart = related(rels, 'slideLayout')
      const layout = await read(layoutPart)
      const layoutRels = layoutPart ? await relationships(layoutPart) : new Map()
      const masterPart = related(layoutRels, 'slideMaster')
      const master = await read(masterPart)
      const masterRels = masterPart ? await relationships(masterPart) : new Map()
      const theme = themeValues(await read(related(masterRels, 'theme')), master,
        [layout, doc].map(item => child(child(item, 'clrMapOvr'), 'overrideClrMapping')))
      const layers = []
      let title = ''
      async function walk(container, parent, sourceRels, isSlide = false) {
        for (const shape of elements(container)) {
          const kind = shape.localName
          if (['nvGrpSpPr', 'grpSpPr', 'extLst'].includes(kind)) continue
          if (kind === 'AlternateContent') {
            const branch = child(shape, 'Fallback') || child(shape, 'Choice')
            if (branch) await walk(branch, parent, sourceRels, isSlide)
            continue
          }
          if (kind === 'grpSp') {
            const xfrm = child(child(shape, 'grpSpPr'), 'xfrm')
            const group = frame(xfrm)
            const off = child(xfrm, 'chOff'), ext = child(xfrm, 'chExt')
            if (!group || !number(ext, 'cx') || !number(ext, 'cy')) { warn('A group has no usable transform.'); continue }
            const childSpace = [group.w / number(ext, 'cx'), 0, 0, group.h / number(ext, 'cy'), 0, 0]
            await walk(shape, multiply(multiply(multiply(parent, group.matrix), childSpace),
              translate(-number(off, 'x'), -number(off, 'y'))), sourceRels, isSlide)
            continue
          }
          if (!['sp', 'cxnSp', 'pic'].includes(kind)) { warn('An unsupported slide object was skipped: ' + kind); continue }
          if (!isSlide && placeholder(shape)) continue
          const layoutShape = isSlide ? matchingPlaceholder(shape, layout) : undefined
          const masterShape = isSlide ? matchingPlaceholder(layoutShape || shape, master) : undefined
          const inherited = [layoutShape, masterShape]
          const coordinates = frame(transform(shape)) || frame(transform(layoutShape)) || frame(transform(masterShape))
          if (!coordinates) { warn('An object has no usable position.'); continue }
          const [a, b, c, d, x, y] = multiply(parent, coordinates.matrix)
          const scaleX = Math.hypot(a, b), scaleY = Math.hypot(c, d)
          if (!scaleX || !scaleY) continue
          if (Math.abs(a * c + b * d) > 1e-6 * scaleX * scaleY) warn('A skewed group transform was approximated.')
          const w = coordinates.w * scaleX, h = coordinates.h * scaleY
          const flipX = coordinates.flipX
          const flipY = (a * d - b * c < 0) !== flipX
          const box = { x: (x + (a * coordinates.w + c * coordinates.h - w) / 2) * 100 / width,
            y: (y + (b * coordinates.w + d * coordinates.h - h) / 2) * 100 / height,
            w: w * 100 / width, h: h * 100 / height,
            rotation: Math.atan2(flipX ? -b : b, flipX ? -a : a) * 180 / Math.PI, flipX, flipY,
            label: attr(child(elements(shape)[0], 'cNvPr'), 'name') || kind }
          const pr = properties(shape)
          const geometry = attr(child(pr, 'prstGeom'), 'prst')
          if (kind === 'pic') {
            const fill = child(shape, 'blipFill')
            const blip = child(fill, 'blip')
            const nvPr = child(child(shape, 'nvPicPr'), 'nvPr')
            const video = child(nvPr, 'videoFile')
            const extensionMedia = children(child(nvPr, 'extLst'), 'ext').map(ext => child(ext, 'media')).find(Boolean)
            const embeddedVideo = sourceRels.get(relId(extensionMedia, 'embed'))
            const linkedVideo = sourceRels.get(relId(video, 'link'))
            const videoSrc = await media(embeddedVideo, warn) || await media(linkedVideo, warn)
            const svg = descendants(blip, 'svgBlip')[0]
            const image = await media(sourceRels.get(relId(svg, 'embed')), warn) ||
              await media(sourceRels.get(relId(blip, 'embed') || relId(blip, 'link')), warn)
            const crop = pictureCrop(fill)
            if (child(fill, 'tile')) warn('A tiled picture was approximated.')
            if (video || extensionMedia) {
              if (!videoSrc) warn('A video was unavailable. Its poster was used where available.')
            }
            if (!videoSrc && !image) { warn('A picture had no usable media.'); continue }
            const mask = { ellipse: 'ellipse', roundRect: 'rounded' }[geometry]
            layers.push(newLayer(videoSrc ? 'video' : 'image', { ...box, src: videoSrc || image, poster: videoSrc ? image : '',
              fit: 'fill', ...(mask && { mask }), ...(crop && { crop }) }))
          } else {
            const phType = attr(placeholder(shape), 'type') || attr(placeholder(layoutShape), 'type')
            const masterStyles = child(master, 'txStyles')
            const text = readText(shape, inherited, [child(masterStyles, /title/i.test(phType) ? 'titleStyle'
              : phType ? 'bodyStyle' : 'otherStyle'), child(presentation, 'defaultTextStyle')], value => units(value * scaleY), theme, warn)
            const fill = colorOf(child(pr, 'solidFill'), theme, warn)
            const line = child(pr, 'ln')
            const stroke = colorOf(child(line, 'solidFill'), theme, warn)
            if (fill || stroke || !text) {
              const shapeKind = { rect: 'rect', roundRect: 'rounded', ellipse: 'ellipse', line: 'line', bentConnector3: 'elbow' }[geometry]
              if (geometry && !shapeKind) warn('An unsupported shape was approximated: ' + geometry)
              if (fill || stroke || (!text && (geometry || child(pr, 'custGeom')))) layers.push(newLayer('shape',
                { ...box, kind: shapeKind || 'rect', fill: fill || '', stroke: stroke || '',
                  strokeWidth: units(number(line, 'w', 12700)), dashed: Boolean(child(line, 'prstDash')) &&
                    attr(child(line, 'prstDash'), 'val') !== 'solid' }))
            }
            if (text) {
              if (!title && /title/i.test(phType)) title = text.text.split('\n')[0]
              layers.push(newLayer('text', { ...box, ...text, role: 'custom', label: /title/i.test(phType) ? 'Title' : box.label }))
            }
          }
        }
      }
      const showMaster = item => !['0', 'false'].includes(attr(item, 'showMasterSp'))
      if (showMaster(doc)) {
        if (showMaster(layout)) await walk(tree(master), identity, masterRels)
        await walk(tree(layout), identity, layoutRels)
      }
      await walk(tree(doc), identity, rels, true)
      const bg = [doc, layout, master].map(item => child(child(item, 'cSld'), 'bg')).find(Boolean)
      const ref = child(bg, 'bgRef')
      const refIndex = number(ref, 'idx')
      const refStyle = refIndex >= 1001 ? theme.backgroundStyles[refIndex - 1001] : theme.fillStyles[refIndex - 1]
      const fill = child(child(bg, 'bgPr'), 'solidFill') || (refStyle?.localName === 'solidFill' ? refStyle : undefined)
      if (bg && !fill) warn('A non-solid slide background was approximated.')
      const timing = child(doc, 'timing')
      if (timing && ['anim', 'animEffect', 'animMotion', 'animRot', 'animScale', 'cmd', 'set'].some(type => descendants(timing, type).length)) {
        warn('PowerPoint animation or video timing was not imported.')
      }
      slides.push({ id: 'pptx-' + (index + 1), sourceNumber: index + 1, name: title || attr(child(doc, 'cSld'), 'name') ||
        'Slide ' + (index + 1), sectionId: sectionForSlide.get(attr(id, 'id')) || '', template: 'custom',
      background: colorOf(fill, theme, warn, colorOf(ref, theme, warn)) || '#ffffff', font: '',
      transition: child(child(doc, 'transition'), 'fade') ? 'fade' : 'none', layers })
      for (const issue of issues) warnings.push('Slide ' + (index + 1) + ' — ' + issue)
    }
    return { project: { version: 1, editorRevision: 2, name, font: 'Arial', originalFonts: true, aspect: width / height,
      pptxSize: { width, height }, slides, sections },
      assets: [...assets.values()], warnings }
  } finally { await zip.close() }
}
