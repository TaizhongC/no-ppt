import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js/index-native.js'
import { layerTextFont, textAppearance } from './project.js'

export const pptxType = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const presentation = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const p14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
const namespaces = `xmlns:a="${drawing}" xmlns:r="${office}" xmlns:p="${presentation}" xmlns:p14="${p14}"`
const mediaRel = 'http://schemas.microsoft.com/office/2007/relationships/media'
const align = { left: 'l', center: 'ctr', right: 'r', justify: 'just' }
const escape = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char])
const integer = Math.round
const hex = value => /^#[0-9a-f]{6}$/i.test(value) ? value.slice(1).toUpperCase() : ''
const fill = (value, opacity = 1) => hex(value) ?
  `<a:solidFill><a:srgbClr val="${hex(value)}">${opacity < 1 ? `<a:alpha val="${integer(opacity * 100000)}"/>` : ''}</a:srgbClr></a:solidFill>`
  : '<a:noFill/>'
const geometry = name => `<a:prstGeom prst="${name}"><a:avLst/></a:prstGeom>`
const colorMap = 'accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"'
const colorOverride = '<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'
const shapeTree = content => '<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>' + content + '</p:spTree>'
const commonSlide = (content = '', name = '', background = '') => `<p:cSld name="${escape(name)}">${background}${shapeTree(content)}</p:cSld>`

function theme() {
  const palette = { dk1: '000000', lt1: 'FFFFFF', dk2: '222222', lt2: 'EEEEEE',
    accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000',
    accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' }
  const colors = Object.entries(palette).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`).join('')
  const schemeFill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
  const fonts = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>'
  return `<a:theme xmlns:a="${drawing}" name="No PPT"><a:themeElements><a:clrScheme name="No PPT">${colors}</a:clrScheme>
    <a:fontScheme name="Arial"><a:majorFont>${fonts}</a:majorFont><a:minorFont>${fonts}</a:minorFont></a:fontScheme>
    <a:fmtScheme name="Basic"><a:fillStyleLst>${schemeFill.repeat(3)}</a:fillStyleLst>
    <a:lnStyleLst>${[12700, 25400, 38100].map(w => `<a:ln w="${w}">${schemeFill}</a:ln>`).join('')}</a:lnStyleLst>
    <a:effectStyleLst>${'<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)}</a:effectStyleLst>
    <a:bgFillStyleLst>${schemeFill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
}

function textBody(project, slide, layer, width) {
  const style = textAppearance(project, slide, layer)
  const font = layerTextFont(project, slide, layer)
  const size = value => Math.max(100, Math.min(400000, integer(value * width / 1600 / 127)))
  const units = value => integer(value * width / 1600)
  const insets = [['left', 'lIns'], ['right', 'rIns'], ['top', 'tIns'], ['bottom', 'bIns']]
    .map(([edge, attribute]) => ` ${attribute}="${units(style.insets?.[edge] ?? 0)}"`).join('')
  const paragraphs = style.paragraphs?.length ? style.paragraphs : style.text.split('\n').map(text => ({ runs: [{ text }] }))
  const spacing = (name, kind, value) => `<a:${name}><a:${kind} val="${value}"/></a:${name}>`
  const body = paragraphs.map(paragraph => {
    const line = paragraph.lineSize ? spacing('lnSpc', 'spcPts', size(paragraph.lineSize))
      : paragraph.leading ? spacing('lnSpc', 'spcPct', integer(paragraph.leading / 1.15 * 100000)) : ''
    const before = paragraph.before ? spacing('spcBef', 'spcPts', size(paragraph.before)) : ''
    const after = paragraph.after ? spacing('spcAft', 'spcPts', size(paragraph.after)) : ''
    const runs = paragraph.runs.map(run => {
      const typeface = (font.useSourceFonts && (run.font || style.font)) || font.family || 'Arial'
      const props = `<a:rPr sz="${size(run.size ?? style.size)}" b="${(run.weight ?? style.weight) >= 700 ? 1 : 0}" i="${(run.italic ?? style.italic) ? 1 : 0}" u="${run.underline ? 'sng' : 'none'}" cap="${run.caps ? 'all' : 'none'}">${fill(run.color || style.color)}<a:latin typeface="${escape(typeface)}"/><a:ea typeface="${escape(typeface)}"/></a:rPr>`
      return run.text.split('\n').map((text, index) => (index ? '<a:br>' + props + '</a:br>' : '') +
        (text ? `<a:r>${props}<a:t>${escape(text)}</a:t></a:r>` : '')).join('')
    }).join('')
    return `<a:p><a:pPr algn="${align[paragraph.align || style.align] || 'l'}">${line}${before}${after}</a:pPr>${runs}<a:endParaRPr sz="${size(style.size)}"/></a:p>`
  }).join('')
  return `<p:txBody><a:bodyPr${insets} wrap="${style.noWrap ? 'none' : 'square'}" anchor="${{ middle: 'ctr', bottom: 'b' }[style.anchor] || 't'}"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody>`
}

function cropForMedia(layer, dimensions, aspect) {
  if (layer.crop) return layer.crop
  if (!dimensions?.width || !dimensions.height || layer.fit === 'fill') return null
  const frameAspect = layer.w / layer.h * aspect
  const ratio = dimensions.width / dimensions.height / frameAspect
  if (layer.fit === 'cover') return ratio > 1 ? { left: (1 - 1 / ratio) / 2, right: (1 - 1 / ratio) / 2 }
    : { top: (1 - ratio) / 2, bottom: (1 - ratio) / 2 }
  // Negative source offsets leave space around the centered picture.
  return ratio > 1 ? { top: (1 - ratio) / 2, bottom: (1 - ratio) / 2 }
    : { left: (1 - 1 / ratio) / 2, right: (1 - 1 / ratio) / 2 }
}

const types = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/bmp': 'bmp', 'image/svg+xml': 'svg',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
}
const posterPixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg=='

export function browserMediaDimensions(blob, type) {
  const video = type === 'video'
  const element = document.createElement(video ? 'video' : 'img')
  const url = URL.createObjectURL(blob)
  return new Promise(resolve => {
    function finish(dimensions) {
      clearTimeout(timeout)
      element.onload = element.onloadedmetadata = element.onerror = null
      element.removeAttribute('src')
      if (video) element.load()
      URL.revokeObjectURL(url)
      resolve(dimensions)
    }
    const timeout = setTimeout(() => finish(null), 5000)
    element.onerror = () => finish(null)
    if (video) {
      element.preload = 'metadata'
      element.onloadedmetadata = () => finish({ width: element.videoWidth, height: element.videoHeight })
    } else element.onload = () => finish({ width: element.naturalWidth, height: element.naturalHeight })
    element.src = url
  })
}

export async function browserImagePng(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, 3072 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, integer(image.naturalWidth * scale))
    canvas.height = Math.max(1, integer(image.naturalHeight * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function exportPptx({ project, readMedia, output, progress, mediaDimensions, imagePng }) {
  const zip = new ZipWriter(output ?? new BlobWriter(pptxType))
  const warnings = []
  const overrides = []
  const defaults = new Map([['rels', 'application/vnd.openxmlformats-package.relationships+xml'], ['xml', 'application/xml']])
  const width = project.pptxSize?.width || 12192000
  const height = integer(width / project.aspect)
  const xml = (name, value) => zip.add(name, new TextReader('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value))
  async function part(name, type, value) {
    overrides.push([name, 'application/vnd.openxmlformats-officedocument.' + type + '+xml'])
    await xml(name, value)
  }
  function relationships(name, definitions) {
    const value = definitions.map(([type, target, external], index) => `<Relationship Id="rId${index + 1}" Type="${type.startsWith('http') ? type : office + '/' + type}" Target="${escape(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')
    return xml(name, '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + value + '</Relationships>')
  }
  const assets = new Map()
  let assetCount = 0
  async function writeAsset(blob) {
    const extension = types[blob.type]
    const filename = 'media/asset' + (++assetCount) + '.' + extension
    await zip.add('ppt/' + filename, new BlobReader(blob), { level: 0 })
    defaults.set(extension, blob.type)
    return filename
  }
  async function store(source, type, needsDimensions = false) {
    if (!source) return null
    if (!assets.has(source)) {
      const blob = source === posterPixel ? new Blob([Uint8Array.from(atob(posterPixel), char => char.charCodeAt(0))], { type: 'image/png' })
        : await readMedia(source, type)
      if (!blob?.size || !blob.type.startsWith(type + '/')) return null
      const vector = blob.type === 'image/svg+xml'
      const render = vector || !types[blob.type]
      const display = type === 'image' && render ? await imagePng?.(blob) : blob
      if (!display || !types[display.type]) return null
      const filename = await writeAsset(display)
      assets.set(source, { filename, vector: vector ? await writeAsset(blob) : undefined,
        dimensions: needsDimensions ? await mediaDimensions?.(blob, type) : undefined })
    } else if (needsDimensions && assets.get(source).dimensions === undefined && mediaDimensions) {
      const blob = await readMedia(source, type)
      assets.get(source).dimensions = blob ? await mediaDimensions(blob, type) : null
    }
    return assets.get(source)
  }
  const presentationRels = [['slideMaster', 'slideMasters/slideMaster1.xml'], ['presProps', 'presProps.xml']]
  const slideIds = []
  try {
    for (const [index, slide] of project.slides.entries()) {
      progress?.(`Exporting PowerPoint slide ${index + 1} of ${project.slides.length}…`)
      const rels = [['slideLayout', '../slideLayouts/slideLayout1.xml']]
      const relates = (type, target, external) => 'rId' + rels.push([type, target, external])
      const objects = []
      const videos = []
      const issues = new Set()
      for (const [layerIndex, layer] of slide.layers.entries()) {
        const id = layerIndex + 2
        const name = escape(layer.label || layer.type)
        const rotation = ((layer.rotation ?? 0) % 360 + 360) % 360
        const bounds = `<a:xfrm rot="${integer(rotation * 60000)}" flipH="${layer.type !== 'text' && layer.flipX ? 1 : 0}" flipV="${layer.type !== 'text' && layer.flipY ? 1 : 0}"><a:off x="${integer(layer.x * width / 100)}" y="${integer(layer.y * height / 100)}"/><a:ext cx="${Math.max(0, integer(layer.w * width / 100))}" cy="${Math.max(0, integer(layer.h * height / 100))}"/></a:xfrm>`
        const nonVisual = `<p:cNvPr id="${id}" name="${name}"/>`
        if (layer.animation && layer.animation !== 'none') issues.add('Layer animations were omitted.')
        if (layer.type === 'text' || layer.type === 'shape') {
          const text = layer.type === 'text'
          const kind = text ? 'rect' : { rect: 'rect', rounded: 'roundRect', ellipse: 'ellipse', line: 'line', elbow: 'bentConnector3' }[layer.kind] || 'rect'
          const line = layer.stroke ? `<a:ln w="${integer(layer.strokeWidth * width / 1600)}">${fill(layer.stroke, layer.opacity)}${layer.dashed ? '<a:prstDash val="dash"/>' : ''}</a:ln>` : '<a:ln><a:noFill/></a:ln>'
          objects.push(`<p:sp><p:nvSpPr>${nonVisual}<p:cNvSpPr${text ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr>${bounds}${geometry(kind)}${fill(text ? (layer.backing ? '#ffffff' : '') : layer.fill, layer.opacity)}${line}</p:spPr>${text ? textBody(project, slide, layer, width) : ''}</p:sp>`)
          continue
        }
        if (!layer.src) continue
        const video = layer.type === 'video'
        const needsDimensions = !layer.crop && layer.fit !== 'fill'
        const asset = await store(layer.src, layer.type, needsDimensions)
        let poster = video ? await store(layer.poster, 'image') : asset
        const remote = /^https?:\/\//i.test(layer.src)
        if (!asset && !remote) issues.add('Missing or unsupported media: ' + (layer.label || layer.type))
        if (video && asset && !poster) {
          poster = await store(posterPixel, 'image')
          issues.add('A video had no poster. PowerPoint will display it when it plays.')
        }
        if (!poster && !remote) continue
        if (!asset && remote) issues.add('External media stayed linked: ' + (layer.label || layer.type))
        const posterId = poster ? relates('image', '../' + poster.filename)
          : !video ? relates('image', layer.src, true) : relates('image', '../' + (await store(posterPixel, 'image')).filename)
        const svg = poster?.vector ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${relates('image', '../' + poster.vector)}"/></a:ext></a:extLst>` : ''
        const videoLink = video && asset ? relates('video', '../' + asset.filename) : ''
        const embed = videoLink ? relates(mediaRel, '../' + asset.filename) : ''
        const click = videoLink ? '<a:hlinkClick r:id="" action="ppaction://media"/>'
          : video && remote ? `<a:hlinkClick r:id="${relates('hyperlink', layer.src, true)}"/>` : ''
        const extension = videoLink ? `<a:videoFile r:link="${videoLink}"/><p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media r:embed="${embed}"/></p:ext></p:extLst>` : ''
        if (videoLink) videos.push(id)
        if (needsDimensions && asset && !asset.dimensions) issues.add('Media fit was approximated: ' + (layer.label || layer.type))
        const crop = cropForMedia(layer, asset?.dimensions, project.aspect)
        const srcRect = crop ? `<a:srcRect l="${integer((crop.left ?? 0) * 100000)}" t="${integer((crop.top ?? 0) * 100000)}" r="${integer((crop.right ?? 0) * 100000)}" b="${integer((crop.bottom ?? 0) * 100000)}"/>` : ''
        const mask = { rounded: 'roundRect', ellipse: 'ellipse' }[layer.mask] || 'rect'
        objects.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}">${click}</p:cNvPr><p:cNvPicPr/><p:nvPr>${extension}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:${poster || video ? 'embed' : 'link'}="${posterId}">${svg}</a:blip>${srcRect}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${bounds}${geometry(mask)}</p:spPr></p:pic>`)
      }
      const timing = videos.length ? '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
        videos.map((id, i) => `<p:video><p:cMediaNode vol="80000"><p:cTn id="${i + 2}" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${id}"/></p:tgtEl></p:cMediaNode></p:video>`).join('') +
        '</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>' : ''
      const bg = `<p:bg><p:bgPr>${fill(slide.background || '#ffffff')}<a:effectLst/></p:bgPr></p:bg>`
      const filename = 'slide' + (index + 1) + '.xml'
      await part('ppt/slides/' + filename, 'presentationml.slide', `<p:sld ${namespaces}>${commonSlide(objects.join(''), slide.name, bg)}${colorOverride}${slide.transition === 'fade' ? '<p:transition><p:fade/></p:transition>' : ''}${timing}</p:sld>`)
      await relationships('ppt/slides/_rels/' + filename + '.rels', rels)
      slideIds.push(`<p:sldId id="${index + 256}" r:id="rId${presentationRels.push(['slide', 'slides/' + filename])}"/>`)
      for (const message of issues) warnings.push(`Slide ${index + 1} — ${message}`)
    }
    await part('ppt/presentation.xml', 'presentationml.presentation.main',
      `<p:presentation ${namespaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slideIds.join('')}</p:sldIdLst><p:sldSz cx="${width}" cy="${height}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`)
    await part('ppt/presProps.xml', 'presentationml.presProps', `<p:presentationPr ${namespaces}/>`)
    await part('ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster',
      `<p:sldMaster ${namespaces}>${commonSlide()}<p:clrMap ${colorMap}/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles/></p:sldMaster>`)
    await part('ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout',
      `<p:sldLayout ${namespaces} type="blank" preserve="1">${commonSlide('', 'Blank')}${colorOverride}</p:sldLayout>`)
    await part('ppt/theme/theme1.xml', 'theme', theme())
    await relationships('_rels/.rels', [['officeDocument', 'ppt/presentation.xml']])
    await relationships('ppt/_rels/presentation.xml.rels', presentationRels)
    await relationships('ppt/slideMasters/_rels/slideMaster1.xml.rels', [['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']])
    await relationships('ppt/slideLayouts/_rels/slideLayout1.xml.rels', [['slideMaster', '../slideMasters/slideMaster1.xml']])
    await xml('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      [...defaults].map(([extension, type]) => `<Default Extension="${extension}" ContentType="${type}"/>`).join('') +
      overrides.map(([name, type]) => `<Override PartName="/${name}" ContentType="${type}"/>`).join('') + '</Types>')
    return { blob: await zip.close(), warnings }
  } catch (error) {
    if (!output) await zip.close().catch(() => {})
    throw error
  }
}
